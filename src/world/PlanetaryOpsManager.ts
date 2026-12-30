import * as THREE from 'three';
import { CelestialBody, FlightState, PlanetaryBody } from '../types';
import { PLANET_CONFIGS } from './PlanetaryData';

export interface PlanetaryOpsTelemetry {
  active: boolean;
  body: PlanetaryBody;
  siteName: string;
  targetDistM: number;
  targetBearingDeg: number;
  vSpeedMps: number;
  hSpeedMps: number;
  aglM: number;
  landed: boolean;
  grade: 'A+' | 'B' | 'C' | 'CRASH' | null;
  statusLine: string;
}

const DUST_COUNT = 160;

export class PlanetaryOpsManager {
  public readonly group = new THREE.Group();

  private active = false;
  private body: PlanetaryBody = 'moon';
  private siteName = 'Tranquility Base';
  private padCenter = new THREE.Vector3(0, 0, -240);
  private landed = false;
  private grade: PlanetaryOpsTelemetry['grade'] = null;
  private statusLine = 'Descend toward green landing beacon';
  private clock = 0;

  private moonComplex = new THREE.Group();
  private marsComplex = new THREE.Group();
  private padRingMat: THREE.MeshBasicMaterial | null = null;
  private dustPoints: THREE.Points | null = null;
  private dustPos: Float32Array;
  private dustVel: Float32Array;
  private dustLife: Float32Array;
  private dustMat: THREE.PointsMaterial | null = null;

  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    this.dustPos = new Float32Array(DUST_COUNT * 3);
    this.dustVel = new Float32Array(DUST_COUNT * 3);
    this.dustLife = new Float32Array(DUST_COUNT);

    this.buildMoonBase();
    this.buildMarsBase();
    this.buildDustPlume();

