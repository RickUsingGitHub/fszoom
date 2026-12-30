import * as THREE from 'three';
import { AircraftConfig, CelestialBody, ControlInputs, FlightMode, FlightState, LiveWeatherState } from '../types';
import { PLANET_CONFIGS } from '../world/PlanetaryData';

const GRAVITY = 9.81;
const AIR_DENSITY_SEA = 1.225;
const MPS_TO_KTS = 1.943844;
const M_TO_FT = 3.28084;
const MPS_TO_FPM = 196.8504;

export type SupermanPose = 'superman' | 'hover' | 'glide';

export interface SupermanInput {
  active: boolean;
  pose: SupermanPose;
  inVr: boolean;
  targetSpeedMps: number;       // 0 (hover), 55.56 (200 km/h), up to 138.89 (500 km/h), or glide
  aimDirLocal: THREE.Vector3;   // Normalized desired flight direction in body frame (+X right, +Y up, -Z forward)
  aimDirWorld?: THREE.Vector3;  // Exact 3D world-space hand aim vector for VR Superman (zero calibration/yaw drift!)
  hoverTurnRate: number;        // -1..1 yaw turn rate while hovering (thumbstick X / Q,E)
  hoverClimbMps: number;        // Vertical float m/s while hovering (thumbstick Y / R,F)
  hoverDriftForwardMps: number; // Gentle horizontal drift while hovering (right stick Y / W,S)
  hoverDriftRightMps: number;   // Gentle horizontal strafe while hovering (A,D)
  boostNorm: number;            // 0..1 supersonic boost amount (Trigger / Space / Shift / Mic)
  desktopDirectLook?: boolean;  // Where you look = where you go (unlimited 360° yaw + pitch in hover & flight)
  steerDeltaYaw?: number;       // Accumulated mouse-drag yaw delta (rad) for direct-look desktop steering
  steerDeltaPitch?: number;     // Accumulated mouse-drag pitch delta (rad) for direct-look desktop steering
}

export interface ArmsOutInput {
  pitch: number;      // -1..1
  roll: number;       // -1..1
  yaw: number;        // -1..1
  throttle: number;   // 0..1 (from mic noise or auto-cruise/boost)
  superman?: SupermanInput;
}

export class FlightDynamics {
  public state: FlightState;
  public justTouchedDown = false;
  public isCranking = false;
  public lastTouchdownVSpeedMps = 0;
  public lastTouchdownHSpeedMps = 0;

  private config: AircraftConfig;
  private mode: FlightMode;
  private celestialBody: CelestialBody = 'earth';
  private starterTimer = 0;
  private starterLatchTime = 0;
  private wasOnGround = false;
  private turbClock = 0;

  // Reusable math objects (zero GC allocations in 72/90Hz VR loop!)
  private readonly _vForward = new THREE.Vector3();
  private readonly _vRight = new THREE.Vector3();
  private readonly _vUp = new THREE.Vector3();
  private readonly _vLocalVel = new THREE.Vector3();
  private readonly _vForce = new THREE.Vector3();
  private readonly _vTargetVel = new THREE.Vector3();
  private readonly _vWorldAim = new THREE.Vector3();
  private readonly _vCurDir = new THREE.Vector3();
  private readonly _yAxis = new THREE.Vector3(0, 1, 0);
  private readonly _yawQuat = new THREE.Quaternion();
  private readonly _invQuat = new THREE.Quaternion();
  private readonly _dq = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(config: AircraftConfig, mode: FlightMode) {
    this.config = config;
    this.mode = mode;
    this.state = this.createInitialState();
  }

  public setAircraftAndMode(config: AircraftConfig, mode: FlightMode): void {
    this.config = config;
    this.mode = mode;
  }

  public setCelestialBody(body: CelestialBody): void {
    this.celestialBody = body;
  }

  public getCelestialBody(): CelestialBody {
    return this.celestialBody;
  }

  public createInitialState(): FlightState {
    return {
      position: new THREE.Vector3(0, 260, 0),
      quaternion: new THREE.Quaternion(),
      velocity: new THREE.Vector3(0, 0, -55),
      angularVelocity: new THREE.Vector3(),
      airspeedMps: 55,
      airspeedKts: 55 * MPS_TO_KTS,
      mach: 0.16,
      altitudeM: 260,
      altitudeFt: 260 * M_TO_FT,
      aglM: 260,
      headingDeg: 0,
      verticalSpeedFpm: 0,
      pitchDeg: 0,
      rollDeg: 0,
      aoaDeg: 2,
      slipDeg: 0,
      gForce: 1.0,
      onGround: false,
      stalled: false,
      overspeed: false,
      flapOverspeed: false,
      gearWarning: false,
      crashed: false,
      blackoutAlpha: 0,
      redoutAlpha: 0,
      engineRunning: true,
      engineCranking: false,
      engineRpmNorm: 0.65,
      afterburnerActive: false,
      fuelPct: 100,
      warnings: [],
      cautions: []
    };
  }

  public reset(options: {
    startPos: THREE.Vector3;
    headingDeg: number;
    coldAndDark: boolean;
    startOnGround?: boolean;
    supermanMode?: boolean;
    startHovering?: boolean;
    controls: ControlInputs;
  }): void {
    const {
      startPos,
      headingDeg,
      coldAndDark,
      startOnGround = false,
      supermanMode = false,
      startHovering = false,
      controls
    } = options;
    this.starterTimer = 0;
    this.starterLatchTime = 0;
    this.justTouchedDown = false;
    this.isCranking = false;

    const headingRad = THREE.MathUtils.degToRad(-headingDeg);
    this.state = this.createInitialState();
    this.state.position.copy(startPos);
    this._tmpEuler.set(0, headingRad, 0, 'YXZ');
    this.state.quaternion.setFromEuler(this._tmpEuler);

    const startCold = coldAndDark && this.mode === 'cockpit_strict';

    if (startCold) {
      this.state.velocity.set(0, 0, 0);
      this.state.onGround = true;
      this.wasOnGround = true;
      this.state.engineRunning = false;
      this.state.engineRpmNorm = 0;
      controls.pitch = 0;
      controls.roll = 0;
      controls.yaw = 0;
      controls.throttle = 0;
      controls.mixture = 0;
      controls.flaps = 0;
      controls.gearDown = true;
      controls.parkingBrake = true;
      controls.masterSwitch = false;
      controls.avionicsSwitch = false;
      controls.starterHeld = false;
      controls.airbrake = false;
      controls.trim = 0;
    } else if (startOnGround && this.mode !== 'arms_out') {
      // Ready-to-roll / Catapult-ready surface launch (engine idling, avionics ON, gear DOWN!)
      this.state.velocity.set(0, 0, 0);
      this.state.onGround = true;
      this.wasOnGround = true;
      this.state.engineRunning = true;
      this.state.engineRpmNorm = 0.28;
      controls.pitch = 0;
      controls.roll = 0;
      controls.yaw = 0;
      controls.throttle = 0.0;
      controls.mixture = 1.0;
      controls.flaps = 1;
      controls.gearDown = true;
      controls.parkingBrake = false;
      controls.masterSwitch = true;
      controls.avionicsSwitch = true;
      controls.starterHeld = false;
      controls.airbrake = false;
      controls.trim = 0;
    } else {
      // Launch at healthy, energetic cruise speed with slight positive pitch trim for instant 1G level flight!
      const isSupermanLaunch = this.mode === 'arms_out' && supermanMode;
      const isHogLaunch = this.config.id === 'heart_of_gold' && !isSupermanLaunch;
      const cruiseLaunchKts = Math.min(this.config.cruiseSpeedKts * 0.96, 340);
      const initSpeedMps = isSupermanLaunch
        ? startHovering
          ? 0
          : 1000 / 3.6
        : isHogLaunch
        ? 55 // ~200 km/h smooth level sightseeing glide across any planet/moon
        : this.mode === 'arms_out'
        ? this.config.armsCruiseSpeedMps
        : cruiseLaunchKts / MPS_TO_KTS;
      this._tmpEuler.set(isSupermanLaunch || isHogLaunch ? 0 : THREE.MathUtils.degToRad(1.4), headingRad, 0, 'YXZ');
      this.state.quaternion.setFromEuler(this._tmpEuler);
      this._vForward.set(0, 0, -1).applyQuaternion(this.state.quaternion);
      this.state.velocity.copy(this._vForward).multiplyScalar(initSpeedMps);
      this.state.velocity.y = 0; // Perfectly level horizontal velocity vector at spawn
      this.state.onGround = false;
      this.wasOnGround = false;
      this.state.engineRunning = !isSupermanLaunch;
      this.state.engineRpmNorm = isSupermanLaunch ? 0 : isHogLaunch ? 0.35 : 0.84;
      controls.pitch = 0;
      controls.roll = 0;
      controls.yaw = 0;
      controls.throttle = isHogLaunch ? 0.22 : 0.78;
      controls.mixture = 1.0;
      controls.flaps = 0;
      controls.gearDown = !this.config.hasRetractableGear;
      controls.parkingBrake = false;
      controls.masterSwitch = true;
      controls.avionicsSwitch = true;
      controls.starterHeld = false;
      controls.airbrake = false;
      controls.trim = 0;
    }

    this.updateDerivedMetrics(0, 1.0);
  }

