import * as THREE from 'three';
import { AircraftConfig, ControlInputs, FlightMode, FlightState, InteractiveControl } from '../types';
import { CockpitInstruments } from './CockpitInstruments';
import { getGripTexture, getPanelGrainTexture } from './ProceduralTextures';

export interface AircraftRig {
  root: THREE.Group;
  cockpitGroup: THREE.Group;
  airframeGroup: THREE.Group;
  controls: InteractiveControl[];
  instruments: CockpitInstruments;
  setAircraftVisible: (visible: boolean) => void;
  updateVisuals: (
    dt: number,
    state: FlightState,
    controls: ControlInputs,
    mode: FlightMode,
    inVr?: boolean,
    nightFactor?: number
  ) => void;
  dispose: () => void;
}

function makeLabelPlate(text: string, color = '#f1f5f9', width = 0.1): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#09111d';
  ctx.fillRect(2, 4, 252, 56);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.78)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 4, 252, 56);
  ctx.fillStyle = color;
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.27), mat);
}

interface SwitchVisual {
  pivot: THREE.Group;
  ledMat: THREE.MeshBasicMaterial;
}

export function buildAircraftRig(config: AircraftConfig): AircraftRig {
  const root = new THREE.Group();
  root.name = `aircraft_${config.id}`;

  const cockpitGroup = new THREE.Group();
  root.add(cockpitGroup);

  // Soft interior cockpit dome fill light so switches, labels & levers are always clearly visible
  const cockpitLight = new THREE.PointLight(0xeef6ff, 1.5, 3.6, 1.3);
  cockpitLight.position.set(config.eyeOffset[0], config.eyeOffset[1] + 0.24, config.eyeOffset[2] - 0.14);
  cockpitGroup.add(cockpitLight);

  const instruments = new CockpitInstruments(config);
  const interactiveControls: InteractiveControl[] = [];

  // Shared procedural PBR Materials (cached textures -> tactile machined panels & knurled grips!)
  const panelGrainTex = getPanelGrainTexture();
  const gripTex = getGripTexture();
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x242c37,
    roughness: 0.52,
    metalness: 0.48,
    bumpMap: panelGrainTex,
    bumpScale: 0.004
  });
  const consoleMat = new THREE.MeshStandardMaterial({
    color: 0x1a212c,
    roughness: 0.62,
    metalness: 0.36,
    bumpMap: panelGrainTex,
    bumpScale: 0.005
  });
  const slotMat = new THREE.MeshStandardMaterial({ color: 0x090d14, roughness: 0.85, metalness: 0.2 });
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x141a24,
    roughness: 0.58,
    metalness: 0.34,
    bumpMap: panelGrainTex,
    bumpScale: 0.004
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x11151b,
    roughness: 0.84,
    metalness: 0.12,
    bumpMap: gripTex,
    bumpScale: 0.006
  });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.22, metalness: 0.85 });
  const redKnobMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.18 });
  const blueKnobMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.32, metalness: 0.18 });
  const yellowKnobMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.32, metalness: 0.18 });
  const greenKnobMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.32, metalness: 0.18 });
  const whiteKnobMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.1 });
  const accentMat = new THREE.MeshStandardMaterial({ color: config.accentColor, roughness: 0.4, metalness: 0.3 });
  const bodyColor =
    config.id === 'cessna172' ? 0xf1f5f9 : config.id === 'fighter' ? 0x64748b : 0xfacc15;
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.42, metalness: 0.25 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xa5d8ff,
    transparent: true,
    opacity: 0.11,
    roughness: 0.08,
    metalness: 0.05,
    depthWrite: false
  });

  // Animated airframe references
  let propGroup: THREE.Group | null = null;
  let propBlurMesh: THREE.Mesh | null = null;
  let afterburnerLeft: THREE.Group | null = null;
  let afterburnerRight: THREE.Group | null = null;
  let leftAileron: THREE.Mesh | null = null;
  let rightAileron: THREE.Mesh | null = null;
  let leftFlapMesh: THREE.Mesh | null = null;
  let rightFlapMesh: THREE.Mesh | null = null;
  let glareShieldGroup: THREE.Group | null = null;
  const strobeLights: THREE.Mesh[] = [];
  const contrails: THREE.Mesh[] = [];
  let leftPedal: THREE.Mesh | null = null;
  let rightPedal: THREE.Mesh | null = null;
  let compassCard: THREE.Mesh | null = null;
  let strobeClock = 0;

  // Animated cockpit controls
  let yokeColumn: THREE.Group | null = null;
  let yokeWheel: THREE.Group | null = null;
  let stickPivot: THREE.Group | null = null;
  let throttlePivot: THREE.Group | null = null;
  let throttleIsPlunger = false;
  let mixturePivot: THREE.Group | null = null;
  let mixtureIsPlunger = false;
  let flapsPivot: THREE.Group | null = null;
  let gearVisual: SwitchVisual | null = null;
  let trimWheel: THREE.Mesh | null = null;
  let masterVisual: SwitchVisual | null = null;
  let avionicsVisual: SwitchVisual | null = null;
  let starterVisual: SwitchVisual | null = null;
  let brakeVisual: SwitchVisual | null = null;
  let airbrakeVisual: SwitchVisual | null = null;

  const isCessna = config.id === 'cessna172';
  const isFighter = config.id === 'fighter';
  const isBush = config.id === 'bushplane';

  // Exact point-to-point structural strut builder so NO pillar or wing strut can ever float or disconnect!
  const makeStrutBetween = (
    p1: [number, number, number],
    p2: [number, number, number],
    radius: number,
    mat: THREE.Material,
    square = false
  ): THREE.Mesh => {
    const a = new THREE.Vector3(...p1);
    const b = new THREE.Vector3(...p2);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length() + 0.03; // +1.5cm embed at each end -> zero visible gaps!
    const geo = square
      ? new THREE.BoxGeometry(radius * 2, len, radius * 2)
      : new THREE.CylinderGeometry(radius, radius, len, 10);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  };

  // Helper: Clone material per interactive highlight mesh so hovering ONE control never glows other meshes!
  const registerInteractive = (ctrl: InteractiveControl): void => {
    ctrl.highlightMeshes.forEach((m) => {
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat) => mat.clone());
      } else if (m.material) {
        m.material = m.material.clone();
      }
    });
    interactiveControls.push(ctrl);
  };

  // Helper: Build a flush-mounted switch module with label ABOVE toggle (never occluded in ON or OFF!)
  const createSwitch = (opts: {
    id: InteractiveControl['id'];
    label: string;
    pos: [number, number, number];
    rot?: [number, number, number];
    knobMat: THREE.Material;
    kind: 'toggle' | 'momentary';
    labelColor?: string;
    getStatus: InteractiveControl['getStatus'];
  }): SwitchVisual => {
    const base = new THREE.Group();
    base.position.set(...opts.pos);
    if (opts.rot) base.rotation.set(...opts.rot);

    // Flush bezel plate (8.6cm wide x 9.6cm tall)
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.096, 0.012), panelMat);
    base.add(bezel);

    // Clear high-contrast placard AT TOP of bezel (strictly above toggle travel in both ON & OFF!)
    const lbl = makeLabelPlate(opts.label.toUpperCase(), opts.labelColor ?? '#f1f5f9', 0.082);
    lbl.position.set(0, 0.034, 0.008);
    base.add(lbl);

    // Illuminated LED status dot beside toggle
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x334155 });
    const led = new THREE.Mesh(new THREE.CircleGeometry(0.0085, 14), ledMat);
    led.position.set(0.028, -0.014, 0.008);
    base.add(led);

    // Toggle nut & lever centered in lower half of bezel
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0115, 0.009, 12), chromeMat);
    nut.rotation.x = Math.PI / 2;
    nut.position.set(-0.006, -0.014, 0.007);
    base.add(nut);

    const pivot = new THREE.Group();
    pivot.position.set(-0.006, -0.014, 0.007);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.004, 0.036, 10), chromeMat);
    stem.rotation.x = Math.PI / 2;
    stem.position.set(0, 0, 0.018);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 14), opts.knobMat);
    tip.position.set(0, 0, 0.037);
    pivot.add(stem, tip);
    base.add(pivot);

    // Generous hitbox for effortless VR touch/ray & webview clicking
    const hitBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.098, 0.08),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitBox.position.set(0, 0, 0.028);
    base.add(hitBox);

    cockpitGroup.add(base);
    registerInteractive({
      id: opts.id,
      label: opts.label,
      kind: opts.kind,
      mesh: hitBox,
      highlightMeshes: [tip, stem],
      getStatus: opts.getStatus
    });

    return { pivot, ledMat };
  };

  // Helper: Tactile 3D side-wall Seat Height Up/Down button panel (Desktop click & Quest 2 VR touch/ray!)
  const createSeatAdjusterPanel = (pos: [number, number, number], facingSign: 1 | -1): void => {
    const mount = new THREE.Group();
    mount.position.set(...pos);
    mount.rotation.y = facingSign > 0 ? Math.PI / 2 : -Math.PI / 2;

    const inner = new THREE.Group();
    inner.rotation.x = -0.22; // Tilt gently upward toward pilot eyes
    mount.add(inner);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.145, 0.014), panelMat);
    inner.add(bezel);

    const titleLbl = makeLabelPlate('SEAT', '#7dd3fc', 0.105);
    titleLbl.position.set(0, 0.052, 0.0085);
    inner.add(titleLbl);

    const addSeatBtn = (
      id: 'seat_up' | 'seat_down',
      label: string,
      btnText: string,
      btnY: number,
      btnColor: number,
      textColor: string,
      statusText: string
    ) => {
      const btnMat = new THREE.MeshStandardMaterial({
        color: btnColor,
        roughness: 0.38,
        metalness: 0.22
      });
      const btnMesh = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.038, 0.018), btnMat);
      btnMesh.position.set(0, btnY, 0.014);
      inner.add(btnMesh);

      const cap = makeLabelPlate(btnText, textColor, 0.09);
      cap.position.set(0, btnY, 0.0245);
      inner.add(cap);

      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.048, 0.06),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hit.position.set(0, btnY, 0.025);
      inner.add(hit);

      registerInteractive({
        id,
        label,
        kind: 'toggle',
        mesh: hit,
        highlightMeshes: [btnMesh],
        getStatus: () => statusText
      });
    };

    addSeatBtn(
      'seat_up',
      'Raise Pilot Seat (+3 cm)',
      '▲ UP',
      0.008,
      0x10b981,
      '#d1fae5',
      'Click / tap to raise seat (+3 cm)'
    );
    addSeatBtn(
      'seat_down',
      'Lower Pilot Seat (-3 cm)',
      '▼ DOWN',
      -0.04,
      0x0284c7,
      '#e0f2fe',
      'Click / tap to lower seat (-3 cm)'
    );

    cockpitGroup.add(mount);
  };

  // ==================== SHARED CABIN TUB (WIDE ENOUGH SO ZERO CONTROLS TOUCH WALLS!) ====================
  // Inner cabin wall half-widths: Cessna ±0.68m, Fighter ±0.56m, Bush ±0.56m
  const innerHalfW = isCessna ? 0.68 : 0.56;
  const wallThick = 0.07;

  const floor = new THREE.Mesh(new THREE.BoxGeometry((innerHalfW + wallThick) * 2, 0.05, 1.56), darkMetal);
  floor.position.set(0, -0.445, 0.04); // Top surface cleanly at y = -0.42
  cockpitGroup.add(floor);

  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.08), gripMat);
  seatBack.position.set(config.eyeOffset[0], 0.0, config.eyeOffset[2] + 0.34);
  cockpitGroup.add(seatBack);

  for (const side of [-1, 1]) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(wallThick, 0.44, 1.56), darkMetal);
    sill.position.set(side * (innerHalfW + wallThick / 2), -0.20, 0.04);
    cockpitGroup.add(sill);
  }

  // Solid front firewall bulkhead sealing the footwell completely (no sky/ocean peeking under dash!)
  const firewall = new THREE.Mesh(
    new THREE.BoxGeometry((innerHalfW + wallThick) * 2, 0.62, 0.06),
    panelMat
  );
  firewall.position.set(0, -0.14, -0.68);
  cockpitGroup.add(firewall);

  // Upholstered seat headrest & side bolsters for VR immersion when turning head
  const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.44), gripMat);
  seatCushion.position.set(config.eyeOffset[0], -0.38, config.eyeOffset[2] + 0.10);
  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.09), gripMat);
  headrest.position.set(config.eyeOffset[0], 0.36, config.eyeOffset[2] + 0.34);
  cockpitGroup.add(seatCushion, headrest);

  // Live animated metallic floor Rudder Pedals (move forward/back with Q/E or VR left stick!)
  const pedalXBase = config.eyeOffset[0];
  leftPedal = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.13, 0.02), chromeMat);
  leftPedal.position.set(pedalXBase - 0.14, -0.34, -0.56);
  leftPedal.rotation.x = -0.32;
  rightPedal = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.13, 0.02), chromeMat);
  rightPedal.position.set(pedalXBase + 0.14, -0.34, -0.56);
  rightPedal.rotation.x = -0.32;
  cockpitGroup.add(leftPedal, rightPedal);

  glareShieldGroup = new THREE.Group();
  cockpitGroup.add(glareShieldGroup);

  // Classic 3D Magnetic Standby Wet Compass mounted on top of the glareshield (Cessna & Bush Plane)
  if (!isFighter) {
    const compHousing = new THREE.Group();
    compHousing.position.set(isCessna ? -0.02 : 0, isCessna ? 0.39 : 0.38, -0.57);
    const compBody = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.052, 16), gripMat);
    const compStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.035, 10), darkMetal);
    compStem.position.y = -0.035;
    // Live rotating magnetic compass card band
    const compCanvas = document.createElement('canvas');
    compCanvas.width = 256;
    compCanvas.height = 48;
    const cctx = compCanvas.getContext('2d')!;
    cctx.fillStyle = '#070c14';
    cctx.fillRect(0, 0, 256, 48);
    cctx.fillStyle = '#f8fafc';
    cctx.font = 'bold 22px monospace';
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    const marks = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
    marks.forEach((m, i) => {
      cctx.fillStyle = m === 'N' ? '#ef4444' : '#f8fafc';
      cctx.fillText(m, (i / marks.length) * 256 + 10, 24);
    });
    const compTex = new THREE.CanvasTexture(compCanvas);
    compTex.wrapS = THREE.RepeatWrapping;
    compTex.colorSpace = THREE.SRGBColorSpace;
    compassCard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.037, 0.037, 0.026, 20, 1, true),
      new THREE.MeshBasicMaterial({ map: compTex })
    );
    const lubberLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.003, 0.032, 0.004),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    lubberLine.position.set(0, 0, 0.038);
    compHousing.add(compBody, compStem, compassCard, lubberLine);
    glareShieldGroup.add(compHousing);
  }

  // =========================================================================
  // 1) CESSNA 172 SKYHAWK — Authentic Left-Seat GA Cockpit & Center Pedestal
  //    Inner walls: x = ±0.68 | Yoke zone: x = -0.40..-0.12 (ZERO switches!)
  // =========================================================================
  if (isCessna) {
    // Upper Instrument Panel (Six-Pack + GPS/Avionics Stack)
    const panelGroup = new THREE.Group();
    panelGroup.position.set(0, 0.16, -0.62);
    panelGroup.rotation.x = -0.10;
    glareShieldGroup.add(panelGroup);

    const dashBody = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.38, 0.14), panelMat);
    dashBody.position.set(0, 0, -0.07);
    panelGroup.add(dashBody);

    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.04, 0.26), gripMat);
    glareTop.position.set(0, 0.20, -0.01);
    panelGroup.add(glareTop);

    const panelScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 0.35),
      new THREE.MeshBasicMaterial({ map: instruments.panelTexture })
    );
    panelScreen.position.set(-0.02, 0, 0.004);
    panelGroup.add(panelScreen);

    // Flush Lower Sub-Panel Bulkhead (front face strictly at z = -0.54)
    const subPanel = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.28, 0.06), consoleMat);
    subPanel.position.set(0, -0.17, -0.57);
    cockpitGroup.add(subPanel);

    // Left Electrical & Ignition Switch Bank (x = -0.57 & -0.46: clear of left wall -0.68 AND clear of Yoke -0.37!)
    masterVisual = createSwitch({
      id: 'master_switch',
      label: 'MASTER',
      pos: [-0.57, -0.11, -0.534],
      rot: [0, 0.12, 0],
      knobMat: redKnobMat,
      kind: 'toggle',
      labelColor: '#fca5a5',
      getStatus: (c) => `Master Battery: ${c.masterSwitch ? 'ON' : 'OFF'}`
    });
    avionicsVisual = createSwitch({
      id: 'avionics_switch',
      label: 'AVIONICS',
      pos: [-0.46, -0.11, -0.534],
      rot: [0, 0.08, 0],
      knobMat: whiteKnobMat,
      kind: 'toggle',
      labelColor: '#bae6fd',
      getStatus: (c) => `Avionics Bus: ${c.avionicsSwitch ? 'ON' : 'OFF'}`
    });
    starterVisual = createSwitch({
      id: 'starter_switch',
      label: 'IGN/START',
      pos: [-0.57, -0.22, -0.534],
      rot: [0, 0.12, 0],
      knobMat: greenKnobMat,
      kind: 'momentary',
      labelColor: '#6ee7b7',
      getStatus: (c, s) =>
        `Ignition: ${s.engineRunning ? 'RUNNING' : s.engineCranking || c.starterHeld ? 'CRANKING...' : 'CLICK / HOLD TO START'}`
    });
    brakeVisual = createSwitch({
      id: 'parking_brake',
      label: 'PARK BRK',
      pos: [-0.46, -0.22, -0.534],
      rot: [0, 0.08, 0],
      knobMat: yellowKnobMat,
      kind: 'toggle',
      labelColor: '#fde047',
      getStatus: (c) => `Parking Brake: ${c.parkingBrake ? 'ENGAGED' : 'RELEASED'}`
    });

    // Left-Seat Control Yoke (x = -0.26, strictly below gauges, ZERO switches behind it!)
    const yokeBase = new THREE.Group();
    yokeBase.position.set(-0.26, -0.15, -0.54);
    cockpitGroup.add(yokeBase);

    const yokeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.025, 16), darkMetal);
    yokeCollar.rotation.x = Math.PI / 2;
    yokeBase.add(yokeCollar);

    yokeColumn = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 12), chromeMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.06;
    yokeColumn.add(shaft);

    yokeWheel = new THREE.Group();
    yokeWheel.position.z = 0.18; // Wheel sits cleanly at z = -0.36
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.038, 0.028), gripMat);
    const leftGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 12), gripMat);
    leftGrip.position.set(-0.105, 0.04, 0);
    const rightGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 12), gripMat);
    rightGrip.position.set(0.105, 0.04, 0);
    const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.032, 16), accentMat);
    emblem.rotation.x = Math.PI / 2;
    yokeWheel.add(hub, leftGrip, rightGrip, emblem);
    yokeColumn.add(yokeWheel);
    yokeBase.add(yokeColumn);

    const hitYoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.21, 0.16),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitYoke.position.set(0, 0.03, 0.18);
    yokeColumn.add(hitYoke);

    registerInteractive({
      id: 'flight_stick',
      label: 'Control Yoke (Pitch & Roll)',
      kind: 'axes2d',
      mesh: hitYoke,
      highlightMeshes: [leftGrip, rightGrip, hub],
      getStatus: (c) => `Yoke · Pitch ${(c.pitch * 100).toFixed(0)}% · Roll ${(c.roll * 100).toFixed(0)}%`
    });

    // Center Engine & Flaps Quadrant (completely RIGHT of yoke: x = +0.02, +0.16, +0.32)
    throttleIsPlunger = true;
    const thrMount = new THREE.Group();
    thrMount.position.set(0.02, -0.12, -0.534);
    thrMount.rotation.y = -0.10;
    cockpitGroup.add(thrMount);

    const thrCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.02, 14), chromeMat);
    thrCollar.rotation.x = Math.PI / 2;
    thrMount.add(thrCollar);

    throttlePivot = new THREE.Group();
    const thrRod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.14, 10), chromeMat);
    thrRod.rotation.x = Math.PI / 2;
    thrRod.position.z = 0.04;
    const thrKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.023, 0.03, 18), gripMat);
    thrKnob.rotation.x = Math.PI / 2;
    thrKnob.position.z = 0.11;
    const thrRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 8, 18), accentMat);
    thrRing.position.z = 0.125;
    throttlePivot.add(thrRod, thrKnob, thrRing);
    thrMount.add(throttlePivot);

    const thrLbl = makeLabelPlate('THROTTLE', '#7dd3fc', 0.095);
    thrLbl.position.set(0, 0.045, 0.008);
    thrMount.add(thrLbl);

    const hitThr = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 0.22), new THREE.MeshBasicMaterial({ visible: false }));
    hitThr.position.z = 0.08;
    thrMount.add(hitThr);
    registerInteractive({
      id: 'throttle',
      label: 'Vernier Throttle (Push In = Full)',
      kind: 'slider',
      mesh: hitThr,
      highlightMeshes: [thrKnob, thrRing],
      getStatus: (c) => `Throttle: ${Math.round(c.throttle * 100)}%`
    });

    mixtureIsPlunger = true;
    const mixMount = new THREE.Group();
    mixMount.position.set(0.16, -0.12, -0.534);
    mixMount.rotation.y = -0.14;
    cockpitGroup.add(mixMount);

    const mixCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.02, 14), chromeMat);
    mixCollar.rotation.x = Math.PI / 2;
    mixMount.add(mixCollar);

    mixturePivot = new THREE.Group();
    const mixRod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.13, 10), chromeMat);
    mixRod.rotation.x = Math.PI / 2;
    mixRod.position.z = 0.035;
    const mixKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.021, 0.03, 16), redKnobMat);
    mixKnob.rotation.x = Math.PI / 2;
    mixKnob.position.z = 0.10;
    mixturePivot.add(mixRod, mixKnob);
    mixMount.add(mixturePivot);

    const mixLbl = makeLabelPlate('MIXTURE', '#fca5a5', 0.092);
    mixLbl.position.set(0, 0.045, 0.008);
    mixMount.add(mixLbl);

    const hitMix = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 0.2), new THREE.MeshBasicMaterial({ visible: false }));
    hitMix.position.z = 0.07;
    mixMount.add(hitMix);
    registerInteractive({
      id: 'mixture',
      label: 'Fuel Mixture (Push In = Rich)',
      kind: 'slider',
      mesh: hitMix,
      highlightMeshes: [mixKnob],
      getStatus: (c) => `Mixture: ${Math.round(c.mixture * 100)}% ${c.mixture < 0.15 ? '(CUTOFF)' : '(RICH)'}`
    });

    // White Wing-Shaped Flaps Selector on recessed vertical gate
    const flapMount = new THREE.Group();
    flapMount.position.set(0.32, -0.12, -0.534);
    flapMount.rotation.y = -0.20;
    cockpitGroup.add(flapMount);

    const flapGate = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.105, 0.018), darkMetal);
    const flapSlot = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.08, 0.022), slotMat);
    flapMount.add(flapGate, flapSlot);
    flapsPivot = new THREE.Group();
    const fArm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.075, 10), chromeMat);
    fArm.rotation.x = Math.PI / 2;
    fArm.position.z = 0.038;
    const fWing = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.015, 0.038), whiteKnobMat);
    fWing.position.z = 0.08;
    flapsPivot.add(fArm, fWing);
    flapMount.add(flapsPivot);

    const fLbl = makeLabelPlate('FLAPS 0-30°', '#93c5fd', 0.105);
    fLbl.position.set(0, 0.068, 0.01);
    flapMount.add(fLbl);

    const hitFlap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
    hitFlap.position.z = 0.055;
    flapMount.add(hitFlap);
    registerInteractive({
      id: 'flaps',
      label: 'Flaps Lever (0° / 10° / 20° / 30°)',
      kind: 'detent',
      detents: 4,
      mesh: hitFlap,
      highlightMeshes: [fWing],
      getStatus: (c) => `Flaps: Notch ${c.flaps}/3 (${c.flaps * 10}°)`
    });

    // Center Floor Pedestal (top at y = -0.26) with cleanly exposed Pitch Trim Wheel rising above deck!
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.24), consoleMat);
    pedestal.position.set(0.09, -0.34, -0.44);
    cockpitGroup.add(pedestal);

    const trimWell = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.02, 0.125), slotMat);
    trimWell.position.set(0.03, -0.258, -0.42);
    cockpitGroup.add(trimWell);

    const trimMount = new THREE.Group();
    trimMount.position.set(0.03, -0.248, -0.42); // Rises cleanly 4.5cm above pedestal deck!
    cockpitGroup.add(trimMount);

    trimWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.03, 24), gripMat);
    trimWheel.rotation.z = Math.PI / 2;
    const trimMark = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, 0.02), whiteKnobMat);
    trimMark.position.set(0, 0.053, 0);
    trimWheel.add(trimMark);
    trimMount.add(trimWheel);

    const trimLbl = makeLabelPlate('ELEV TRIM', '#fde047', 0.10);
    trimLbl.position.set(0.145, -0.256, -0.42);
    trimLbl.rotation.x = -Math.PI / 2 + 0.15;
    cockpitGroup.add(trimLbl);

    const hitTrim = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
    trimMount.add(hitTrim);
    registerInteractive({
      id: 'trim',
      label: 'Pitch Trim Wheel',
      kind: 'slider',
      mesh: hitTrim,
      highlightMeshes: [trimWheel, trimMark],
      getStatus: (c) => `Pitch Trim: ${(c.trim * 100).toFixed(0)}%`
    });

    // Left-side wall Seat Height adjuster buttons (clear of switches & yoke)
    createSeatAdjusterPanel([-0.668, -0.06, -0.26], 1);

    // Point-to-point anchored Windshield Pillars connecting Cabin Sills -> Glareshield -> Roof (ZERO floating struts!)
    for (const sx of [-0.65, 0.65]) {
      // Lower A-pillar upright from cabin sill top into glareshield corner
      cockpitGroup.add(makeStrutBetween([sx, 0.0, -0.59], [sx, 0.36, -0.59], 0.021, darkMetal, true));
      // Angled windshield A-pillar from glareshield corner straight into roof front
      cockpitGroup.add(makeStrutBetween([sx, 0.34, -0.59], [sx, 0.72, -0.37], 0.02, darkMetal, true));
    }
    // Center windshield divider post anchored solidly into glareshield top & roof front
    cockpitGroup.add(makeStrutBetween([0, 0.34, -0.59], [0, 0.72, -0.37], 0.011, darkMetal, true));
    // Upper windshield roof header bar
    cockpitGroup.add(makeStrutBetween([-0.66, 0.71, -0.38], [0.66, 0.71, -0.38], 0.018, darkMetal, true));
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.04, 1.04), bodyMat);
    roof.position.set(0, 0.72, 0.13);
    cockpitGroup.add(roof);
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.45), glassMat);
    windshield.position.set(0, 0.53, -0.48);
    windshield.rotation.x = -0.54;
    cockpitGroup.add(windshield);
  }

  // =========================================================================
  // 2) F/A-18 HORNET JET — Authentic Fighter Tub & Side Consoles
  //    Inner walls: x = ±0.56 | Consoles strictly inside ±0.29..±0.53 (ZERO wall clip!)
  // =========================================================================
  if (isFighter) {
    // Main Front Bulkhead (DDIs + UFC + Holographic HUD)
    const frontPanel = new THREE.Group();
    frontPanel.position.set(0, 0.12, -0.62);
    frontPanel.rotation.x = -0.09;
    glareShieldGroup.add(frontPanel);

    const dashBody = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.42, 0.16), panelMat);
    dashBody.position.set(0, -0.02, -0.08);
    frontPanel.add(dashBody);

    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.04, 0.24), gripMat);
    glareTop.position.set(0, 0.19, -0.01);
    frontPanel.add(glareTop);

    // Side cheek cowling panels sealing left & right sides cleanly into the fighter fuselage sills (ZERO daylight gap!)
    for (const side of [-1, 1]) {
      const cheekWall = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.26), darkMetal);
      cheekWall.position.set(side * 0.55, 0.02, -0.55);
      cockpitGroup.add(cheekWall);
    }

    const mfdGeo = new THREE.PlaneGeometry(0.22, 0.22);
    const mfdL = new THREE.Mesh(mfdGeo, new THREE.MeshBasicMaterial({ map: instruments.mfdLeftTexture! }));
    mfdL.position.set(-0.24, 0.01, 0.005);
    frontPanel.add(mfdL);

    const mfdR = new THREE.Mesh(mfdGeo, new THREE.MeshBasicMaterial({ map: instruments.mfdRightTexture! }));
    mfdR.position.set(0.24, 0.01, 0.005);
    frontPanel.add(mfdR);

    const ufc = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.10), new THREE.MeshBasicMaterial({ map: instruments.panelTexture }));
    ufc.position.set(0, 0.07, 0.005);
    frontPanel.add(ufc);

    // Collimated Holographic HUD Combiner Glass (sits strictly ABOVE glare shield — zero MFD overlap!)
    const hudFrame = new THREE.Group();
    hudFrame.position.set(0, 0.45, -0.59);
    const hudGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.26),
      new THREE.MeshBasicMaterial({
        map: instruments.hudTexture!,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    hudFrame.add(hudGlass);
    for (const sx of [-0.145, 0.145]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.26, 0.014), darkMetal);
      strut.position.set(sx, 0, -0.01);
      hudFrame.add(strut);
    }
    glareShieldGroup.add(hudFrame);

    // Solid Flat-Topped Left & Right Side Console Benches (strictly INSIDE ±0.56 walls; top at y = -0.18!)
    const leftConsole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.56), consoleMat);
    leftConsole.position.set(-0.41, -0.30, -0.16);
    cockpitGroup.add(leftConsole);

    const rightConsole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.56), consoleMat);
    rightConsole.position.set(0.41, -0.30, -0.16);
    cockpitGroup.add(rightConsole);

    // Center HOTAS Flight Stick (height 0.33m -> top at y = -0.09, cleanly BELOW all screens; ZERO buttons behind!)
    stickPivot = new THREE.Group();
    stickPivot.position.set(0, -0.42, -0.24);
    cockpitGroup.add(stickPivot);

    const boot = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.065, 12), gripMat);
    boot.position.y = 0.032;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.18, 12), darkMetal);
    rod.position.y = 0.12;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.13, 12), gripMat);
    handle.position.set(0, 0.25, 0.01);
    const hatBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.016, 10), redKnobMat);
    hatBtn.position.set(0, 0.32, 0.012);
    stickPivot.add(boot, rod, handle, hatBtn);

    const hitStick = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.26, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
    hitStick.position.set(0, 0.23, 0);
    stickPivot.add(hitStick);
    registerInteractive({
      id: 'flight_stick',
      label: 'HOTAS Flight Stick',
      kind: 'axes2d',
      mesh: hitStick,
      highlightMeshes: [handle, hatBtn],
      getStatus: (c) => `Stick · Pitch ${(c.pitch * 100).toFixed(0)}% · Roll ${(c.roll * 100).toFixed(0)}%`
    });

    // Left Console Top (y = -0.18): Twin F404 Throttle / Afterburner Quadrant on raised slotted track
    const thrMount = new THREE.Group();
    thrMount.position.set(-0.40, -0.18, -0.26);
    cockpitGroup.add(thrMount);

    const thrTrack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.024, 0.20), darkMetal);
    thrTrack.position.y = 0.012;
    const thrSlot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.028, 0.16), slotMat);
    thrSlot.position.y = 0.012;
    thrMount.add(thrTrack, thrSlot);

    throttlePivot = new THREE.Group();
    throttlePivot.position.y = 0.015;
    const thrArmL = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 10), chromeMat);
    thrArmL.position.set(-0.02, 0.055, 0);
    const thrArmR = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 10), chromeMat);
    thrArmR.position.set(0.02, 0.055, 0);
    const thrGrip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.032, 0.052), gripMat);
    thrGrip.position.y = 0.115;
    const abStripe = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.01, 0.018), accentMat);
    abStripe.position.set(0, 0.132, -0.012);
    throttlePivot.add(thrArmL, thrArmR, thrGrip, abStripe);
    thrMount.add(throttlePivot);

    const thrLbl = makeLabelPlate('THROTTLE / A/B', '#7dd3fc', 0.125);
    thrLbl.position.set(0, 0.026, 0.12);
    thrLbl.rotation.x = -Math.PI / 2 + 0.18;
    thrMount.add(thrLbl);

    const hitThr = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.22), new THREE.MeshBasicMaterial({ visible: false }));
    hitThr.position.set(0, 0.09, 0);
    thrMount.add(hitThr);
    registerInteractive({
      id: 'throttle',
      label: 'Twin Throttle / Afterburner',
      kind: 'slider',
      mesh: hitThr,
      highlightMeshes: [thrGrip, abStripe],
      getStatus: (c, s) => `Throttle: ${Math.round(c.throttle * 100)}%${s.afterburnerActive ? ' (AFTERBURNER!)' : ''}`
    });

    // Left Console Aft Top (z = -0.02, well clear behind throttle!): Pitch Trim Wheel
    const trimWell = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.018, 0.11), slotMat);
    trimWell.position.set(-0.39, -0.175, -0.02);
    cockpitGroup.add(trimWell);

    const trimMount = new THREE.Group();
    trimMount.position.set(-0.39, -0.165, -0.02);
    cockpitGroup.add(trimMount);

    trimWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.026, 22), gripMat);
    trimWheel.rotation.z = Math.PI / 2;
    const trimMark = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.013, 0.018), yellowKnobMat);
    trimMark.position.set(0, 0.045, 0);
    trimWheel.add(trimMark);
    trimMount.add(trimWheel);

    const trimLbl = makeLabelPlate('TRIM', '#fde047', 0.08);
    trimLbl.position.set(0.065, -0.008, 0);
    trimLbl.rotation.set(-Math.PI / 2 + 0.15, 0, 0);
    trimMount.add(trimLbl);

    const hitTrim = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.13), new THREE.MeshBasicMaterial({ visible: false }));
    trimMount.add(hitTrim);
    registerInteractive({
      id: 'trim',
      label: 'Pitch Trim Wheel',
      kind: 'slider',
      mesh: hitTrim,
      highlightMeshes: [trimWheel, trimMark],
      getStatus: (c) => `Pitch Trim: ${(c.trim * 100).toFixed(0)}%`
    });

    // Left Front Cheek Panel (angled inward toward pilot, well above left console & inside wall!)
    const gearMount = new THREE.Group();
    gearMount.position.set(-0.45, 0.06, -0.50);
    gearMount.rotation.set(-0.08, 0.46, 0);
    cockpitGroup.add(gearMount);

    const gBezel = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.125, 0.018), panelMat);
    gearMount.add(gBezel);
    const gLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const gLed = new THREE.Mesh(new THREE.CircleGeometry(0.011, 14), gLedMat);
    gLed.position.set(0, 0.046, 0.012);
    gearMount.add(gLed);

    const gPivot = new THREE.Group();
    const gArm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.075, 10), chromeMat);
    gArm.rotation.x = Math.PI / 2;
    gArm.position.z = 0.038;
    const gWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.02, 16), yellowKnobMat);
    gWheel.rotation.z = Math.PI / 2;
    gWheel.position.z = 0.078;
    gPivot.add(gArm, gWheel);
    gearMount.add(gPivot);

    const gLbl = makeLabelPlate('LDG GEAR', '#fde047', 0.10);
    gLbl.position.set(0, 0.044, 0.012);
    gearMount.add(gLbl);
    gLed.position.set(0.036, -0.032, 0.012);

    const hitGear = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
    hitGear.position.z = 0.05;
    gearMount.add(hitGear);
    registerInteractive({
      id: 'gear',
      label: 'Landing Gear Lever',
      kind: 'toggle',
      mesh: hitGear,
      highlightMeshes: [gWheel],
      getStatus: (c) => `Landing Gear: ${c.gearDown ? 'DOWN & LOCKED' : 'UP'}`
    });
    gearVisual = { pivot: gPivot, ledMat: gLedMat };

    // Right Front Cheek Panel (Flaps on top, Speedbrake 14cm below — well above right console!)
    const flapMount = new THREE.Group();
    flapMount.position.set(0.45, 0.10, -0.50);
    flapMount.rotation.set(-0.08, -0.46, 0);
    cockpitGroup.add(flapMount);

    const fBezel = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.018), panelMat);
    flapMount.add(fBezel);
    flapsPivot = new THREE.Group();
    const fArm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.072, 10), chromeMat);
    fArm.rotation.x = Math.PI / 2;
    fArm.position.z = 0.036;
    const fHandle = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.015, 0.034), blueKnobMat);
    fHandle.position.z = 0.076;
    flapsPivot.add(fArm, fHandle);
    flapMount.add(flapsPivot);

    const fLbl = makeLabelPlate('FLAPS', '#93c5fd', 0.092);
    fLbl.position.set(0, 0.036, 0.012);
    flapMount.add(fLbl);

    const hitFlap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.14), new THREE.MeshBasicMaterial({ visible: false }));
    hitFlap.position.z = 0.05;
    flapMount.add(hitFlap);
    registerInteractive({
      id: 'flaps',
      label: 'Flaps Selector (AUTO / HALF / FULL)',
      kind: 'detent',
      detents: 4,
      mesh: hitFlap,
      highlightMeshes: [fHandle],
      getStatus: (c) => `Flaps: Notch ${c.flaps}/3 (${c.flaps * 10}°)`
    });

    airbrakeVisual = createSwitch({
      id: 'airbrake',
      label: 'SPD BRK',
      pos: [0.45, -0.03, -0.49],
      rot: [-0.10, -0.46, 0],
      knobMat: yellowKnobMat,
      kind: 'toggle',
      labelColor: '#fde047',
      getStatus: (c) => `Speedbrake: ${c.airbrake ? 'EXTENDED' : 'RETRACTED'}`
    });

    // Right Side Console Top (y = -0.172, angled cleanly up toward pilot — 12cm spacing, ZERO wall clip!)
    masterVisual = createSwitch({
      id: 'master_switch',
      label: 'BATT MSTR',
      pos: [0.39, -0.172, -0.35],
      rot: [-1.25, -0.22, 0],
      knobMat: redKnobMat,
      kind: 'toggle',
      labelColor: '#fca5a5',
      getStatus: (c) => `Battery Master: ${c.masterSwitch ? 'ON' : 'OFF'}`
    });
    avionicsVisual = createSwitch({
      id: 'avionics_switch',
      label: 'AVIONICS',
      pos: [0.39, -0.172, -0.23],
      rot: [-1.25, -0.22, 0],
      knobMat: blueKnobMat,
      kind: 'toggle',
      labelColor: '#bae6fd',
      getStatus: (c) => `HUD & MFDs: ${c.avionicsSwitch ? 'ON' : 'OFF'}`
    });
    starterVisual = createSwitch({
      id: 'starter_switch',
      label: 'ENG START',
      pos: [0.39, -0.172, -0.11],
      rot: [-1.25, -0.22, 0],
      knobMat: greenKnobMat,
      kind: 'momentary',
      labelColor: '#6ee7b7',
      getStatus: (c, s) =>
        `APU/Start: ${s.engineRunning ? 'ENGINES RUNNING' : s.engineCranking || c.starterHeld ? 'SPOOLING...' : 'CLICK / HOLD TO START'}`
    });
    brakeVisual = createSwitch({
      id: 'parking_brake',
      label: 'PARK BRK',
      pos: [0.39, -0.172, 0.01],
      rot: [-1.25, -0.22, 0],
      knobMat: yellowKnobMat,
      kind: 'toggle',
      labelColor: '#fde047',
      getStatus: (c) => `Parking Brake: ${c.parkingBrake ? 'ENGAGED' : 'RELEASED'}`
    });

    // Left inner wall Seat Height adjuster buttons just above left console
    createSeatAdjusterPanel([-0.548, -0.05, -0.14], 1);

    // Anchored Fighter Bubble Canopy bow connecting solidly into the side sills!
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.02, 8, 28, Math.PI), darkMetal);
    arch.position.set(0, 0.01, -0.48);
    cockpitGroup.add(arch);
    const canopyGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.68, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
      glassMat
    );
    canopyGlass.scale.set(0.92, 1.0, 1.85);
    canopyGlass.position.set(0, 0.14, -0.1);
    cockpitGroup.add(canopyGlass);
  }

  // =========================================================================
  // 3) CARBON CUB STOL — Authentic Tandem Backcountry Stick & Left Side Shelf
  //    Inner walls: x = ±0.56 | Center stick zone x = -0.18..+0.18 (ZERO switches!)
  // =========================================================================
  if (isBush) {
    // Upper Instrument Panel
    const panelGroup = new THREE.Group();
    panelGroup.position.set(0, 0.17, -0.60);
    panelGroup.rotation.x = -0.12;
    glareShieldGroup.add(panelGroup);

    const dashBody = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.33, 0.14), panelMat);
    dashBody.position.set(0, 0, -0.07);
    panelGroup.add(dashBody);

    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.038, 0.22), gripMat);
    glareTop.position.set(0, 0.175, -0.01);
    panelGroup.add(glareTop);

    const panelScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.90, 0.30),
      new THREE.MeshBasicMaterial({ map: instruments.panelTexture })
    );
    panelScreen.position.set(0, 0, 0.004);
    panelGroup.add(panelScreen);

    // Flush Lower Front Switch Bulkhead (strictly clear in center x = -0.18..+0.18 for stick!)
    const lowerBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.18, 0.06), consoleMat);
    lowerBulkhead.position.set(0, -0.11, -0.56);
    cockpitGroup.add(lowerBulkhead);

    // Left Front Switch Wing (x = -0.42 & -0.28 — clear of left wall & clear of center stick!)
    masterVisual = createSwitch({
      id: 'master_switch',
      label: 'MASTER',
      pos: [-0.42, -0.11, -0.524],
      rot: [0, 0.12, 0],
      knobMat: redKnobMat,
      kind: 'toggle',
      labelColor: '#fca5a5',
      getStatus: (c) => `Master Battery: ${c.masterSwitch ? 'ON' : 'OFF'}`
    });
    avionicsVisual = createSwitch({
      id: 'avionics_switch',
      label: 'AVIONICS',
      pos: [-0.28, -0.11, -0.524],
      rot: [0, 0.08, 0],
      knobMat: blueKnobMat,
      kind: 'toggle',
      labelColor: '#bae6fd',
      getStatus: (c) => `Avionics Bus: ${c.avionicsSwitch ? 'ON' : 'OFF'}`
    });

    // Right Front Switch & Mixture Wing (x = +0.23, +0.35, +0.47 — completely clear of stick & wall!)
    starterVisual = createSwitch({
      id: 'starter_switch',
      label: 'IGN/START',
      pos: [0.23, -0.11, -0.524],
      rot: [0, -0.08, 0],
      knobMat: greenKnobMat,
      kind: 'momentary',
      labelColor: '#6ee7b7',
      getStatus: (c, s) =>
        `Starter: ${s.engineRunning ? 'RUNNING' : s.engineCranking || c.starterHeld ? 'CRANKING...' : 'CLICK / HOLD TO START'}`
    });

    mixtureIsPlunger = true;
    const mixMount = new THREE.Group();
    mixMount.position.set(0.35, -0.11, -0.524);
    mixMount.rotation.y = -0.10;
    cockpitGroup.add(mixMount);

    const mixCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.02, 12), chromeMat);
    mixCollar.rotation.x = Math.PI / 2;
    mixMount.add(mixCollar);
    mixturePivot = new THREE.Group();
    const mixRod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 10), chromeMat);
    mixRod.rotation.x = Math.PI / 2;
    mixRod.position.z = 0.03;
    const mixKnob = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 14), redKnobMat);
    mixKnob.position.z = 0.09;
    mixturePivot.add(mixRod, mixKnob);
    mixMount.add(mixturePivot);

    const mixLbl = makeLabelPlate('MIXTURE', '#fca5a5', 0.088);
    mixLbl.position.set(0, 0.042, 0.008);
    mixMount.add(mixLbl);

    const hitMix = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.11, 0.19), new THREE.MeshBasicMaterial({ visible: false }));
    hitMix.position.z = 0.06;
    mixMount.add(hitMix);
    registerInteractive({
      id: 'mixture',
      label: 'Fuel Mixture (Push In = Rich)',
      kind: 'slider',
      mesh: hitMix,
      highlightMeshes: [mixKnob],
      getStatus: (c) => `Mixture: ${Math.round(c.mixture * 100)}% ${c.mixture < 0.15 ? '(CUTOFF)' : '(RICH)'}`
    });

    brakeVisual = createSwitch({
      id: 'parking_brake',
      label: 'PARK BRK',
      pos: [0.47, -0.11, -0.524],
      rot: [0, -0.14, 0],
      knobMat: yellowKnobMat,
      kind: 'toggle',
      labelColor: '#fde047',
      getStatus: (c) => `Parking Brake: ${c.parkingBrake ? 'ENGAGED' : 'RELEASED'}`
    });

    // Center Backcountry Floor Stick (height 0.33m -> top at y = -0.09, zero switches behind it!)
    stickPivot = new THREE.Group();
    stickPivot.position.set(0, -0.42, -0.22);
    cockpitGroup.add(stickPivot);

    const boot = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.065, 12), gripMat);
    boot.position.y = 0.032;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.18, 12), darkMetal);
    rod.position.y = 0.12;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.13, 12), gripMat);
    handle.position.set(0, 0.25, 0.01);
    const pttBtn = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 10), redKnobMat);
    pttBtn.position.set(0, 0.32, 0.012);
    stickPivot.add(boot, rod, handle, pttBtn);

    const hitStick = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.26, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
    hitStick.position.set(0, 0.23, 0);
    stickPivot.add(hitStick);
    registerInteractive({
      id: 'flight_stick',
      label: 'Bush Plane Floor Stick',
      kind: 'axes2d',
      mesh: hitStick,
      highlightMeshes: [handle, pttBtn],
      getStatus: (c) => `Stick · Pitch ${(c.pitch * 100).toFixed(0)}% · Roll ${(c.roll * 100).toFixed(0)}%`
    });

    // Left Side Console Shelf (strictly INSIDE left wall -0.56: x = -0.53..-0.33, top at y = -0.18!)
    const leftShelf = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.24, 0.54), consoleMat);
    leftShelf.position.set(-0.43, -0.30, -0.15);
    cockpitGroup.add(leftShelf);

    // Side Throttle Lever on slotted track ON TOP of left shelf (z = -0.28)
    const thrMount = new THREE.Group();
    thrMount.position.set(-0.42, -0.18, -0.28);
    cockpitGroup.add(thrMount);

    const thrTrack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.15), darkMetal);
    thrTrack.position.y = 0.01;
    const thrSlot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.12), slotMat);
    thrSlot.position.y = 0.01;
    thrMount.add(thrTrack, thrSlot);

    throttlePivot = new THREE.Group();
    throttlePivot.position.y = 0.012;
    const thrArm = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.11, 10), chromeMat);
    thrArm.position.y = 0.055;
    const thrKnob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 14), gripMat);
    thrKnob.position.y = 0.115;
    const thrStripe = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.004, 8, 16), accentMat);
    thrStripe.rotation.x = Math.PI / 2;
    thrStripe.position.y = 0.115;
    throttlePivot.add(thrArm, thrKnob, thrStripe);
    thrMount.add(throttlePivot);

    const thrLbl = makeLabelPlate('THROTTLE', '#7dd3fc', 0.10);
    thrLbl.position.set(0.045, 0.015, 0);
    thrLbl.rotation.set(-Math.PI / 2 + 0.2, 0, Math.PI / 2);
    thrMount.add(thrLbl);

    const hitThr = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.18), new THREE.MeshBasicMaterial({ visible: false }));
    hitThr.position.y = 0.08;
    thrMount.add(hitThr);
    registerInteractive({
      id: 'throttle',
      label: 'Side Throttle Lever',
      kind: 'slider',
      mesh: hitThr,
      highlightMeshes: [thrKnob, thrStripe],
      getStatus: (c) => `Throttle: ${Math.round(c.throttle * 100)}%`
    });

    // Manual STOL Flaps Lever on its own slotted track ON TOP of left shelf (z = -0.05 — 14cm clear of Throttle!)
    const flapMount = new THREE.Group();
    flapMount.position.set(-0.42, -0.18, -0.05);
    cockpitGroup.add(flapMount);

    const fTrack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.15), darkMetal);
    fTrack.position.y = 0.01;
    const fSlot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.12), slotMat);
    fSlot.position.y = 0.01;
    flapMount.add(fTrack, fSlot);

    flapsPivot = new THREE.Group();
    flapsPivot.position.y = 0.012;
    const fArm = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.11, 10), chromeMat);
    fArm.position.y = 0.055;
    const fGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.052, 12), blueKnobMat);
    fGrip.rotation.z = Math.PI / 2;
    fGrip.position.set(0.012, 0.112, 0);
    flapsPivot.add(fArm, fGrip);
    flapMount.add(flapsPivot);

    const fLbl = makeLabelPlate('STOL FLAPS', '#93c5fd', 0.105);
    fLbl.position.set(0.045, 0.015, 0);
    fLbl.rotation.set(-Math.PI / 2 + 0.2, 0, Math.PI / 2);
    flapMount.add(fLbl);

    const hitFlap = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.18), new THREE.MeshBasicMaterial({ visible: false }));
    hitFlap.position.y = 0.08;
    flapMount.add(hitFlap);
    registerInteractive({
      id: 'flaps',
      label: 'STOL Manual Flaps Lever',
      kind: 'detent',
      detents: 4,
      mesh: hitFlap,
      highlightMeshes: [fGrip],
      getStatus: (c) => `STOL Flaps: Notch ${c.flaps}/3 (${c.flaps * 10}°)`
    });

    // Open right inner wall Seat Height adjuster buttons
    createSeatAdjusterPanel([0.548, -0.06, -0.22], -1);

    // Pitch Trim Wheel mounted cleanly on the INNER side face of the left shelf (x = -0.312, ZERO clipping!)
    const trimMount = new THREE.Group();
    trimMount.position.set(-0.312, -0.19, -0.17);
    cockpitGroup.add(trimMount);

    trimWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.026, 22), gripMat);
    trimWheel.rotation.z = Math.PI / 2;
    const trimMark = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.013, 0.018), yellowKnobMat);
    trimMark.position.set(0, 0.045, 0);
    trimWheel.add(trimMark);
    trimMount.add(trimWheel);

    const trimLbl = makeLabelPlate('TRIM', '#fde047', 0.088);
    trimLbl.position.set(-0.075, 0.014, 0);
    trimLbl.rotation.set(-Math.PI / 2 + 0.15, 0, Math.PI / 2);
    trimMount.add(trimLbl);

    const hitTrim = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.12), new THREE.MeshBasicMaterial({ visible: false }));
    trimMount.add(hitTrim);
    registerInteractive({
      id: 'trim',
      label: 'Pitch Trim Wheel',
      kind: 'slider',
      mesh: hitTrim,
      highlightMeshes: [trimWheel, trimMark],
      getStatus: (c) => `Pitch Trim: ${(c.trim * 100).toFixed(0)}%`
    });

    // Point-to-point anchored Tubular-Steel Windshield Frame seated solidly into sills, glareshield & roof!
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.5 });
    for (const sx of [-0.48, 0.48]) {
      const sillX = sx < 0 ? -0.54 : 0.54;
      // Lower corner upright from cabin sill into glareshield corner
      cockpitGroup.add(makeStrutBetween([sillX, 0.0, -0.57], [sx, 0.34, -0.58], 0.017, tubeMat));
      // Angled front cage tube from glareshield corner directly into roof front header
      cockpitGroup.add(makeStrutBetween([sx, 0.32, -0.58], [sx, 0.72, -0.35], 0.018, tubeMat));
    }
    // Overhead tubular windshield crossbar
    cockpitGroup.add(makeStrutBetween([-0.50, 0.71, -0.35], [0.50, 0.71, -0.35], 0.016, tubeMat));
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.038, 0.96), bodyMat);
    roof.position.set(0, 0.72, 0.11);
    cockpitGroup.add(roof);
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.45), glassMat);
    windshield.position.set(0, 0.52, -0.465);
    windshield.rotation.x = -0.54;
    cockpitGroup.add(windshield);
  }

  // ==================== EXTERIOR AIRFRAME VISIBLE FROM COCKPIT ====================
  const airframe = new THREE.Group();
  root.add(airframe);

  const noseLength = isFighter ? 2.8 : 1.55;
  const nose = new THREE.Mesh(
    new THREE.BoxGeometry(isFighter ? 0.84 : 0.98, isFighter ? 0.44 : 0.54, noseLength),
    bodyMat
  );
  nose.position.set(0, isFighter ? -0.14 : -0.16, -0.78 - noseLength / 2);
  airframe.add(nose);

  const noseCone = new THREE.Mesh(
    new THREE.ConeGeometry(isFighter ? 0.44 : 0.46, isFighter ? 1.5 : 0.65, 16),
    isFighter ? darkMetal : accentMat
  );
  noseCone.rotation.x = -Math.PI / 2;
  noseCone.position.set(0, isFighter ? -0.14 : -0.16, -0.78 - noseLength - (isFighter ? 0.75 : 0.3));
  airframe.add(noseCone);

  const wingY = isFighter ? -0.05 : 0.74;
  const wingSpanHalf = isFighter ? 4.4 : isBush ? 5.1 : 5.4;
  const wingChord = isFighter ? 2.4 : 1.45;

  for (const side of [-1, 1]) {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(side * (wingSpanHalf / 2 + 0.55), wingY, isFighter ? 0.55 : -0.05);
    if (isFighter) wingGroup.rotation.y = side * -0.34;

    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf, 0.12, wingChord), bodyMat);
    wingGroup.add(wing);

    const tipStripe = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.13, wingChord * 0.98), accentMat);
    tipStripe.position.x = side * (wingSpanHalf / 2 - 0.22);
    wingGroup.add(tipStripe);

    const navLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 10, 10),
      new THREE.MeshBasicMaterial({ color: side === -1 ? 0xff2222 : 0x22ff55 })
    );
    navLight.position.set(side * (wingSpanHalf / 2 + 0.04), 0, -wingChord * 0.35);
    wingGroup.add(navLight);

    // Aviation Wingtip Double-Flash Strobe Light
    const strobe = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending
      })
    );
    strobe.position.set(side * (wingSpanHalf / 2 + 0.06), 0.02, -wingChord * 0.12);
    strobe.visible = false;
    wingGroup.add(strobe);
    strobeLights.push(strobe);

    // High-G / High-Speed Wingtip Vapor Contrail Ribbon on Fighter Jet
    if (isFighter) {
      const vaporMat = new THREE.MeshBasicMaterial({
        color: 0xe2f1ff,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const vapor = new THREE.Mesh(new THREE.ConeGeometry(0.11, 7.5, 8, 1, true), vaporMat);
      vapor.rotation.x = Math.PI / 2;
      vapor.position.set(side * (wingSpanHalf / 2 + 0.02), 0, 4.4);
      wingGroup.add(vapor);
      contrails.push(vapor);
    }

    const aileron = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf * 0.38, 0.06, 0.32), darkMetal);
    aileron.position.set(side * (wingSpanHalf * 0.28), -0.02, wingChord / 2 + 0.14);
    wingGroup.add(aileron);
    if (side === -1) leftAileron = aileron;
    else rightAileron = aileron;

    const flapMesh = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf * 0.36, 0.06, 0.34), accentMat);
    flapMesh.position.set(side * (-wingSpanHalf * 0.18), -0.02, wingChord / 2 + 0.15);
    wingGroup.add(flapMesh);
    if (side === -1) leftFlapMesh = flapMesh;
    else rightFlapMesh = flapMesh;

    airframe.add(wingGroup);

    if (!isFighter) {
      // Exact point-to-point exterior wing strut anchored cleanly from lower cabin side to wing underside!
      const rootX = side * (innerHalfW + wallThick + 0.02);
      const wingAttachX = side * (isCessna ? 2.65 : 2.35);
      airframe.add(makeStrutBetween([rootX, -0.18, -0.05], [wingAttachX, wingY - 0.04, -0.05], 0.024, darkMetal));
    }

    if (isBush) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 18), gripMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(side * 0.94, -1.05, -0.55);
      airframe.add(tire);
    }
  }

  if (config.propeller) {
    propGroup = new THREE.Group();
    propGroup.position.set(0, -0.16, -2.68);

    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 16), chromeMat);
    spinner.rotation.x = -Math.PI / 2;
    propGroup.add(spinner);

    for (let i = 0; i < 2; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.65, 0.025), darkMetal);
      blade.rotation.z = (i * Math.PI) / 2;
      propGroup.add(blade);
    }
    const blurDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.84, 28),
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    blurDisc.name = 'propBlur';
    propBlurMesh = blurDisc;
    propGroup.add(blurDisc);
    airframe.add(propGroup);
  }

  if (isFighter) {
    // Dual-layer glowing F404 Afterburner plumes (outer amber flame + inner white-blue shock core!)
    const makePlume = (px: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(px, -0.1, 4.35);
      const outerGeo = new THREE.ConeGeometry(0.25, 2.5, 14);
      outerGeo.rotateX(Math.PI / 2);
      const outer = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff6b00,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      const innerGeo = new THREE.ConeGeometry(0.14, 1.5, 12);
      innerGeo.rotateX(Math.PI / 2);
      const inner = new THREE.Mesh(
        innerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xbae6fd,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      inner.position.z = -0.35;
      g.add(outer, inner);
      g.visible = false;
      return g;
    };
    afterburnerLeft = makePlume(-0.34);
    afterburnerRight = makePlume(0.34);
    airframe.add(afterburnerLeft, afterburnerRight);
  }

  const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.45, 3.8), bodyMat);
  tailBoom.position.set(0, -0.05, 2.4);
  const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.5, 1.2), accentMat);
  vTail.position.set(0, 0.85, 3.9);
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.8), bodyMat);
  hTail.position.set(0, 0.15, 4.0);
  airframe.add(tailBoom, vTail, hTail);

  let aircraftVisible = true;
  const setAircraftVisible = (visible: boolean): void => {
    aircraftVisible = visible;
    cockpitGroup.visible = visible;
    airframe.visible = visible;
  };

  // ==================== UPDATE VISUALS EACH FRAME ====================
  const updateVisuals = (
    dt: number,
    state: FlightState,
    controls: ControlInputs,
    _mode: FlightMode,
    inVr = false,
    nightFactor = 0
  ): void => {
    if (!aircraftVisible) return;
    instruments.update(dt, state, controls, inVr);

    // Keep glareshield & instrument displays visible in ALL modes (including Arms-Out!) so gauges & struts stay connected
    if (glareShieldGroup) {
      glareShieldGroup.visible = true;
    }

    // Subtle warm aviation cockpit instrument floodlight at dusk/night
    if (nightFactor > 0.05) {
      cockpitLight.color.setRGB(1.0, 1.0 - nightFactor * 0.42, 1.0 - nightFactor * 0.65);
      cockpitLight.intensity = 1.45 - nightFactor * 0.35;
    } else {
      cockpitLight.color.setHex(0xeef6ff);
      cockpitLight.intensity = 1.5;
    }

    // Animate floor Rudder Pedals
    if (leftPedal && rightPedal) {
      leftPedal.position.z = -0.56 + controls.yaw * 0.055;
      rightPedal.position.z = -0.56 - controls.yaw * 0.055;
    }

    // Rotate 3D Standby Magnetic Compass card (negative Y brings heading degree behind +Z lubber line!)
    if (compassCard) {
      compassCard.rotation.y = -THREE.MathUtils.degToRad(state.headingDeg);
    }

    // Aviation double-flash wingtip strobes (~0.9 Hz)
    strobeClock = (strobeClock + dt) % 1.15;
    const flashOn =
      controls.masterSwitch &&
      ((strobeClock > 0.0 && strobeClock < 0.055) || (strobeClock > 0.14 && strobeClock < 0.195));
    for (let i = 0; i < strobeLights.length; i++) {
      strobeLights[i].visible = flashOn;
    }

    // Fighter wingtip high-G / high-speed vapor ribbons
    if (contrails.length > 0) {
      const vaporAlpha = THREE.MathUtils.clamp(
        (Math.abs(state.gForce) - 2.6) * 0.18 + Math.max(0, (state.airspeedKts - 360) * 0.0012),
        0,
        0.55
      );
      for (let i = 0; i < contrails.length; i++) {
        contrails[i].visible = vaporAlpha > 0.02;
        (contrails[i].material as THREE.MeshBasicMaterial).opacity = vaporAlpha;
      }
    }

    if (yokeColumn && yokeWheel) {
      yokeColumn.position.z = controls.pitch * 0.06;
      yokeWheel.rotation.z = -controls.roll * 1.1;
    }
    if (stickPivot) {
      stickPivot.rotation.x = controls.pitch * 0.30;
      stickPivot.rotation.z = -controls.roll * 0.30;
    }

    if (throttlePivot) {
      if (throttleIsPlunger) {
        throttlePivot.position.z = THREE.MathUtils.lerp(0.035, -0.035, controls.throttle);
      } else {
        throttlePivot.rotation.x = THREE.MathUtils.lerp(0.42, -0.42, controls.throttle);
      }
    }
    if (mixturePivot) {
      if (mixtureIsPlunger) {
        mixturePivot.position.z = THREE.MathUtils.lerp(0.035, -0.03, controls.mixture);
      } else {
        mixturePivot.rotation.x = THREE.MathUtils.lerp(0.38, -0.38, controls.mixture);
      }
    }
    if (flapsPivot) {
      flapsPivot.rotation.x = isBush
        ? THREE.MathUtils.lerp(-0.35, 0.45, controls.flaps / 3)
        : THREE.MathUtils.lerp(-0.32, 0.36, controls.flaps / 3);
    }
    if (trimWheel) {
      trimWheel.rotation.x = controls.trim * 2.4;
    }

    if (masterVisual) {
      masterVisual.pivot.rotation.x = controls.masterSwitch ? -0.44 : 0.44;
      masterVisual.ledMat.color.setHex(controls.masterSwitch ? 0x22c55e : 0x334155);
    }
    if (avionicsVisual) {
      avionicsVisual.pivot.rotation.x = controls.avionicsSwitch ? -0.44 : 0.44;
      avionicsVisual.ledMat.color.setHex(
        controls.masterSwitch && controls.avionicsSwitch ? 0x38bdf8 : 0x334155
      );
    }
    if (starterVisual) {
      const cranking = state.engineCranking || controls.starterHeld;
      starterVisual.pivot.rotation.x = cranking ? -0.50 : 0.22;
      starterVisual.ledMat.color.setHex(
        state.engineRunning ? 0x22c55e : cranking ? 0xf59e0b : 0x334155
      );
    }
    if (brakeVisual) {
      brakeVisual.pivot.rotation.x = controls.parkingBrake ? -0.44 : 0.44;
      brakeVisual.ledMat.color.setHex(controls.parkingBrake ? 0xf59e0b : 0x334155);
    }
    if (gearVisual) {
      gearVisual.pivot.rotation.x = controls.gearDown ? 0.34 : -0.34;
      gearVisual.ledMat.color.setHex(
        state.gearWarning ? 0xef4444 : controls.gearDown ? 0x22c55e : 0x334155
      );
    }
    if (airbrakeVisual) {
      airbrakeVisual.pivot.rotation.x = controls.airbrake ? -0.44 : 0.44;
      airbrakeVisual.ledMat.color.setHex(controls.airbrake ? 0xf59e0b : 0x334155);
    }

    if (leftAileron && rightAileron) {
      leftAileron.rotation.x = controls.roll * 0.35;
      rightAileron.rotation.x = -controls.roll * 0.35;
    }
    if (leftFlapMesh && rightFlapMesh) {
      const flapAngle = (controls.flaps / 3) * 0.65;
      leftFlapMesh.rotation.x = flapAngle;
      rightFlapMesh.rotation.x = flapAngle;
    }

    if (propGroup) {
      propGroup.rotation.z += state.engineRpmNorm * 62 * dt;
      if (propBlurMesh) propBlurMesh.visible = state.engineRpmNorm > 0.28;
    }

    if (afterburnerLeft && afterburnerRight) {
      const showAb = state.afterburnerActive;
      afterburnerLeft.visible = showAb;
      afterburnerRight.visible = showAb;
      if (showAb) {
        const flicker = 0.85 + Math.random() * 0.35;
        afterburnerLeft.scale.set(1, 1, flicker);
        afterburnerRight.scale.set(1, 1, flicker);
      }
    }
  };

  const dispose = (): void => {
    const sharedTextures = new Set<THREE.Texture | null>([
      panelGrainTex,
      gripTex,
      instruments.panelTexture,
      instruments.hudTexture,
      instruments.mfdLeftTexture,
      instruments.mfdRightTexture
    ]);
    instruments.dispose();
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          const map = (m as THREE.MeshBasicMaterial).map;
          if (map && !sharedTextures.has(map)) {
            map.dispose();
          }
          m.dispose();
        });
      }
    });
  };

  return {
    root,
    cockpitGroup,
    airframeGroup: airframe,
    controls: interactiveControls,
    instruments,
    setAircraftVisible,
    updateVisuals,
    dispose
  };
}