    this.group.add(this.moonComplex);
    this.group.add(this.marsComplex);
    scene.add(this.group);
  }

  private buildMoonBase(): void {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe6b84d,
      metalness: 0.85,
      roughness: 0.28
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      metalness: 0.65,
      roughness: 0.35
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      metalness: 0.8,
      roughness: 0.4
    });

    // Apollo Eagle LM descent stage + ascent stage offset beside landing zone
    const eagle = new THREE.Group();
    eagle.position.set(22, 0, -14);

    const descent = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.3, 1.8, 8), goldMat);
    descent.position.y = 2.0;
    eagle.add(descent);

    const ascent = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.0, 2.8), metalMat);
    ascent.position.y = 3.85;
    eagle.add(ascent);

    const hatch = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.9, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x111827 })
    );
    hatch.position.set(0, 3.65, 1.42);
    eagle.add(hatch);

    // 4 Spider landing legs + circular footpads
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const sx = Math.cos(ang);
      const sz = Math.sin(ang);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6), legMat);
      leg.position.set(sx * 2.55, 1.15, sz * 2.55);
      leg.rotation.z = -sx * 0.55;
      leg.rotation.x = sz * 0.55;
      eagle.add(leg);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.14, 10), goldMat);
      foot.position.set(sx * 3.4, 0.08, sz * 3.4);
      eagle.add(foot);
    }
    this.moonComplex.add(eagle);

    // Flagpole nearby
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.9, 6), metalMat);
    pole.position.set(14, 1.45, -8);
    this.moonComplex.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.85, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6 })
    );
    flag.position.set(14.7, 2.45, -8);
    this.moonComplex.add(flag);

    this.moonComplex.add(this.createTargetPad(0x22c55e, 18));
  }

  private buildMarsBase(): void {
    const habMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.45,
      metalness: 0.2
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.5,
      metalness: 0.15
    });
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      metalness: 0.6,
      roughness: 0.25
    });

    const hab = new THREE.Group();
    hab.position.set(28, 0, -16);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
      habMat
    );
    hab.add(dome);

    const airlock = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 4.4, 12), accentMat);
    airlock.rotation.x = Math.PI / 2;
    airlock.position.set(0, 1.6, 6.2);
    hab.add(airlock);

    // Solar Array wings
    for (let i = -1; i <= 1; i += 2) {
      const array = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.15, 2.6), panelMat);
      array.position.set(i * 10.5, 1.8, -2);
      array.rotation.x = -0.35;
      hab.add(array);
    }

    this.marsComplex.add(hab);
    this.marsComplex.add(this.createTargetPad(0x38bdf8, 22));
  }

  private createTargetPad(colorHex: number, radius: number): THREE.Group {
    const grp = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(radius - 1.1, radius, 40);
    ringGeo.rotateX(-Math.PI / 2);
    this.padRingMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    const ring = new THREE.Mesh(ringGeo, this.padRingMat);
    ring.position.y = 0.65;
    grp.add(ring);

    const innerGeo = new THREE.RingGeometry(4.2, 5.0, 24);
    innerGeo.rotateX(-Math.PI / 2);
    const inner = new THREE.Mesh(innerGeo, this.padRingMat);
    inner.position.y = 0.7;
    grp.add(inner);

    // 4 Corner strobe beacon poles
    const beaconGeo = new THREE.SphereGeometry(0.65, 10, 8);
    const beaconMat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const b = new THREE.Mesh(beaconGeo, beaconMat);
      b.position.set(Math.cos(a) * radius, 1.5, Math.sin(a) * radius);
      grp.add(b);
    }
    return grp;
  }

  private buildDustPlume(): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 2.8,
      transparent: true,
      opacity: 0.52,
      depthWrite: false
    });
    this.dustPoints = new THREE.Points(geo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.dustPoints.visible = false;
    this.group.add(this.dustPoints);
  }

  public start(
    body: CelestialBody,
    siteName: string,
    padX: number,
    padZ: number,
    groundY: number
  ): void {
    if (body === 'earth') {
      this.stop();
      return;
    }
    this.active = true;
    this.body = body;
    this.siteName = siteName;
    this.padCenter.set(padX, groundY, padZ);
    this.landed = false;
    this.grade = null;
    this.statusLine = `Descend smoothly onto ${siteName} pad (< 2.5 m/s for A+)`;

    this.group.visible = true;
    this.moonComplex.visible = body === 'moon';
    this.marsComplex.visible = body !== 'moon';
    this.moonComplex.position.copy(this.padCenter);
    this.marsComplex.position.copy(this.padCenter);

    if (this.dustMat) {
      const dustColors: Record<PlanetaryBody, number> = {
        moon: 0xcfd4dc,
        mars: 0xd99668,
        titan: 0xd9a05b,
        enceladus: 0xe0f2fe,
        europa: 0xe6f0fa
      };
      this.dustMat.color.setHex(dustColors[body] ?? 0xcfd4dc);
    }
    this.dustLife.fill(0);
  }

  public stop(): void {
    this.active = false;
    this.group.visible = false;
    if (this.dustPoints) this.dustPoints.visible = false;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getTelemetry(state: FlightState): PlanetaryOpsTelemetry {
    const dx = this.padCenter.x - state.position.x;
    const dz = this.padCenter.z - state.position.z;
    const dist = Math.hypot(dx, dz);
    let brg = THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) % 360;
    if (brg < 0) brg += 360;
    return {
      active: this.active,
      body: this.body,
      siteName: this.siteName,
      targetDistM: Math.round(dist),
      targetBearingDeg: Math.round(brg),
      vSpeedMps: Math.abs(state.velocity.y),
      hSpeedMps: Math.hypot(state.velocity.x, state.velocity.z),
      aglM: state.aglM,
      landed: this.landed,
      grade: this.grade,
      statusLine: this.statusLine
    };
  }

  public update(
    dt: number,
    state: FlightState,
    throttle: number,
    groundYAtPad: number,
    justTouchedDown: boolean,
    touchVSpeedMps: number,
    touchHSpeedMps: number
  ): PlanetaryOpsTelemetry {
    this.clock += dt;
    if (!this.active) {
      return this.getTelemetry(state);
    }

    // Keep landing complex seated on DEM terrain as high-res tiles finish decoding
    this.padCenter.y = groundYAtPad;
    this.moonComplex.position.copy(this.padCenter);
    this.marsComplex.position.copy(this.padCenter);

    if (this.padRingMat) {
      this.padRingMat.opacity = 0.55 + Math.sin(this.clock * 4.5) * 0.25;
    }

    // Evaluate touchdown grade
    if (justTouchedDown && !this.landed) {
      const dist = Math.hypot(this.padCenter.x - state.position.x, this.padCenter.z - state.position.z);
      this.landed = true;
      if (touchVSpeedMps > 6.5 || touchHSpeedMps > 12.0) {
        this.grade = 'CRASH';
        this.statusLine = `Hard impact (${touchVSpeedMps.toFixed(1)} m/s) · Reset to retry`;
      } else if (touchVSpeedMps <= 2.4 && touchHSpeedMps <= 2.5 && dist <= 32) {
        this.grade = 'A+';
        this.statusLine = `Tranquility Base! Pinpoint touchdown (${touchVSpeedMps.toFixed(1)} m/s · ${Math.round(dist)} m off center)`;
      } else if (touchVSpeedMps <= 4.0 && dist <= 85) {
        this.grade = 'B';
        this.statusLine = `Safe landing (${touchVSpeedMps.toFixed(1)} m/s · ${Math.round(dist)} m from pad)`;
      } else {
        this.grade = 'C';
        this.statusLine = `Survived touchdown (${touchVSpeedMps.toFixed(1)} m/s · ${Math.round(dist)} m from pad)`;
      }
    } else if (this.landed && state.aglM > 8) {
      this.landed = false;
      this.grade = null;
      this.statusLine = `Airborne — line up on ${this.siteName} pad`;
    }

    // Dynamic Regolith Dust Plume kicked up below spacecraft when low + firing thruster
    if (this.dustPoints) {
      const blowing = state.aglM < 38 && throttle > 0.15;
      this.dustPoints.visible = blowing || this.dustLife.some((l) => l > 0.02);
      if (this.dustPoints.visible) {
        const intensity = blowing ? Math.max(0.25, (1 - state.aglM / 38) * throttle) : 0;
        const posAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < DUST_COUNT; i++) {
          this.dustLife[i] -= dt * 1.1;
          if (this.dustLife[i] <= 0 && blowing && Math.random() < intensity * 0.45) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 8 + Math.random() * 24 * intensity;
            this.dustPos[i * 3 + 0] = state.position.x + Math.cos(ang) * 1.8;
            this.dustPos[i * 3 + 1] = state.position.y - state.aglM + 0.6;
            this.dustPos[i * 3 + 2] = state.position.z + Math.sin(ang) * 1.8;
            this.dustVel[i * 3 + 0] = Math.cos(ang) * spd;
            this.dustVel[i * 3 + 1] = 2.0 + Math.random() * 5.0 * intensity;
            this.dustVel[i * 3 + 2] = Math.sin(ang) * spd;
            this.dustLife[i] = 0.7 + Math.random() * 0.6;
          } else if (this.dustLife[i] > 0) {
            this.dustPos[i * 3 + 0] += this.dustVel[i * 3 + 0] * dt;
            this.dustPos[i * 3 + 1] += this.dustVel[i * 3 + 1] * dt;
            this.dustPos[i * 3 + 2] += this.dustVel[i * 3 + 2] * dt;
            this.dustVel[i * 3 + 1] -= (PLANET_CONFIGS[this.body]?.gravityMps2 ?? 1.62) * dt;
          } else {
            this.dustPos[i * 3 + 1] = -99999;
          }
        }
        posAttr.needsUpdate = true;
      }
    }

    return this.getTelemetry(state);
  }
}