  public step(
    dt: number,
    controls: ControlInputs,
    groundHeightM: number,
    armsInput?: ArmsOutInput,
    rawDt?: number,
    weather?: LiveWeatherState
  ): void {
    const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
    const starterDt = Math.min(Math.max(rawDt ?? dt, 0.001), 0.25);
    this.turbClock += clampedDt;
    this.justTouchedDown = false;
    this.isCranking = false;

    if (this.mode === 'arms_out' && armsInput) {
      this.stepArmsOut(clampedDt, armsInput, groundHeightM, weather);
      return;
    }

    if (this.config.id === 'heart_of_gold') {
      this.stepImprobabilityDrive(clampedDt, controls, groundHeightM, weather);
      return;
    }

    if (this.celestialBody !== 'earth' && !PLANET_CONFIGS[this.celestialBody].hasAtmosphere) {
      this.stepVacuumThruster(clampedDt, controls, groundHeightM);
      return;
    }

    this.stepCockpit(clampedDt, controls, groundHeightM, starterDt, weather);
  }

  private stepVacuumThruster(dt: number, controls: ControlInputs, groundHeightM: number): void {
    const s = this.state;
    const cfg = this.config;
    const pCfg = PLANET_CONFIGS[this.celestialBody];
    const g = pCfg.gravityMps2;
    const isStrict = this.mode === 'cockpit_strict';

    s.warnings.length = 0;
    s.cautions.length = 0;
    s.engineRunning = controls.masterSwitch && s.fuelPct > 0.1;
    s.engineCranking = false;
    s.afterburnerActive = controls.throttle > 0.85 && s.engineRunning;
    s.engineRpmNorm = THREE.MathUtils.lerp(
      s.engineRpmNorm,
      s.engineRunning ? 0.12 + controls.throttle * 0.96 : 0,
      1 - Math.exp(-dt * 6)
    );

    if (s.engineRunning && !s.onGround) {
      s.fuelPct = Math.max(0, s.fuelPct - (0.015 + controls.throttle * 0.065) * dt);
    }

    // RCS Attitude Control: crisp tilt ±42° to translate across the Moon in vacuum
    this._euler.setFromQuaternion(s.quaternion, 'YXZ');
    const maxTilt = THREE.MathUtils.degToRad(42);
    const rcsPitchRate = controls.pitch * 1.45;
    const rcsRollRate = -controls.roll * 1.55;
    const rcsYawRate = -controls.yaw * 1.15;

    let newPitch = this._euler.x + rcsPitchRate * dt;
    let newRoll = this._euler.z + rcsRollRate * dt;
    const newYaw = this._euler.y + rcsYawRate * dt;

    if (!isStrict) {
      // Gentle auto-level attitude assist when hands release stick
      if (Math.abs(controls.pitch) < 0.04) {
        newPitch = THREE.MathUtils.lerp(newPitch, 0, 1 - Math.exp(-dt * 2.8));
      }
      if (Math.abs(controls.roll) < 0.04) {
        newRoll = THREE.MathUtils.lerp(newRoll, 0, 1 - Math.exp(-dt * 2.8));
      }
    }
    newPitch = THREE.MathUtils.clamp(newPitch, -maxTilt, maxTilt);
    newRoll = THREE.MathUtils.clamp(newRoll, -maxTilt, maxTilt);

    if (s.onGround) {
      newPitch = THREE.MathUtils.lerp(newPitch, 0, 1 - Math.exp(-dt * 10));
      newRoll = THREE.MathUtils.lerp(newRoll, 0, 1 - Math.exp(-dt * 10));
    }

    this._tmpEuler.set(newPitch, newYaw, newRoll, 'YXZ');
    s.quaternion.setFromEuler(this._tmpEuler);

    // Main Descent Engine points up through ship +Y axis (~2.75× local gravity, min 1.2 m/s² for tiny Enceladus!)
    this._vUp.set(0, 1, 0).applyQuaternion(s.quaternion);
    const maxThrustAccel = Math.max(1.2, g * 2.75);
    const thrustAccel = s.engineRunning ? controls.throttle * maxThrustAccel : 0;

    // Gentle hover-throttle stabilizer on forgiving mode when hovering slowly
    let assistUp = 0;
    if (!isStrict && s.engineRunning && controls.throttle >= 0.30 && controls.throttle <= 0.44 && Math.abs(controls.pitch) < 0.15) {
      assistUp = -s.velocity.y * 0.45;
    }
    if (!isStrict && s.onGround && s.engineRunning) {
      if (controls.throttle > 0.35) {
        controls.parkingBrake = false;
      }
      if (controls.pitch > 0.15 && controls.throttle > 0.25) {
        assistUp += Math.max(1.5, g * 1.6);
      }
    }

    s.velocity.x += this._vUp.x * thrustAccel * dt;
    s.velocity.y += (this._vUp.y * thrustAccel - g + assistUp) * dt;
    s.velocity.z += this._vUp.z * thrustAccel * dt;

    // Minimal RCS translation damping so flying remains playful & controllable without fighting endless drift
    const damp = isStrict ? 0.025 : 0.22;
    const dampMul = Math.exp(-dt * damp);
    s.velocity.x *= dampMul;
    s.velocity.z *= dampMul;

    const maxV = 240;
    if (s.velocity.lengthSq() > maxV * maxV) {
      s.velocity.setLength(maxV);
    }

    const prevVy = s.velocity.y;
    const prevVh = Math.hypot(s.velocity.x, s.velocity.z);
    s.position.addScaledVector(s.velocity, dt);

    const minY = groundHeightM + cfg.gearHeightM;
    if (s.position.y <= minY + 0.05) {
      s.position.y = minY;
      if (!this.wasOnGround && prevVy < -0.15) {
        this.justTouchedDown = true;
        this.lastTouchdownVSpeedMps = Math.abs(prevVy);
        this.lastTouchdownHSpeedMps = prevVh;
        if (Math.abs(prevVy) > 5.5) {
          s.warnings.push('HARD LUNAR TOUCHDOWN');
        }
      }
      s.onGround = true;
      if (s.velocity.y < 0) s.velocity.y = 0;
      const friction = Math.exp(-dt * (controls.parkingBrake ? 12 : 4.5));
      s.velocity.x *= friction;
      s.velocity.z *= friction;
    } else {
      s.onGround = false;
    }
    this.wasOnGround = s.onGround;

    s.stalled = false;
    s.overspeed = false;
    s.flapOverspeed = false;
    s.gearWarning = false;
    s.crashed = false;
    s.blackoutAlpha = 0;
    s.redoutAlpha = 0;
    s.aoaDeg = 0;
    s.slipDeg = 0;

    if (s.aglM < 120 && s.velocity.y < -4.0) s.warnings.push('SINK RATE');
    if (s.fuelPct < 15) s.warnings.push('LOW PROPELLANT');
    const tag =
      this.celestialBody === 'enceladus'
        ? 'ENCELADUS MICRO-G · RCS'
        : this.celestialBody === 'europa'
        ? 'EUROPA VACUUM · RCS'
        : 'LUNAR VACUUM · RCS';
    s.cautions.push(tag);

    this.updateDerivedMetrics(
      groundHeightM,
      s.onGround ? g / 9.81 : Math.max(0.0, thrustAccel / 9.81)
    );
  }

  /**
   * Infinite Improbability Drive anti-gravity propulsion (Heart of Gold):
   * Works identically and effortlessly across Earth, Moon, Mars, Titan, Enceladus & Europa!
   * Zero stalls, zero blackout/redout, silky hover-to-4,500 km/h overdrive.
   */
  private stepImprobabilityDrive(
    dt: number,
    controls: ControlInputs,
    groundHeightM: number,
    weather?: LiveWeatherState
  ): void {
    const s = this.state;
    const cfg = this.config;
    const localG =
      this.celestialBody === 'earth' ? GRAVITY : PLANET_CONFIGS[this.celestialBody].gravityMps2;

    s.warnings.length = 0;
    s.cautions.length = 0;
    s.engineRunning = controls.masterSwitch;
    s.engineCranking = false;
    const overdrive = s.engineRunning && !controls.airbrake && controls.throttle > 0.84;
    s.afterburnerActive = overdrive;
    s.fuelPct = 100; // Runs on Brownian motion & a hot cup of tea!

    const rpmTarget = s.engineRunning
      ? controls.airbrake
        ? 0.14
        : 0.14 + controls.throttle * (overdrive ? 1.1 : 0.88)
      : 0;
    s.engineRpmNorm = THREE.MathUtils.lerp(s.engineRpmNorm, rpmTarget, 1 - Math.exp(-dt * 5.0));

    // Smooth 3D attitude (zero adverse yaw, effortless hover turns)
    this._euler.setFromQuaternion(s.quaternion, 'YXZ');
    const maxPitch = THREE.MathUtils.degToRad(78);
    const maxRoll = THREE.MathUtils.degToRad(68);
    const newPitchRaw = this._euler.x + controls.pitch * 1.65 * dt;
    let newRoll = this._euler.z - controls.roll * 2.1 * dt;
    if (Math.abs(controls.roll) < 0.04) {
      newRoll = THREE.MathUtils.lerp(newRoll, 0, 1 - Math.exp(-dt * 2.8));
    }
    const bankTurnRate = Math.sin(newRoll) * 0.95;
    const directYawRate = -controls.yaw * 1.45;
    const newYaw = this._euler.y + (bankTurnRate + directYawRate) * dt;

    let newPitch = THREE.MathUtils.clamp(newPitchRaw, -maxPitch, maxPitch);
    newRoll = THREE.MathUtils.clamp(newRoll, -maxRoll, maxRoll);

    if (s.onGround) {
      // Only level nose-down pitch — NEVER fight the pilot pulling up to take off!
      if (newPitch < 0) {
        newPitch = THREE.MathUtils.lerp(newPitch, 0, 1 - Math.exp(-dt * 10));
      }
      newRoll = THREE.MathUtils.lerp(newRoll, 0, 1 - Math.exp(-dt * 10));
    }

    this._tmpEuler.set(newPitch, newYaw, newRoll, 'YXZ');
    s.quaternion.setFromEuler(this._tmpEuler);

    // Anti-gravity Inertial Dampener envelope
    const hovering = !s.engineRunning || controls.airbrake || controls.throttle <= 0.05;
    let targetSpeed = 0;
    if (s.engineRunning && !hovering) {
      if (controls.throttle <= 0.84) {
        const u = (controls.throttle - 0.05) / 0.79;
        // Exponential curve: silky slow sightseeing (0–200 km/h) up to 420 m/s (~1,512 km/h)
        targetSpeed = Math.pow(Math.max(0, u), 1.85) * 420;
      } else {
        const u = (controls.throttle - 0.84) / 0.16;
        targetSpeed = THREE.MathUtils.lerp(420, 1250, THREE.MathUtils.clamp(u, 0, 1));
      }
    }

    this._vForward.set(0, 0, -1).applyQuaternion(s.quaternion);

    if (!s.engineRunning) {
      // Master Drive OFF: gentle 0.35× local gravity drift (never a brutal crash!)
      s.velocity.y -= localG * 0.35 * dt;
      const airDamp = Math.exp(-dt * 0.4);
      s.velocity.x *= airDamp;
      s.velocity.z *= airDamp;
      s.cautions.push('IMPROBABILITY FIELD OFF');
    } else {
      if (s.onGround && (controls.throttle > 0.25 || controls.pitch > 0.15)) {
        controls.parkingBrake = false;
      }
      this._vTargetVel.copy(this._vForward).multiplyScalar(targetSpeed);
      if (controls.throttle < 0.14 && !controls.airbrake) {
        // Fine vertical hover climb/descent for effortless liftoff & whale watching
        this._vTargetVel.y += controls.pitch * 28;
      }
      // Instant anti-gravity liftoff straight off any planet/moon/crash spot!
      if (s.onGround && !controls.airbrake && (controls.pitch > 0.08 || controls.throttle > 0.25)) {
        this._vTargetVel.y +=
          Math.max(0, controls.pitch) * 34 + (controls.throttle > 0.25 ? controls.throttle * 14 : 0);
      }
      if (weather && this.celestialBody === 'earth' && weather.turbulence > 0.25 && targetSpeed > 40) {
        const t = this.turbClock;
        this._vTargetVel.y += Math.sin(t * 2.1) * weather.turbulence * 0.65;
      }
      const dampRate = controls.airbrake ? 5.0 : 2.8;
      const alpha = 1 - Math.exp(-dt * dampRate);
      s.velocity.lerp(this._vTargetVel, alpha);

      if (overdrive) {
        s.cautions.push('IMPROBABILITY OVERDRIVE · 2^276,709:1');
      } else if (hovering || targetSpeed < 8) {
        s.cautions.push("ANTI-GRAV HOVER · DON'T PANIC");
      } else {
        s.cautions.push(`IMPROBABILITY DRIVE · ${this.celestialBody.toUpperCase()}`);
      }
    }

    const prevVy = s.velocity.y;
    const prevVh = Math.hypot(s.velocity.x, s.velocity.z);
    s.position.addScaledVector(s.velocity, dt);

    const minY = groundHeightM + cfg.gearHeightM;
    if (s.position.y <= minY + 0.05) {
      s.position.y = minY;
      if (!this.wasOnGround && prevVy < -0.15) {
        this.justTouchedDown = true;
        this.lastTouchdownVSpeedMps = Math.abs(prevVy);
        this.lastTouchdownHSpeedMps = prevVh;
      }
      s.onGround = true;
      if (s.velocity.y < 0) s.velocity.y = 0;
      const trulyParked =
        controls.airbrake || controls.parkingBrake || (controls.throttle <= 0.08 && controls.pitch <= 0.08);
      if (trulyParked) {
        const friction = Math.exp(-dt * (controls.parkingBrake ? 14 : 6.0));
        s.velocity.x *= friction;
        s.velocity.z *= friction;
      }
    } else {
      s.onGround = false;
    }
    this.wasOnGround = s.onGround;

    s.stalled = false;
    s.overspeed = false;
    s.flapOverspeed = false;
    s.gearWarning = false;
    s.crashed = false;
    s.blackoutAlpha = 0;
    s.redoutAlpha = 0;
    s.aoaDeg = 0;
    s.slipDeg = 0;

    this.updateDerivedMetrics(groundHeightM, s.onGround ? localG / GRAVITY : 1.0);
  }

  private stepArmsOut(
    dt: number,
    arms: ArmsOutInput,
    groundHeightM: number,
    weather?: LiveWeatherState
  ): void {
    if (arms.superman?.active) {
      this.stepSuperman(dt, arms, groundHeightM, weather);
      return;
    }

    const s = this.state;
    const cfg = this.config;

    s.engineRunning = true;
    s.engineCranking = false;
    const thr = THREE.MathUtils.clamp(arms.throttle, 0, 1);
    s.engineRpmNorm = THREE.MathUtils.lerp(s.engineRpmNorm, 0.35 + thr * 0.85, 1 - Math.exp(-dt * 5));
    s.afterburnerActive = cfg.hasAfterburner && thr > 0.82;

    this._euler.setFromQuaternion(s.quaternion, 'YXZ');

    const targetRoll = THREE.MathUtils.clamp(-arms.roll * 1.15, -1.25, 1.25);
    const targetPitch = THREE.MathUtils.clamp(arms.pitch * 0.88, -0.95, 0.95);

    const newRoll = THREE.MathUtils.lerp(this._euler.z, targetRoll, 1 - Math.exp(-dt * 5.2));
    const newPitch = THREE.MathUtils.lerp(this._euler.x, targetPitch, 1 - Math.exp(-dt * 4.8));

    const bankTurnRate = Math.sin(newRoll) * 0.95;
    const directYawRate = -arms.yaw * 0.65;
    const newYaw = this._euler.y + (bankTurnRate + directYawRate) * dt;

    this._tmpEuler.set(newPitch, newYaw, newRoll, 'YXZ');
    s.quaternion.setFromEuler(this._tmpEuler);

    const targetSpeed = THREE.MathUtils.lerp(cfg.armsCruiseSpeedMps * 0.55, cfg.armsMaxSpeedMps, thr);
    const pitchAccel = -Math.sin(newPitch) * 14.0;
    const nextSpeed = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(s.airspeedMps, targetSpeed, 1 - Math.exp(-dt * 2.4)) + pitchAccel * dt,
      cfg.armsCruiseSpeedMps * 0.45,
      cfg.armsMaxSpeedMps * 1.15
    );

    this._vForward.set(0, 0, -1).applyQuaternion(s.quaternion);
    s.velocity.copy(this._vForward).multiplyScalar(nextSpeed);
    if (weather && weather.turbulence > 0.15) {
      const t = this.turbClock;
      const bump = weather.turbulence * 1.4;
      s.velocity.y += (Math.sin(t * 2.7) * 0.6 + Math.cos(t * 5.3) * 0.4) * bump;
    }
    s.position.addScaledVector(s.velocity, dt);

    // Soft ground cushion in Arms-Out mode so players skim smoothly without crashing
    const minAlt = groundHeightM + cfg.gearHeightM + 8.0;
    if (s.position.y < minAlt) {
      s.position.y = minAlt;
      if (newPitch < 0) {
        this._tmpEuler.set(Math.max(newPitch, 0.08), newYaw, newRoll, 'YXZ');
        s.quaternion.setFromEuler(this._tmpEuler);
      }
    }

    s.onGround = false;
    this.wasOnGround = false;
    s.stalled = false;
    s.overspeed = false;
    s.flapOverspeed = false;
    s.gearWarning = false;
    s.crashed = false;
    s.blackoutAlpha = 0;
    s.redoutAlpha = 0;
    s.warnings.length = 0;
    s.cautions.length = 0;

    const gApprox = 1.0 / Math.max(0.35, Math.cos(newRoll));
    this.updateDerivedMetrics(groundHeightM, gApprox);
  }

  private stepSuperman(
    dt: number,
    arms: ArmsOutInput,
    groundHeightM: number,
    weather?: LiveWeatherState
  ): void {
    const s = this.state;
    const sm = arms.superman!;

    s.engineRunning = false;
    s.engineCranking = false;
    s.engineRpmNorm = sm.boostNorm;
    s.afterburnerActive = sm.boostNorm > 0.65;

    this._euler.setFromQuaternion(s.quaternion, 'YXZ');
    let newPitch = this._euler.x;
    let newYaw = this._euler.y;
    let newRoll = this._euler.z;
    let gApprox = 1.0;

    if (sm.pose === 'hover') {
      const levelLerp = 1 - Math.exp(-dt * 6.5);
      newRoll = THREE.MathUtils.lerp(this._euler.z, 0, levelLerp);
      newYaw = this._euler.y - sm.hoverTurnRate * 1.45 * dt + (sm.steerDeltaYaw ?? 0);

      if (sm.desktopDirectLook) {
        // Keep exact look pitch while hovering so Super-Sight sightseeing stays aimed where you look!
        newPitch = THREE.MathUtils.clamp(this._euler.x + (sm.steerDeltaPitch ?? 0), -1.48, 1.48);
        this._tmpEuler.set(newPitch, newYaw, 0, 'YXZ');
        this._vForward.set(0, 0, -1).applyEuler(this._tmpEuler);
        this._yawQuat.setFromAxisAngle(this._yAxis, newYaw);
        this._vRight.set(1, 0, 0).applyQuaternion(this._yawQuat);
        this._vTargetVel
          .copy(this._vForward)
          .multiplyScalar(sm.hoverDriftForwardMps)
          .addScaledVector(this._vRight, sm.hoverDriftRightMps);
        this._vTargetVel.y += sm.hoverClimbMps;
      } else {
        newPitch = THREE.MathUtils.lerp(this._euler.x, 0, levelLerp);
        this._yawQuat.setFromAxisAngle(this._yAxis, newYaw);
        this._vTargetVel
          .set(sm.hoverDriftRightMps, 0, -sm.hoverDriftForwardMps)
          .applyQuaternion(this._yawQuat);
        this._vTargetVel.y = sm.hoverClimbMps;
      }

      s.velocity.lerp(this._vTargetVel, 1 - Math.exp(-dt * 5.0));
      const noHoverInput =
        Math.abs(sm.hoverClimbMps) < 0.05 &&
        Math.abs(sm.hoverDriftForwardMps) < 0.05 &&
        Math.abs(sm.hoverDriftRightMps) < 0.05;
      if (noHoverInput && s.velocity.lengthSq() < 0.0064) {
        s.velocity.set(0, 0, 0);
      }
      gApprox = 1.0;
    } else if (sm.pose === 'superman') {
      const aim = sm.aimDirLocal;
      const orientLerp = 1 - Math.exp(-dt * 5.6);

      if (sm.inVr) {
        // 1. Exact, undistorted 3D world-space hand aim vector directly from xrRig -> world space!
        if (sm.aimDirWorld && sm.aimDirWorld.lengthSq() > 0.0001) {
          this._vWorldAim.copy(sm.aimDirWorld).normalize();
        } else {
          this._vWorldAim.copy(aim).applyQuaternion(s.quaternion);
          if (this._vWorldAim.lengthSq() > 0.0001) {
            this._vWorldAim.normalize();
          } else {
            this._vWorldAim.set(0, 0, -1).applyQuaternion(s.quaternion);
          }
        }

        // 2. Separate crisp direction tracking from smooth speed acceleration so flight goes EXACTLY where hands point
        const curSpeed = s.velocity.length();
        const nextSpeed = THREE.MathUtils.lerp(curSpeed, sm.targetSpeedMps, 1 - Math.exp(-dt * 3.2));
        if (curSpeed < 2.0) {
          this._vCurDir.copy(this._vWorldAim);
        } else {
          this._vCurDir.copy(s.velocity).multiplyScalar(1 / curSpeed);
          this._vCurDir.lerp(this._vWorldAim, 1 - Math.exp(-dt * 12.0));
          if (this._vCurDir.lengthSq() > 0.0001) this._vCurDir.normalize();
          else this._vCurDir.copy(this._vWorldAim);
        }
        s.velocity.copy(this._vCurDir).multiplyScalar(nextSpeed);

        // 3. ZERO phantom auto-turning! Rotate heading ONLY when player intentionally pushes a thumbstick.
        newYaw = this._euler.y - sm.hoverTurnRate * 1.35 * dt;
        newPitch = THREE.MathUtils.lerp(this._euler.x, 0, orientLerp);
        newRoll = THREE.MathUtils.lerp(this._euler.z, 0, orientLerp);
        gApprox = 1.0;
      } else {
        // Direct-look Desktop / Mac steering: unlimited 360° yaw, where you look = where you go!
        const totalYawDelta = -arms.roll * 1.65 * dt + (sm.steerDeltaYaw ?? 0);
        const totalPitchDelta = arms.pitch * 1.35 * dt + (sm.steerDeltaPitch ?? 0);
        newYaw = this._euler.y + totalYawDelta;
        newPitch = THREE.MathUtils.clamp(this._euler.x + totalPitchDelta, -1.48, 1.48);

        // Subtle cinematic bank roll driven by turn rate (right turn = negative yaw = right wing down)
        const yawRate = totalYawDelta / Math.max(dt, 0.008);
        const targetRoll = THREE.MathUtils.clamp(yawRate * 0.14, -0.32, 0.32);
        newRoll = THREE.MathUtils.lerp(this._euler.z, targetRoll, 1 - Math.exp(-dt * 6.5));

        this._tmpEuler.set(newPitch, newYaw, newRoll, 'YXZ');
        this._vWorldAim.set(0, 0, -1).applyEuler(this._tmpEuler).normalize();

        // Separate crisp direction tracking from smooth speed acceleration so turns carve cleanly where you look
        const curSpeed = s.velocity.length();
        const nextSpeed = THREE.MathUtils.lerp(curSpeed, sm.targetSpeedMps, 1 - Math.exp(-dt * 3.2));
        if (curSpeed < 2.0) {
          this._vCurDir.copy(this._vWorldAim);
        } else {
          this._vCurDir.copy(s.velocity).multiplyScalar(1 / curSpeed);
          this._vCurDir.lerp(this._vWorldAim, 1 - Math.exp(-dt * 10.5));
          if (this._vCurDir.lengthSq() > 0.0001) this._vCurDir.normalize();
          else this._vCurDir.copy(this._vWorldAim);
        }
        s.velocity.copy(this._vCurDir).multiplyScalar(nextSpeed);
        gApprox = 1.0 / Math.max(0.6, Math.cos(newRoll));
      }
    } else {
      // Eagle Glide (arms spread wide in Superman mode)
      const maxRoll = sm.inVr ? 0.75 : 1.05;
      const targetRoll = THREE.MathUtils.clamp(-arms.roll * maxRoll, -maxRoll, maxRoll);
      const targetPitch = THREE.MathUtils.clamp(arms.pitch * 0.78, -0.78, 0.78);

      newRoll = THREE.MathUtils.lerp(this._euler.z, targetRoll, 1 - Math.exp(-dt * 5.0));
      newPitch = THREE.MathUtils.lerp(this._euler.x, targetPitch, 1 - Math.exp(-dt * 4.6));

      const bankTurnRate = Math.sin(newRoll) * 0.95;
      const directYawRate = -arms.yaw * 0.65;
      newYaw = this._euler.y + (bankTurnRate + directYawRate) * dt;

      this._tmpEuler.set(newPitch, newYaw, newRoll, 'YXZ');
      this._vWorldAim.set(0, 0, -1).applyEuler(this._tmpEuler);
      this._vTargetVel.copy(this._vWorldAim).multiplyScalar(sm.targetSpeedMps);
      s.velocity.lerp(this._vTargetVel, 1 - Math.exp(-dt * 3.0));
      gApprox = 1.0 / Math.max(0.45, Math.cos(newRoll));
    }

    this._tmpEuler.set(newPitch, newYaw, newRoll, 'YXZ');
    s.quaternion.setFromEuler(this._tmpEuler);

    if (weather && weather.turbulence > 0.2 && sm.pose !== 'hover') {
      const t = this.turbClock;
      const bump = weather.turbulence * 0.8;
      s.velocity.y += (Math.sin(t * 2.5) * 0.55 + Math.cos(t * 4.9) * 0.45) * bump;
    }

    s.position.addScaledVector(s.velocity, dt);

    // Soft ground cushion so player can hover right over landmarks without crashing
    const minAlt = groundHeightM + 3.5;
    if (s.position.y < minAlt) {
      s.position.y = minAlt;
      if (s.velocity.y < 0) s.velocity.y = 0;
    }

    s.onGround = false;
    this.wasOnGround = false;
    s.stalled = false;
    s.overspeed = false;
    s.flapOverspeed = false;
    s.gearWarning = false;
    s.crashed = false;
    s.blackoutAlpha = 0;
    s.redoutAlpha = 0;
    s.aoaDeg = 0;
    s.slipDeg = 0;
    s.warnings.length = 0;
    s.cautions.length = 0;

    this.updateDerivedMetrics(groundHeightM, gApprox);
  }

  private stepCockpit(
    dt: number,
    controls: ControlInputs,
    groundHeightM: number,
    starterDt: number,
    weather?: LiveWeatherState
  ): void {
    const s = this.state;
    const cfg = this.config;
    const isStrict = this.mode === 'cockpit_strict';

    s.warnings.length = 0;
    s.cautions.length = 0;

    // 1. Engine & Systems Simulation (auto-latched cranking supports both tap and hold in VR & desktop!)
    const canRunEngine =
      controls.masterSwitch &&
      s.fuelPct > 0.1 &&
      (!cfg.hasMixture || controls.mixture > 0.15 || !isStrict);

    if (!isStrict) {
      s.engineRunning = controls.masterSwitch && s.fuelPct > 0.1;
      s.engineCranking = false;
      this.starterLatchTime = 0;
    } else {
      if (!canRunEngine) {
        s.engineRunning = false;
        s.engineCranking = false;
        this.starterTimer = 0;
        this.starterLatchTime = 0;
      } else if (!s.engineRunning) {
        if (controls.starterHeld) {
          this.starterLatchTime = Math.max(this.starterLatchTime, 1.05);
        }
        if (controls.starterHeld || this.starterLatchTime > 0) {
          this.isCranking = true;
          s.engineCranking = true;
          this.starterLatchTime = Math.max(0, this.starterLatchTime - starterDt);
          this.starterTimer += starterDt;
          s.engineRpmNorm = THREE.MathUtils.lerp(s.engineRpmNorm, 0.24, 1 - Math.exp(-starterDt * 6));
          if (this.starterTimer >= 0.95) {
            s.engineRunning = true;
            s.engineCranking = false;
            this.starterTimer = 0;
            this.starterLatchTime = 0;
            this.isCranking = false;
          }
        } else {
          s.engineCranking = false;
          this.starterTimer = Math.max(0, this.starterTimer - starterDt * 2);
        }
      } else {
        s.engineCranking = false;
        this.starterLatchTime = 0;
      }
    }

    const mixFactor = cfg.hasMixture ? (isStrict ? THREE.MathUtils.clamp(controls.mixture, 0, 1) : 1) : 1;

    // Forgiving Mode Alpha-Floor Autothrottle Assist: prevents accidental low-speed stalls during climbs/turns
    // while still letting you chop throttle to idle (<12%) near the ground to land smoothly!
    const currentKts = s.velocity.length() * MPS_TO_KTS;
    const currentAglM = Math.max(0, s.position.y - groundHeightM);
    const intentionallyLanding = controls.throttle < 0.12 && currentAglM < 60;
    let effectiveThrottle = controls.throttle;
    if (!isStrict && !s.onGround && s.engineRunning && !intentionallyLanding) {
      const safeFloorKts = cfg.stallSpeedKts * 1.32;
      if (currentKts < safeFloorKts) {
        const deficit = THREE.MathUtils.clamp((safeFloorKts - currentKts) / (cfg.stallSpeedKts * 0.35), 0, 1);
        effectiveThrottle = Math.max(effectiveThrottle, 0.76 + deficit * 0.24);
      }
    }

    const abActive =
      s.engineRunning && cfg.hasAfterburner && effectiveThrottle > 0.85 && s.fuelPct > 0.5;
    s.afterburnerActive = abActive;

    const targetRpm = s.engineRunning
      ? 0.22 + effectiveThrottle * 0.78 * mixFactor + (abActive ? 0.22 : 0)
      : s.engineCranking && controls.masterSwitch
      ? 0.24
      : 0;
    const spoolRate = cfg.propeller ? 4.8 : 2.4;
    s.engineRpmNorm = THREE.MathUtils.lerp(s.engineRpmNorm, targetRpm, 1 - Math.exp(-dt * spoolRate));

    if (s.engineRunning) {
      const burnRate = (abActive ? 0.12 : 0.018) * (0.25 + effectiveThrottle);
      s.fuelPct = Math.max(0, s.fuelPct - burnRate * dt);
    }

    // 2. Basis Vectors & Local Airflow
    this._vForward.set(0, 0, -1).applyQuaternion(s.quaternion);
    this._vRight.set(1, 0, 0).applyQuaternion(s.quaternion);
    this._vUp.set(0, 1, 0).applyQuaternion(s.quaternion);

    this._invQuat.copy(s.quaternion).invert();
    this._vLocalVel.copy(s.velocity).applyQuaternion(this._invQuat);

    const forwardSpeed = Math.max(0, -this._vLocalVel.z);
    const totalSpeed = s.velocity.length();
    const bodyCfg = PLANET_CONFIGS[this.celestialBody] ?? PLANET_CONFIGS.earth;
    const activeGravity = bodyCfg.gravityMps2;
    const isMars = this.celestialBody === 'mars';
    const isTitan = this.celestialBody === 'titan';
    const altDensity =
      AIR_DENSITY_SEA *
      (isMars ? 0.38 : bodyCfg.airDensityRatio) *
      Math.exp(-Math.max(0, s.position.y) / (isTitan ? 20000 : isMars ? 11100 : 8500));
    const qBar = 0.5 * altDensity * totalSpeed * totalSpeed;

    const aoaRad =
      totalSpeed > 2.5 ? Math.atan2(-this._vLocalVel.y, Math.max(2.0, -this._vLocalVel.z)) : 0;
    const aoaDeg = THREE.MathUtils.radToDeg(aoaRad);
    const slipRad =
      totalSpeed > 2.5 ? Math.atan2(this._vLocalVel.x, Math.max(2.0, -this._vLocalVel.z)) : 0;
    const slipDeg = THREE.MathUtils.radToDeg(slipRad);

    const flapFrac = controls.flaps / 3;
    const speedKts = totalSpeed * MPS_TO_KTS;

    // 3. Lift & Drag Coefficients
    const critAoa = cfg.criticalAoaDeg - flapFrac * 2.0;
    const stallTrigger = isStrict ? critAoa : critAoa + 10.0;
    const isStalled = isStrict
      ? !s.onGround && totalSpeed > 8 && Math.abs(aoaDeg) > stallTrigger
      : !s.onGround &&
        currentAglM > 15 &&
        !intentionallyLanding &&
        speedKts < cfg.stallSpeedKts * 0.82 &&
        Math.abs(aoaDeg) > stallTrigger;
    s.stalled = isStalled;

    const clampedAoaRad = THREE.MathUtils.clamp(aoaRad, -0.55, 0.55);
    let cl = cfg.cl0 + cfg.clAlpha * clampedAoaRad + flapFrac * cfg.flapClBonus;
    if (isStalled) {
      const excess = Math.min(1, (Math.abs(aoaDeg) - stallTrigger) / 14);
      cl *= 1 - excess * (isStrict ? 0.58 : 0.12);
    }
    cl = THREE.MathUtils.clamp(cl, -cfg.clMax * 0.7, cfg.clMax + flapFrac * cfg.flapClBonus);

    const gearDrag = cfg.hasRetractableGear && controls.gearDown ? cfg.gearDragBonus : 0;
    const brakeDrag = cfg.hasAirbrake && controls.airbrake ? cfg.airbrakeDragBonus : 0;
    const stallDrag = isStalled ? (isStrict ? 0.12 : 0.03) : 0;
    const cd =
      cfg.cd0 +
      cfg.inducedDragK * cl * cl +
      flapFrac * cfg.flapDragBonus +
      gearDrag +
      brakeDrag +
      stallDrag;

    // In Forgiving mode, ensure a gentle aerodynamic lift cushion when airborne above minimum flying speed
    const effectiveLiftQ =
      !isStrict && !s.onGround && !intentionallyLanding
        ? Math.max(qBar, 0.5 * altDensity * Math.pow((cfg.stallSpeedKts * 0.92) / MPS_TO_KTS, 2))
        : qBar;
    const liftMag = effectiveLiftQ * cfg.wingAreaM2 * cl;
    const dragMag = qBar * cfg.wingAreaM2 * cd;
    const sideForceMag = -qBar * cfg.wingAreaM2 * 0.42 * slipRad;

    // 4. Engine Thrust
    let thrustMag = 0;
    if (s.engineRunning) {
      const airDensityThrust = Math.max(0.28, altDensity / AIR_DENSITY_SEA);
      const baseThrust = abActive
        ? cfg.afterburnerThrustN
        : cfg.maxThrustN * Math.pow(Math.max(0, s.engineRpmNorm), 1.15);
      const propEff = cfg.propeller
        ? THREE.MathUtils.clamp(1.15 - (speedKts / cfg.vneKts) * 0.45, 0.45, 1.15)
        : 1.0;
      thrustMag = baseThrust * airDensityThrust * propEff;
    }

    // 5. Sum Forces in World Frame
    this._vForce.set(0, -cfg.massKg * activeGravity, 0);
    this._vForce.addScaledVector(this._vForward, thrustMag);
    this._vForce.addScaledVector(this._vUp, liftMag);
    this._vForce.addScaledVector(this._vRight, sideForceMag);

    // Mars thin-air Forgiving hover assist at low speeds (< 35 kt) for smooth lander approaches
    if (isMars && !isStrict && !s.onGround && s.engineRunning && speedKts < 35 && controls.throttle > 0.25) {
      const hoverFactor = THREE.MathUtils.clamp((35 - speedKts) / 20, 0, 1);
      const liftUp = cfg.massKg * activeGravity * THREE.MathUtils.clamp(controls.throttle * 1.48, 0, 1.35);
      this._vForce.y += (liftUp - s.velocity.y * cfg.massKg * 0.4) * hoverFactor * 0.65;
    }

    if (totalSpeed > 0.2) {
      this._vForce.addScaledVector(s.velocity, -dragMag / totalSpeed);
    }

    // Live weather wind drift & atmospheric turbulence (airborne only so parked aircraft stay rock-solid!)
    if (weather && !s.onGround) {
      const windScale = isStrict ? 0.55 : 0.22;
      if (weather.windSpeedMps > 0.5) {
        const windRad = THREE.MathUtils.degToRad(weather.windDirDeg);
        // Wind blows FROM windDirDeg: 0° = from North (+Z), 90° = from East (-X)
        const wx = -Math.sin(windRad) * weather.windSpeedMps;
        const wz = Math.cos(windRad) * weather.windSpeedMps;
        this._vForce.x += wx * cfg.massKg * 0.18 * windScale;
        this._vForce.z += wz * cfg.massKg * 0.18 * windScale;
      }
      if (weather.turbulence > 0.08) {
        const t = this.turbClock;
        const turbAmp = weather.turbulence * (isStrict ? 1.0 : 0.45);
        const gustY = (Math.sin(t * 2.3) * 0.55 + Math.cos(t * 5.1) * 0.45) * 4.8 * turbAmp;
        this._vForce.y += gustY * cfg.massKg;
        s.angularVelocity.z += Math.sin(t * 3.7 + 1.1) * 0.28 * turbAmp * dt;
        s.angularVelocity.x += Math.cos(t * 2.9 - 0.5) * 0.16 * turbAmp * dt;
      }
    }

    // 6. Ground Contact & Runway Physics
    const minY = groundHeightM + cfg.gearHeightM;
    const gearReady = !cfg.hasRetractableGear || controls.gearDown;
    let normalForce = 0;

    if (s.position.y <= minY + 0.05) {
      s.position.y = minY;
      s.onGround = true;

      if (!this.wasOnGround && totalSpeed > 6) {
        this.justTouchedDown = true;
        this.lastTouchdownVSpeedMps = Math.abs(s.velocity.y);
        this.lastTouchdownHSpeedMps = Math.hypot(s.velocity.x, s.velocity.z);
      }

      if (s.velocity.y < -6.5 && isStrict) {
        s.warnings.push('HARD LANDING');
      }
      if (!gearReady && totalSpeed > 15) {
        s.warnings.push('GEAR UP BELLY SCRAPE');
      }

      if (s.velocity.y < 0) {
        s.velocity.y = !isStrict ? Math.max(0, -s.velocity.y * 0.12) : 0;
      }

      if (this._vForce.y < 0) {
        normalForce = -this._vForce.y;
        this._vForce.y = 0;
      }

      if (!isStrict && s.engineRunning && controls.throttle > 0.35) {
        controls.parkingBrake = false;
      }

      const forgivingTakeoff = !isStrict && s.engineRunning && controls.throttle > 0.55 && controls.brakes < 0.1;
      const brakeCoeff = controls.parkingBrake
        ? 0.55
        : forgivingTakeoff
        ? 0.008
        : 0.025 + controls.brakes * 0.42;
      const bellyCoeff = isStrict ? (gearReady ? 0 : 0.65) : 0.02;
      const horizSpeed = Math.hypot(s.velocity.x, s.velocity.z);

      // Rough-terrain forgiving takeoff boost & unstick vertical lift so planes always escape any crash spot!
      if (forgivingTakeoff) {
        const stallMps = cfg.stallSpeedKts / MPS_TO_KTS;
        if (forwardSpeed < stallMps * 1.15) {
          this._vForce.addScaledVector(this._vForward, cfg.massKg * 4.5);
        }
        if (
          controls.throttle > 0.65 &&
          controls.pitch > 0.12 &&
          (forwardSpeed > 8 || (controls.throttle > 0.78 && controls.pitch > 0.2))
        ) {
          this._vForce.y += cfg.massKg * (activeGravity * 1.28);
        }
      }
      if (horizSpeed > 0.05) {
        const frictionForce =
          (brakeCoeff + bellyCoeff) * Math.max(normalForce, cfg.massKg * GRAVITY * 0.5);
        const fx = (s.velocity.x / horizSpeed) * frictionForce;
        const fz = (s.velocity.z / horizSpeed) * frictionForce;
        this._vForce.x -= fx;
        this._vForce.z -= fz;
        if (
          (controls.parkingBrake || controls.throttle < 0.04) &&
          horizSpeed < 2.0 &&
          thrustMag < cfg.massKg * 2.5
        ) {
          const brakeDecay = Math.exp(-dt * 12);
          s.velocity.x *= brakeDecay;
          s.velocity.z *= brakeDecay;
        }
      }
    } else {
      s.onGround = false;
    }
    this.wasOnGround = s.onGround;

    // Integrate linear velocity & position
    const invMass = 1 / cfg.massKg;
    s.velocity.x += this._vForce.x * invMass * dt;
    s.velocity.y += this._vForce.y * invMass * dt;
    s.velocity.z += this._vForce.z * invMass * dt;

    const maxAllowedMps = (cfg.vneKts * (isStrict ? 1.25 : 1.04)) / MPS_TO_KTS;
    if (s.velocity.lengthSq() > maxAllowedMps * maxAllowedMps) {
      s.velocity.setLength(maxAllowedMps);
    }

    s.position.addScaledVector(s.velocity, dt);
    if (s.position.y < minY) {
      s.position.y = minY;
      if (s.velocity.y < 0) s.velocity.y = 0;
    }

    // 7. Rotational Dynamics (Crisp, reliable pitch/roll/yaw authority — never deadens S pull-up!)
    const refSpeed = (cfg.cruiseSpeedKts * 0.65) / MPS_TO_KTS;
    const speedRatio = Math.max(0, forwardSpeed) / refSpeed;
    const propWash = cfg.propeller && s.engineRunning ? 0.24 * s.engineRpmNorm : 0.08;
    const controlEff = isStrict
      ? THREE.MathUtils.clamp(speedRatio * 0.88 + propWash, 0.24, 1.40)
      : THREE.MathUtils.clamp(0.62 + speedRatio * 0.58, 0.62, 1.35);
    const eff = s.onGround ? Math.max(0.35, controlEff) : controlEff;

    this._euler.setFromQuaternion(s.quaternion, 'YXZ');
    const pitchDegNow = THREE.MathUtils.radToDeg(this._euler.x);

    let pitchCmd = controls.pitch + controls.trim * 0.35;
    const rollCmd = controls.roll;
    let yawCmd = controls.yaw;

    if (!isStrict) {
      if (Math.abs(yawCmd) < 0.05 && !s.onGround) {
        yawCmd = rollCmd * 0.32;
      }
      // Smooth Forgiving pitch-angle envelope (+38° max climb / -45° max dive) instead of cutting S pull-up early!
      if (pitchDegNow > 36 && pitchCmd > 0) {
        pitchCmd *= THREE.MathUtils.clamp((44 - pitchDegNow) / 8, 0, 1);
      } else if (pitchDegNow < -42 && pitchCmd < 0) {
        pitchCmd *= THREE.MathUtils.clamp((50 + pitchDegNow) / 8, 0, 1);
      }
    }

    // Gentle weathervane pitch stability: strongest when stick is neutral, yields smoothly when pilot holds W/S!
    const trimAoaRad = THREE.MathUtils.degToRad(2.2 + flapFrac * 1.5);
    const boundedAoaErr = THREE.MathUtils.clamp(aoaRad - trimAoaRad, -0.28, 0.28);
    const stickYield = 1 - Math.min(0.78, Math.abs(controls.pitch) * 0.78);
    const pitchStability = -boundedAoaErr * (isStrict ? 0.95 : 1.05) * stickYield * Math.min(1.1, eff);

    const dihedralRestore =
      !isStrict && Math.abs(rollCmd) < 0.04 ? Math.sin(-this._euler.z) * 0.42 : 0;
    const torqueRollEffect = isStrict && s.engineRunning ? -cfg.torqueRoll * s.engineRpmNorm : 0;
    const adverseYawEffect = isStrict ? -rollCmd * cfg.adverseYaw * Math.min(1, eff) : 0;
    const weathervaneYaw = -THREE.MathUtils.clamp(slipRad, -0.35, 0.35) * 1.6 * Math.min(1.2, eff);

    let stallPitchDrop = 0;
    let stallWingDrop = 0;
    if (isStalled && isStrict) {
      stallPitchDrop = -0.65;
      stallWingDrop = (Math.sin(s.position.x * 0.13 + slipRad * 4) >= 0 ? 1 : -1) * 0.85;
    }

    const groundSteerYaw = s.onGround ? -yawCmd * Math.min(1.2, forwardSpeed * 0.08) : 0;

    const pitchRateTarget =
      pitchCmd * cfg.pitchAuthority * eff + pitchStability + stallPitchDrop;
    const rollRateTarget =
      -rollCmd * cfg.rollAuthority * eff + dihedralRestore + torqueRollEffect + stallWingDrop;
    const yawRateTarget = s.onGround
      ? groundSteerYaw
      : -yawCmd * cfg.yawAuthority * eff + weathervaneYaw + adverseYawEffect;

    const damp = isStrict ? 4.8 : 7.2;
    const dampAlpha = 1 - Math.exp(-dt * damp);
    s.angularVelocity.x = THREE.MathUtils.lerp(
      s.angularVelocity.x,
      s.onGround && pitchRateTarget < 0 ? 0 : pitchRateTarget,
      dampAlpha
    );
    s.angularVelocity.z = THREE.MathUtils.lerp(
      s.angularVelocity.z,
      s.onGround ? -this._euler.z * 4.0 : rollRateTarget,
      dampAlpha
    );
    s.angularVelocity.y = THREE.MathUtils.lerp(
      s.angularVelocity.y,
      yawRateTarget,
      dampAlpha
    );

    this._tmpEuler.set(
      s.angularVelocity.x * dt,
      s.angularVelocity.y * dt,
      s.angularVelocity.z * dt,
      'YXZ'
    );
    this._dq.setFromEuler(this._tmpEuler);
    s.quaternion.multiply(this._dq).normalize();

    if (s.onGround) {
      this._euler.setFromQuaternion(s.quaternion, 'YXZ');
      this._euler.z = THREE.MathUtils.lerp(this._euler.z, 0, 1 - Math.exp(-dt * 12));
      if (this._euler.x < -0.04) this._euler.x = -0.04;
      s.quaternion.setFromEuler(this._euler);
    }

    // 8. G-Force, Warnings & Physiological Effects
    const feltAccelY = (liftMag * invMass) / GRAVITY;
    const gForce = s.onGround ? 1.0 : THREE.MathUtils.clamp(feltAccelY, -4.5, 11.0);

    if (isStrict) {
      if (gForce > cfg.maxG * 0.8) {
        s.blackoutAlpha = Math.min(0.88, s.blackoutAlpha + dt * 0.65);
        s.warnings.push('OVER-G');
      } else {
        s.blackoutAlpha = Math.max(0, s.blackoutAlpha - dt * 0.9);
      }
      if (gForce < cfg.minG * 0.85) {
        s.redoutAlpha = Math.min(0.65, s.redoutAlpha + dt * 0.7);
        s.warnings.push('NEG-G');
      } else {
        s.redoutAlpha = Math.max(0, s.redoutAlpha - dt * 0.9);
      }
    } else {
      s.blackoutAlpha = 0;
      s.redoutAlpha = 0;
    }

    s.overspeed = speedKts > cfg.vneKts;
    s.flapOverspeed = controls.flaps > 0 && speedKts > cfg.flapMaxKts;
    s.gearWarning =
      cfg.hasRetractableGear &&
      !controls.gearDown &&
      s.position.y - groundHeightM < 75 &&
      controls.throttle < 0.35;

    if (s.stalled) s.warnings.push('STALL');
    if (s.overspeed) s.warnings.push('OVERSPEED');
    if (s.flapOverspeed) s.cautions.push('FLAPS OVERSPEED');
    if (s.gearWarning) s.warnings.push('LANDING GEAR');
    if (!s.engineRunning) {
      s.cautions.push(
        isStrict
          ? !controls.masterSwitch
            ? 'MASTER OFF'
            : cfg.hasMixture && controls.mixture < 0.2
            ? 'MIXTURE CUTOFF'
            : s.engineCranking
            ? 'CRANKING...'
            : 'TAP/HOLD STARTER'
          : 'ENGINE OFF'
      );
    }
    if (controls.parkingBrake && s.onGround) s.cautions.push('PARKING BRAKE');
    if (s.fuelPct < 10) s.warnings.push('LOW FUEL');

    s.aoaDeg = aoaDeg;
    s.slipDeg = slipDeg;
    this.updateDerivedMetrics(groundHeightM, gForce);
  }

  private updateDerivedMetrics(groundHeightM: number, gForce: number): void {
    const s = this.state;
    s.airspeedMps = s.velocity.length();
    s.airspeedKts = s.airspeedMps * MPS_TO_KTS;
    s.mach = s.airspeedMps / 340.3;
    s.altitudeM = s.position.y;
    s.altitudeFt = s.position.y * M_TO_FT;
    s.aglM = Math.max(0, s.position.y - groundHeightM);
    s.verticalSpeedFpm = s.velocity.y * MPS_TO_FPM;
    s.gForce = THREE.MathUtils.lerp(s.gForce, gForce, 0.25);

    this._euler.setFromQuaternion(s.quaternion, 'YXZ');
    s.pitchDeg = THREE.MathUtils.radToDeg(this._euler.x);
    s.rollDeg = THREE.MathUtils.radToDeg(-this._euler.z);
    let hdg = THREE.MathUtils.radToDeg(-this._euler.y) % 360;
    if (hdg < 0) hdg += 360;
    s.headingDeg = hdg;
  }
}
