import * as THREE from 'three';
import { AircraftConfig, ControlInputs, FlightMode, FlightState, InteractiveControl } from '../types';
import { CockpitInstruments } from './CockpitInstruments';
import {
  getAircraftLiveryTextures,
  getCarbonWeaveTexture,
  getGripTexture,
  getLeatherStitchTexture,
  getPanelGrainTexture,
  getPropBlurTexture
} from './ProceduralTextures';

export interface AircraftRig {
  root: THREE.Group;
  cockpitGroup: THREE.Group;
  airframeGroup: THREE.Group;
  controls: InteractiveControl[];
  instruments: CockpitInstruments;
  setAircraftVisible: (visible: boolean) => void;
  setExternalCameraView: (isExternal: boolean) => void;
  setEnvironmentMap: (envMap: THREE.Texture | null) => void;
  setCustomExteriorModel: (
    model: THREE.Object3D | null,
    effectsMode?: 'builtin_pbr' | 'flightgear_glb' | 'custom_upload'
  ) => void;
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

/**
 * Generates a true cambered NACA 2412 airfoil wing lofted cleanly from root to tip.
 */
function createAirfoilWingGeometry(
  span: number,
  rootChord: number,
  tipChord: number,
  thicknessRatio: number,
  sweepBackZ: number,
  sideSign: 1 | -1,
  dihedralRad = 0
): THREE.BufferGeometry {
  const spanSegs = 6;
  const profPts = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Closed NACA-like loop around leading edge -> upper -> trailing edge -> lower -> leading edge
  const profile: Array<[number, number]> = [];
  for (let p = 0; p < profPts; p++) {
    const theta = (p / profPts) * Math.PI * 2;
    const u = 0.5 * (1 - Math.cos(theta)); // 0 at leading edge, 1 at trailing edge
    const upper = theta <= Math.PI;
    const yt =
      5 *
      thicknessRatio *
      (0.2969 * Math.sqrt(Math.max(0, u)) -
        0.126 * u -
        0.3516 * u * u +
        0.2843 * u * u * u -
        0.1015 * u * u * u * u);
    const yc = 0.025 * Math.sin(u * Math.PI); // subtle camber
    profile.push([u - 0.38, yc + (upper ? yt : -yt * 0.78)]);
  }

  for (let s = 0; s <= spanSegs; s++) {
    const f = s / spanSegs;
    const x = sideSign * f * span;
    const yOff = f * span * Math.sin(dihedralRad);
    const chord = THREE.MathUtils.lerp(rootChord, tipChord, f);
    const zShift = f * sweepBackZ;
    for (let p = 0; p < profPts; p++) {
      const [pu, py] = profile[p];
      positions.push(x, yOff + py * chord, zShift + pu * chord);
      uvs.push(f, p / profPts);
    }
  }

  for (let s = 0; s < spanSegs; s++) {
    for (let p = 0; p < profPts; p++) {
      const pNext = (p + 1) % profPts;
      const a = s * profPts + p;
      const b = s * profPts + pNext;
      const c = (s + 1) * profPts + pNext;
      const d = (s + 1) * profPts + p;
      // Outward normals: UP on upper skin, DOWN on lower skin
      if (sideSign > 0) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
    }
  }

  // Watertight root cap (s = 0)
  const rootCenterIdx = positions.length / 3;
  positions.push(0, 0, 0.12 * rootChord);
  uvs.push(0, 0.5);
  for (let p = 0; p < profPts; p++) {
    const pNext = (p + 1) % profPts;
    if (sideSign > 0) indices.push(rootCenterIdx, pNext, p);
    else indices.push(rootCenterIdx, p, pNext);
  }

  // Watertight wingtip cap (s = spanSegs)
  const tipCenterIdx = positions.length / 3;
  const tipY = span * Math.sin(dihedralRad);
  const tipZ = sweepBackZ + 0.12 * tipChord;
  positions.push(sideSign * span, tipY, tipZ);
  uvs.push(1, 0.5);
  const base = spanSegs * profPts;
  for (let p = 0; p < profPts; p++) {
    const pNext = (p + 1) % profPts;
    if (sideSign > 0) indices.push(tipCenterIdx, base + p, base + pNext);
    else indices.push(tipCenterIdx, base + pNext, base + p);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a smooth multi-station lofted fuselage/cowling/nacelle geometry with clean normals & UVs.
 */
function createLoftedFuselageGeometry(
  stations: Array<{ z: number; rx: number; ry: number; yOffset: number; flatBottom?: number }>,
  radialSegs = 20
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const v = i / Math.max(1, stations.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const ang = u * Math.PI * 2;
      const x = Math.cos(ang) * st.rx;
      let y = Math.sin(ang) * st.ry;
      if (st.flatBottom && y < 0) {
        y = Math.max(y, -st.ry * st.flatBottom);
      }
      positions.push(x, st.yOffset + y, st.z);
      uvs.push(u, v);
    }
  }

  const rowStride = radialSegs + 1;
  const zDir =
    stations.length >= 2 && stations[stations.length - 1].z >= stations[0].z ? 1 : -1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * rowStride + j;
      const b = a + 1;
      const c = (i + 1) * rowStride + j + 1;
      const d = (i + 1) * rowStride + j;
      if (zDir > 0) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  // Watertight front & rear end caps
  if (stations.length >= 1) {
    const first = stations[0];
    if (first.rx > 0.015 || first.ry > 0.015) {
      const frontIdx = positions.length / 3;
      positions.push(0, first.yOffset, first.z);
      uvs.push(0.5, 0);
      for (let j = 0; j < radialSegs; j++) {
        if (zDir > 0) indices.push(frontIdx, j + 1, j);
        else indices.push(frontIdx, j, j + 1);
      }
    }
    const last = stations[stations.length - 1];
    if (last.rx > 0.015 || last.ry > 0.015) {
      const lastRow = (stations.length - 1) * rowStride;
      const rearIdx = positions.length / 3;
      positions.push(0, last.yOffset, last.z);
      uvs.push(0.5, 1);
      for (let j = 0; j < radialSegs; j++) {
        if (zDir > 0) indices.push(rearIdx, lastRow + j, lastRow + j + 1);
        else indices.push(rearIdx, lastRow + j + 1, lastRow + j);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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

  // Shared procedural PBR Materials (cached textures + live PMREM sky reflections!)
  const panelGrainTex = getPanelGrainTexture();
  const gripTex = getGripTexture();
  const leatherTex = getLeatherStitchTexture();
  const carbonWeave = getCarbonWeaveTexture();
  const propBlurTex = getPropBlurTexture();
  const livery = getAircraftLiveryTextures(config.id);
  const pbrEnvMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial> = [];
  const trackEnv = <T extends THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>(m: T): T => {
    pbrEnvMaterials.push(m);
    return m;
  };

  const isCessnaMat = config.id === 'cessna172';
  const isFighterMat = config.id === 'fighter';
  const isSpitfireMat = config.id === 'spitfire';
  const isHogMat = config.id === 'heart_of_gold';

  const darkMetal = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x242c37,
    roughness: 0.42,
    metalness: 0.62,
    bumpMap: panelGrainTex,
    bumpScale: 0.004,
    envMapIntensity: 1.15
  }));
  const consoleMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x1a212c,
    roughness: 0.54,
    metalness: 0.42,
    bumpMap: panelGrainTex,
    bumpScale: 0.005,
    envMapIntensity: 0.9
  }));
  const slotMat = new THREE.MeshStandardMaterial({ color: 0x090d14, roughness: 0.85, metalness: 0.2 });
  const panelMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x141a24,
    roughness: 0.50,
    metalness: 0.40,
    bumpMap: panelGrainTex,
    bumpScale: 0.004,
    envMapIntensity: 0.95
  }));
  const gripMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x13171e,
    roughness: 0.84,
    metalness: 0.08,
    bumpMap: gripTex,
    bumpScale: 0.006,
    envMapIntensity: 0.7
  }));
  const leatherMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x161b22,
    roughness: 0.82,
    metalness: 0.05,
    bumpMap: leatherTex,
    bumpScale: 0.008,
    envMapIntensity: 0.75
  }));
  const carbonMat = trackEnv(new THREE.MeshPhysicalMaterial({
    map: carbonWeave.map,
    bumpMap: carbonWeave.bump,
    bumpScale: 0.005,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    roughness: 0.34,
    metalness: 0.28,
    envMapIntensity: 1.25
  }));
  const chromeMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0xe6eef8,
    roughness: 0.14,
    metalness: 0.94,
    envMapIntensity: 1.5
  }));
  const redKnobMat = trackEnv(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28, metalness: 0.18, envMapIntensity: 1.0 }));
  const blueKnobMat = trackEnv(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.28, metalness: 0.18, envMapIntensity: 1.0 }));
  const yellowKnobMat = trackEnv(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.28, metalness: 0.18, envMapIntensity: 1.0 }));
  const greenKnobMat = trackEnv(new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.28, metalness: 0.18, envMapIntensity: 1.0 }));
  const whiteKnobMat = trackEnv(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.30, metalness: 0.12, envMapIntensity: 1.0 }));
  const accentMat = trackEnv(new THREE.MeshPhysicalMaterial({
    color: config.accentColor,
    roughness: 0.26,
    metalness: 0.32,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.2
  }));
  const bodyMat = trackEnv(new THREE.MeshPhysicalMaterial({
    map: livery.map,
    bumpMap: livery.bump,
    bumpScale: isFighterMat ? 0.008 : isHogMat ? 0.003 : 0.006,
    roughnessMap: livery.roughness,
    roughness: isFighterMat ? 0.52 : isSpitfireMat ? 0.44 : isHogMat ? 0.14 : 0.34,
    metalness: isFighterMat ? 0.36 : isSpitfireMat ? 0.24 : isHogMat ? 0.25 : isCessnaMat ? 0.16 : 0.10,
    clearcoat: isFighterMat ? 0.22 : isSpitfireMat ? 0.38 : isHogMat ? 1.0 : 0.85,
    clearcoatRoughness: isFighterMat ? 0.42 : isSpitfireMat ? 0.28 : isHogMat ? 0.06 : 0.12,
    envMapIntensity: isHogMat ? 1.55 : 1.3
  }));
  const goldMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.22,
    metalness: 0.86,
    envMapIntensity: 1.6
  }));
  const marvinSilverMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.28,
    metalness: 0.78,
    envMapIntensity: 1.35
  }));
  const improbCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const glassMat = trackEnv(new THREE.MeshPhysicalMaterial({
    color: isFighterMat ? 0xc2e7ff : 0xb8e2ff,
    transparent: true,
    opacity: isFighterMat ? 0.14 : 0.11,
    roughness: 0.04,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.95,
    envMapIntensity: 1.8,
    depthWrite: false
  }));
  const gaugeGlassMat = trackEnv(new THREE.MeshPhysicalMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.055,
    roughness: 0.04,
    metalness: 0.1,
    clearcoat: 1.0,
    envMapIntensity: 1.4,
    depthWrite: false
  }));

  // Animated airframe references
  let propGroup: THREE.Group | null = null;
  let propBlurMesh: THREE.Mesh | null = null;
  let propBladeMat: THREE.MeshStandardMaterial | null = null;
  let propTipMat: THREE.MeshStandardMaterial | null = null;
  let afterburnerLeft: THREE.Group | null = null;
  let afterburnerRight: THREE.Group | null = null;
  let abBaseScale = 1;
  let retractGearGroup: THREE.Group | null = null;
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

  // Heart of Gold / Marvin animated references
  let marvinHeadPivot: THREE.Group | null = null;
  const marvinEyeMats: THREE.MeshBasicMaterial[] = [];
  let improbGyroOuter: THREE.Mesh | null = null;
  let improbGyroInner: THREE.Mesh | null = null;
  const teaSteamPuffs: THREE.Mesh[] = [];
  const improbGlowDiscs: THREE.MeshBasicMaterial[] = [];
  let improbClock = 0;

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
  const isSpitfire = config.id === 'spitfire';
  const isHeartOfGold = config.id === 'heart_of_gold';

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
    inner.rotation.x = -0.34; // Tilt upward toward pilot eyes for crisp click/tap angle
    mount.add(inner);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.17, 0.014), panelMat);
    inner.add(bezel);

    const titleLbl = makeLabelPlate('SEAT', '#7dd3fc', 0.105);
    titleLbl.position.set(0, 0.062, 0.0085);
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

      // Thin flush hitbox so steep downward view rays NEVER cross hitUp when clicking hitDown!
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(0.108, 0.040, 0.022),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hit.position.set(0, btnY, 0.016);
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
      0.014,
      0x10b981,
      '#d1fae5',
      'Click / tap to raise seat (+3 cm)'
    );
    addSeatBtn(
      'seat_down',
      'Lower Pilot Seat (-3 cm)',
      '▼ DOWN',
      -0.046,
      0x0284c7,
      '#e0f2fe',
      'Click / tap to lower seat (-3 cm)'
    );

    cockpitGroup.add(mount);
  };

  // ==================== SHARED CABIN TUB (WIDE ENOUGH SO ZERO CONTROLS TOUCH WALLS!) ====================
  // Inner cabin wall half-widths: Cessna ±0.68m, Fighter ±0.56m, Bush ±0.56m, Heart of Gold ±0.72m
  const innerHalfW = isHeartOfGold ? 0.72 : isCessna ? 0.68 : 0.56;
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
    new THREE.BoxGeometry((innerHalfW + wallThick) * 2, isHeartOfGold ? 0.34 : 0.62, 0.06),
    panelMat
  );
  firewall.position.set(0, isHeartOfGold ? -0.27 : -0.14, -0.68);
  cockpitGroup.add(firewall);

  // Upholstered stitched-leather seat headrest & side bolsters for VR immersion when turning head
  const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.44), leatherMat);
  seatCushion.position.set(config.eyeOffset[0], -0.38, config.eyeOffset[2] + 0.10);
  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.09), leatherMat);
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
  if (!isFighter && !isHeartOfGold) {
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

    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.04, 0.26), leatherMat);
    glareTop.position.set(0, 0.20, -0.01);
    panelGroup.add(glareTop);

    const panelScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 0.35),
      new THREE.MeshBasicMaterial({ map: instruments.panelTexture })
    );
    panelScreen.position.set(-0.02, 0, 0.004);
    panelGroup.add(panelScreen);
    const panelGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.35), gaugeGlassMat);
    panelGlass.position.set(-0.02, 0, 0.008);
    panelGroup.add(panelGlass);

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
    createSeatAdjusterPanel([-0.668, -0.02, -0.26], 1);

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
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.024, 1.04), panelMat);
    roof.position.set(0, 0.735, 0.13);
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

    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.04, 0.24), leatherMat);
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
    createSeatAdjusterPanel([-0.548, -0.02, -0.14], 1);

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

    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.038, 0.22), leatherMat);
    glareTop.position.set(0, 0.175, -0.01);
    panelGroup.add(glareTop);

    const panelScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.90, 0.30),
      new THREE.MeshBasicMaterial({ map: instruments.panelTexture })
    );
    panelScreen.position.set(0, 0, 0.004);
    panelGroup.add(panelScreen);
    const panelGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.90, 0.30), gaugeGlassMat);
    panelGlass.position.set(0, 0, 0.008);
    panelGroup.add(panelGlass);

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
    createSeatAdjusterPanel([0.548, -0.02, -0.22], -1);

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
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.024, 0.96), panelMat);
    roof.position.set(0, 0.735, 0.11);
    cockpitGroup.add(roof);
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.45), glassMat);
    windshield.position.set(0, 0.52, -0.465);
    windshield.rotation.x = -0.54;
    cockpitGroup.add(windshield);
  } else if (isSpitfire) {
    // =========================================================================
    // 3b) SUPERMARINE SPITFIRE Mk.IX — Classic RAF Warbird Cockpit & Spade Stick
    // =========================================================================
    const rafGreenMat = trackEnv(new THREE.MeshStandardMaterial({
      color: 0x3b4d3e, // authentic RAF Interior Grey-Green BS381C
      roughness: 0.72,
      metalness: 0.18,
      envMapIntensity: 0.75
    }));
    for (const side of [-1, 1]) {
      const liner = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 1.50), rafGreenMat);
      liner.position.set(side * (innerHalfW - 0.01), -0.19, 0.04);
      cockpitGroup.add(liner);
    }

    // Classic analog six-pack main panel
    const panelGroup = new THREE.Group();
    panelGroup.position.set(0, 0.16, -0.60);
    panelGroup.rotation.x = -0.08;
    glareShieldGroup.add(panelGroup);

    const dashBody = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.36, 0.14), panelMat);
    dashBody.position.set(0, 0, -0.07);
    panelGroup.add(dashBody);
    const glareTop = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.04, 0.24), leatherMat);
    glareTop.position.set(0, 0.19, -0.01);
    panelGroup.add(glareTop);

    const panelScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.94, 0.31),
      new THREE.MeshBasicMaterial({ map: instruments.panelTexture })
    );
    panelScreen.position.set(0, 0, 0.004);
    panelGroup.add(panelScreen);
    const panelGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.31), gaugeGlassMat);
    panelGlass.position.set(0, 0, 0.008);
    panelGroup.add(panelGlass);

    // Iconic Mk.II Reflector Gunsight perched on the center glareshield!
    const sightMount = new THREE.Group();
    sightMount.position.set(0, 0.22, -0.03);
    const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.10), darkMetal);
    const sightGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.075, 0.068),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
    );
    sightGlass.position.set(0, 0.055, 0.02);
    sightGlass.rotation.x = -0.35;
    const sightReticle = new THREE.Mesh(
      new THREE.RingGeometry(0.014, 0.017, 20),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    sightReticle.position.set(0, 0.055, 0.023);
    sightReticle.rotation.x = -0.35;
    const sightDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.003, 10),
      new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide })
    );
    sightDot.position.set(0, 0.055, 0.024);
    sightDot.rotation.x = -0.35;
    sightMount.add(sightBase, sightGlass, sightReticle, sightDot);
    panelGroup.add(sightMount);

    // Lower switch bulkhead
    const lowerBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.18, 0.06), consoleMat);
    lowerBulkhead.position.set(0, -0.12, -0.56);
    cockpitGroup.add(lowerBulkhead);

    masterVisual = createSwitch({
      id: 'master_switch',
      label: 'MAGNETO',
      pos: [-0.39, -0.12, -0.524],
      rot: [0, 0.10, 0],
      knobMat: redKnobMat,
      kind: 'toggle',
      labelColor: '#fca5a5',
      getStatus: (c) => `Master / Magnetos: ${c.masterSwitch ? 'BOTH ON' : 'OFF'}`
    });
    avionicsVisual = createSwitch({
      id: 'avionics_switch',
      label: 'RADIO',
      pos: [-0.26, -0.12, -0.524],
      rot: [0, 0.06, 0],
      knobMat: blueKnobMat,
      kind: 'toggle',
      labelColor: '#bae6fd',
      getStatus: (c) => `TR.9D Radio: ${c.avionicsSwitch ? 'ON' : 'OFF'}`
    });
    starterVisual = createSwitch({
      id: 'starter_switch',
      label: 'START',
      pos: [0.24, -0.12, -0.524],
      rot: [0, -0.06, 0],
      knobMat: greenKnobMat,
      kind: 'momentary',
      labelColor: '#6ee7b7',
      getStatus: (c, s) =>
        `Merlin Starter: ${s.engineRunning ? 'RUNNING' : s.engineCranking || c.starterHeld ? 'CRANKING...' : 'HOLD TO START'}`
    });
    brakeVisual = createSwitch({
      id: 'parking_brake',
      label: 'BRAKE',
      pos: [0.38, -0.12, -0.524],
      rot: [0, -0.10, 0],
      knobMat: yellowKnobMat,
      kind: 'toggle',
      labelColor: '#fde047',
      getStatus: (c) => `Wheel Chock / Brake: ${c.parkingBrake ? 'SET' : 'RELEASED'}`
    });

    // Iconic Spitfire Spade-Grip Control Column (circular ring top handle!)
    const stickMount = new THREE.Group();
    stickMount.position.set(0, -0.39, -0.25);
    cockpitGroup.add(stickMount);
    const stickBoot = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.06, 16), leatherMat);
    stickMount.add(stickBoot);
    stickPivot = new THREE.Group();
    stickPivot.position.y = 0.03;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.25, 12), darkMetal);
    shaft.position.y = 0.125;
    const spadeRing = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.009, 10, 22), gripMat);
    spadeRing.position.set(0, 0.275, 0);
    const gunBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.018, 12), redKnobMat);
    gunBtn.rotation.x = Math.PI / 2;
    gunBtn.position.set(0, 0.275, 0.042);
    stickPivot.add(shaft, spadeRing, gunBtn);
    stickMount.add(stickPivot);

    const hitStick = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.16), new THREE.MeshBasicMaterial({ visible: false }));
    hitStick.position.y = 0.18;
    stickMount.add(hitStick);
    registerInteractive({
      id: 'flight_stick',
      label: 'Spitfire Spade Stick',
      kind: 'axes2d',
      mesh: hitStick,
      highlightMeshes: [spadeRing, shaft],
      getStatus: (_c, s) => `Pitch ${s.pitchDeg.toFixed(0)}° · Bank ${s.rollDeg.toFixed(0)}°`
    });

    // Left-wall Throttle Quadrant & Mixture Lever
    const thrBase = new THREE.Group();
    thrBase.position.set(-0.46, -0.05, -0.34);
    cockpitGroup.add(thrBase);
    thrBase.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.22), consoleMat));
    throttlePivot = new THREE.Group();
    throttlePivot.position.set(0, 0.02, 0);
    const tArm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 10), chromeMat);
    tArm.position.y = 0.08;
    const tKnob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 12), gripMat);
    tKnob.position.y = 0.16;
    throttlePivot.add(tArm, tKnob);
    thrBase.add(throttlePivot);
    const hitThr = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.22), new THREE.MeshBasicMaterial({ visible: false }));
    hitThr.position.y = 0.10;
    thrBase.add(hitThr);
    registerInteractive({
      id: 'throttle',
      label: 'Merlin Throttle',
      kind: 'slider',
      mesh: hitThr,
      highlightMeshes: [tKnob],
      getStatus: (c) => `Boost: ${Math.round(c.throttle * 100)}%`
    });

    mixtureIsPlunger = false;
    const mixBase = new THREE.Group();
    mixBase.position.set(-0.46, -0.05, -0.14);
    cockpitGroup.add(mixBase);
    mixBase.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.14), consoleMat));
    mixturePivot = new THREE.Group();
    mixturePivot.position.set(0, 0.02, 0);
    const mArm = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.14, 10), chromeMat);
    mArm.position.y = 0.07;
    const mKnob = new THREE.Mesh(new THREE.SphereGeometry(0.020, 12, 12), redKnobMat);
    mKnob.position.y = 0.14;
    mixturePivot.add(mArm, mKnob);
    mixBase.add(mixturePivot);
    const hitMix = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.20, 0.16), new THREE.MeshBasicMaterial({ visible: false }));
    hitMix.position.y = 0.09;
    mixBase.add(hitMix);
    registerInteractive({
      id: 'mixture',
      label: 'Mixture Control',
      kind: 'slider',
      mesh: hitMix,
      highlightMeshes: [mKnob],
      getStatus: (c) => `Mixture: ${Math.round(c.mixture * 100)}%`
    });

    // Right-wall Retractable Undercarriage Lever & Flaps Toggle
    gearVisual = createSwitch({
      id: 'gear',
      label: 'GEAR',
      pos: [0.44, -0.06, -0.34],
      rot: [0, -0.35, 0],
      knobMat: whiteKnobMat,
      kind: 'toggle',
      labelColor: '#f1f5f9',
      getStatus: (c) => `Undercarriage: ${c.gearDown ? 'DOWN (3 GREEN)' : 'RETRACTED'}`
    });

    const flapMount = new THREE.Group();
    flapMount.position.set(0.44, -0.06, -0.14);
    cockpitGroup.add(flapMount);
    flapsPivot = new THREE.Group();
    const fHandle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.11, 0.03), blueKnobMat);
    fHandle.position.y = 0.05;
    flapsPivot.add(fHandle);
    flapMount.add(flapsPivot);
    const hitFlap = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.14), new THREE.MeshBasicMaterial({ visible: false }));
    hitFlap.position.y = 0.05;
    flapMount.add(hitFlap);
    registerInteractive({
      id: 'flaps',
      label: 'Split Flaps Lever',
      kind: 'detent',
      mesh: hitFlap,
      highlightMeshes: [fHandle],
      getStatus: (c) => `Flaps: ${['UP', '25%', '60%', 'FULL DOWN'][c.flaps] || 'UP'}`
    });

    // Left wall Seat Height adjuster buttons
    createSeatAdjusterPanel([-0.545, 0.02, -0.02], 1);

    // Armored windscreen bow & curved Spitfire arch
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.50, 0.022, 8, 28, Math.PI), rafGreenMat);
    arch.position.set(0, 0.08, -0.44);
    cockpitGroup.add(arch);
    const flatGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.44), glassMat);
    flatGlass.position.set(0, 0.41, -0.50);
    flatGlass.rotation.x = -0.52;
    cockpitGroup.add(flatGlass);
  } else if (isHeartOfGold) {
    // =========================================================================
    // 4) HEART OF GOLD — Panoramic White Ceramic & Gold Starship Bridge
    //    Zero front pillars · Animated 3D Marvin co-pilot · Nutrimatic Tea Cup!
    // =========================================================================
    // Ceramic white lower wrap deck & gleaming golden trim strip
    const deckMat = trackEnv(new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      roughness: 0.22,
      metalness: 0.14,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35
    }));
    const dashBase = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.24, 0.34), deckMat);
    dashBase.position.set(0, -0.28, -0.50);
    cockpitGroup.add(dashBase);

    // Clean golden accent strip along the front edge of the ceramic shelf (completely clear of screen!)
    const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.020, 0.024), goldMat);
    goldTrim.position.set(0, -0.158, -0.332);
    glareShieldGroup.add(goldTrim);

    // Wide slanted holographic bridge display seated cleanly ON TOP of dashBase (100% unobstructed!)
    const displayMat = new THREE.MeshBasicMaterial({ map: instruments.panelTexture });
    const displayScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.34), displayMat);
    displayScreen.position.set(0, 0.022, -0.55);
    displayScreen.rotation.x = -0.34;
    cockpitGroup.add(displayScreen);

    const displayGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.34), gaugeGlassMat);
    displayGlass.position.set(0, 0.022, -0.546);
    displayGlass.rotation.x = -0.34;
    cockpitGroup.add(displayGlass);

    const displayFrame = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.37, 0.03), goldMat);
    displayFrame.position.set(0, 0.022, -0.568);
    displayFrame.rotation.x = -0.34;
    cockpitGroup.add(displayFrame);

    // Center Golden Improbability Sphere Joystick (cleanly below console)
    const stickMount = new THREE.Group();
    stickMount.position.set(0, -0.34, -0.24);
    cockpitGroup.add(stickMount);
    const stickBase = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.09, 0.05, 18), deckMat);
    stickMount.add(stickBase);
    stickPivot = new THREE.Group();
    stickPivot.position.y = 0.025;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.015, 0.24, 12), chromeMat);
    shaft.position.y = 0.12;
    const orbGrip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 16), goldMat);
    orbGrip.position.y = 0.25;
    const orbRing = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.005, 8, 24), improbCoreMat);
    orbRing.rotation.x = Math.PI / 2;
    orbRing.position.y = 0.25;
    stickPivot.add(shaft, orbGrip, orbRing);
    stickMount.add(stickPivot);
    const hitStick = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.16), new THREE.MeshBasicMaterial({ visible: false }));
    hitStick.position.y = 0.17;
    stickMount.add(hitStick);
    registerInteractive({
      id: 'flight_stick',
      label: 'Improbability Control Orb',
      kind: 'axes2d',
      mesh: hitStick,
      highlightMeshes: [orbGrip, shaft],
      getStatus: (_c, s) => `Pitch ${s.pitchDeg.toFixed(0)}° · Bank ${s.rollDeg.toFixed(0)}°`
    });

    // Left-hand Improbability Factor Throttle Lever (far-left armrest, never blocks switches!)
    const thrBase = new THREE.Group();
    thrBase.position.set(-0.58, -0.14, -0.37);
    cockpitGroup.add(thrBase);
    const thrHousing = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 0.24), deckMat);
    const thrSlot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.095, 0.18), slotMat);
    thrBase.add(thrHousing, thrSlot);
    throttlePivot = new THREE.Group();
    throttlePivot.position.y = 0.02;
    const tArm = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.17, 10), chromeMat);
    tArm.position.y = 0.085;
    const tKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.075, 16), goldMat);
    tKnob.rotation.z = Math.PI / 2;
    tKnob.position.y = 0.17;
    throttlePivot.add(tArm, tKnob);
    thrBase.add(throttlePivot);
    const tLbl = makeLabelPlate('FACTOR', '#fde047', 0.095);
    tLbl.position.set(0, 0.048, 0.105);
    tLbl.rotation.x = -Math.PI / 2 + 0.18;
    thrBase.add(tLbl);
    const hitThr = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.24), new THREE.MeshBasicMaterial({ visible: false }));
    hitThr.position.y = 0.11;
    thrBase.add(hitThr);
    registerInteractive({
      id: 'throttle',
      label: 'Improbability Factor Throttle',
      kind: 'slider',
      mesh: hitThr,
      highlightMeshes: [tKnob],
      getStatus: (c) => (c.throttle > 0.84 ? `OVERDRIVE ${Math.round(c.throttle * 100)}% (2^276,709:1)` : `Drive ${Math.round(c.throttle * 100)}%`)
    });

    // Nutrimatic Steaming Cup of Tea on far-left rear corner of dashBase (clear of all switches)
    const teaGroup = new THREE.Group();
    teaGroup.position.set(-0.62, -0.16, -0.55);
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.031, 0.072, 16), whiteKnobMat);
    mug.position.y = 0.036;
    const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 8, 14, Math.PI), whiteKnobMat);
    mugHandle.rotation.z = -Math.PI / 2;
    mugHandle.position.set(-0.036, 0.036, 0);
    const teaLiquid = new THREE.Mesh(
      new THREE.CircleGeometry(0.031, 16),
      new THREE.MeshBasicMaterial({ color: 0x92400e })
    );
    teaLiquid.rotation.x = -Math.PI / 2;
    teaLiquid.position.y = 0.068;
    teaGroup.add(mug, mugHandle, teaLiquid);
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.016 + i * 0.005, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.35, depthWrite: false })
      );
      puff.position.set((i - 1) * 0.008, 0.095 + i * 0.035, 0);
      teaGroup.add(puff);
      teaSteamPuffs.push(puff);
    }
    cockpitGroup.add(teaGroup);

    // Bridge switches (Drive 42 Master, Sub-Etha Avionics, Inertial Dampener) on wide-open front-left ceramic deck!
    masterVisual = createSwitch({
      id: 'master_switch',
      label: 'DRIVE 42',
      pos: [-0.36, -0.132, -0.40],
      rot: [-0.85, 0.14, 0],
      knobMat: yellowKnobMat,
      kind: 'toggle',
      labelColor: '#fde047',
      getStatus: (c) => `Improbability Field: ${c.masterSwitch ? 'ONLINE' : 'OFF'}`
    });
    avionicsVisual = createSwitch({
      id: 'avionics_switch',
      label: 'SUB-ETHA',
      pos: [-0.25, -0.132, -0.40],
      rot: [-0.85, 0.08, 0],
      knobMat: blueKnobMat,
      kind: 'toggle',
      labelColor: '#7dd3fc',
      getStatus: (c) => `Sub-Etha Sens-O-Matic: ${c.avionicsSwitch ? 'ON' : 'OFF'}`
    });
    airbrakeVisual = createSwitch({
      id: 'airbrake',
      label: 'DAMPENER',
      pos: [-0.14, -0.132, -0.40],
      rot: [-0.85, 0.04, 0],
      knobMat: greenKnobMat,
      kind: 'toggle',
      labelColor: '#86efac',
      getStatus: (c) => `Inertial Dampener Hover: ${c.airbrake ? 'HOLDING' : 'AUTO'}`
    });

    // Big Glowing Red/Gold Dome Button: IMPROBABILIZE! (seated cleanly in front of & below screen!)
    const impBtnMount = new THREE.Group();
    impBtnMount.position.set(0.26, -0.152, -0.38);
    impBtnMount.rotation.x = 0.22;
    cockpitGroup.add(impBtnMount);
    const impBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.028, 22), goldMat);
    const impDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshPhysicalMaterial({
        color: 0xef4444,
        emissive: 0x991b1b,
        emissiveIntensity: 0.75,
        roughness: 0.16,
        clearcoat: 1.0
      })
    );
    impDome.position.y = 0.012;
    const impLbl = makeLabelPlate("DON'T PANIC", '#fef08a', 0.115);
    impLbl.position.set(0, 0.022, 0.088);
    impLbl.rotation.x = -Math.PI / 2;
    impBtnMount.add(impBezel, impDome, impLbl);
    const impHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.12, 16),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    impHit.position.y = 0.03;
    impBtnMount.add(impHit);
    registerInteractive({
      id: 'improbability_btn',
      label: 'IMPROBABILIZE! (Drop Whale & Petunias)',
      kind: 'toggle',
      mesh: impHit,
      highlightMeshes: [impDome, impBezel],
      getStatus: () => 'Click to trigger a Sperm Whale & Bowl of Petunias!'
    });

    // Left wall Seat Height Up/Down buttons
    createSeatAdjusterPanel([-0.71, -0.02, -0.20], 1);

    // Subtle open panoramic wraparound bubble glass (zero front pillars!)
    const domeGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      glassMat
    );
    domeGlass.scale.set(1.0, 0.85, 1.35);
    domeGlass.position.set(0, 0.06, -0.08);
    cockpitGroup.add(domeGlass);

    // ==================== ANIMATED 3D MARVIN THE PARANOID ANDROID ====================
    const marvin = new THREE.Group();
    marvin.position.set(0.54, -0.12, -0.16);
    marvin.rotation.y = -0.55;
    cockpitGroup.add(marvin);

    // Co-pilot chair back
    const mSeat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.44, 0.06), deckMat);
    mSeat.position.set(0, 0.04, 0.18);
    marvin.add(mSeat);

    // Slumped brushed-silver torso
    const mTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.30, 14), marvinSilverMat);
    mTorso.position.set(0, -0.04, 0.02);
    mTorso.rotation.x = 0.16; // permanently slumped posture!
    marvin.add(mTorso);

    const mChestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.03), darkMetal);
    mChestPlate.position.set(0, 0.01, -0.068);
    mChestPlate.rotation.x = 0.16;
    const mBadge = makeLabelPlate('MARVIN', '#6ee7b7', 0.10);
    mBadge.position.set(0, 0.01, -0.085);
    mBadge.rotation.y = Math.PI;
    marvin.add(mChestPlate, mBadge);

    // Articulated silver arms with shoulder, elbow & hand spheres (zero detached cylinder stubs!)
    for (const side of [-1, 1]) {
      const sh: [number, number, number] = [side * 0.115, 0.045, 0.0];
      const el: [number, number, number] = [side * 0.145, -0.115, -0.02];
      const ha: [number, number, number] = [side * 0.135, -0.195, -0.155];
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.030, 12, 10), marvinSilverMat);
      shoulder.position.set(...sh);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), marvinSilverMat);
      elbow.position.set(...el);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), marvinSilverMat);
      hand.position.set(...ha);
      marvin.add(
        shoulder,
        makeStrutBetween(sh, el, 0.023, marvinSilverMat),
        elbow,
        makeStrutBetween(el, ha, 0.019, marvinSilverMat),
        hand
      );
    }

    // Neck strut
    const mNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.09, 10), darkMetal);
    mNeck.position.set(0, 0.14, -0.01);
    marvin.add(mNeck);

    // Iconic oversized brushed-silver spherical head ("brain the size of a planet")
    marvinHeadPivot = new THREE.Group();
    marvinHeadPivot.position.set(0, 0.28, -0.04);
    marvin.add(marvinHeadPivot);

    const mHead = new THREE.Mesh(new THREE.SphereGeometry(0.155, 22, 18), marvinSilverMat);
    const mBrow = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.12, 0.035), darkMetal);
    mBrow.position.set(0, 0.02, -0.148);
    const mSeam = new THREE.Mesh(new THREE.TorusGeometry(0.156, 0.005, 6, 26), darkMetal);
    mSeam.rotation.y = Math.PI / 2;
    marvinHeadPivot.add(mHead, mBrow, mSeam);

    // Melancholic downturned emerald-green triangular eyes
    for (const side of [-1, 1]) {
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
      marvinEyeMats.push(eyeMat);
      const eye = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.042, 3), eyeMat);
      eye.position.set(side * 0.056, -0.006, -0.146);
      eye.rotation.x = Math.PI / 2;
      eye.rotation.z = side * 0.48;
      marvinHeadPivot.add(eye);
    }

    const mHit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.56, 0.34), new THREE.MeshBasicMaterial({ visible: false }));
    mHit.position.set(0, 0.10, -0.02);
    marvin.add(mHit);
    registerInteractive({
      id: 'marvin_copilot',
      label: 'Marvin the Paranoid Android (Click to Chat)',
      kind: 'toggle',
      mesh: mHit,
      highlightMeshes: [mHead, mTorso],
      getStatus: () => 'Click Marvin for profoundly depressing wisdom'
    });
  }

  // ==================== SCULPTED PHOTOREALISTIC EXTERIOR AIRFRAME ====================
  const airframe = new THREE.Group();
  root.add(airframe);

  // Sibling container for live animated effects (spinning prop & afterburners) kept active for FlightGear .GLBs
  const animatedEffectsGroup = new THREE.Group();
  animatedEffectsGroup.name = 'animated_effects';
  root.add(animatedEffectsGroup);

  // Sibling container for optional user-loaded custom .glb exterior airframe
  const customExteriorGroup = new THREE.Group();
  customExteriorGroup.name = 'custom_glb_exterior';
  customExteriorGroup.visible = false;
  root.add(customExteriorGroup);

  const exhaustMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x3b3f46,
    roughness: 0.32,
    metalness: 0.90,
    envMapIntensity: 1.4
  }));
  const intakeDarkMat = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.92, metalness: 0.15 });
  const tireMat = trackEnv(new THREE.MeshStandardMaterial({
    color: 0x181c22,
    roughness: 0.92,
    metalness: 0.04,
    bumpMap: gripTex,
    bumpScale: 0.005,
    envMapIntensity: 0.4
  }));
  const missileBodyMat = trackEnv(new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    roughness: 0.28,
    metalness: 0.15,
    clearcoat: 0.55,
    envMapIntensity: 1.1
  }));
  const landingLensMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });

  if (isCessna) {
    // Sculpted Cessna 172 Skyhawk Cowling (lofted rounded nose + twin intake scoops + exhaust + landing light)
    const cowlGeo = createLoftedFuselageGeometry([
      { z: -0.72, rx: 0.62, ry: 0.44, yOffset: -0.14, flatBottom: 0.72 },
      { z: -1.45, rx: 0.54, ry: 0.39, yOffset: -0.15, flatBottom: 0.76 },
      { z: -2.08, rx: 0.46, ry: 0.33, yOffset: -0.16, flatBottom: 0.80 },
      { z: -2.42, rx: 0.36, ry: 0.27, yOffset: -0.16, flatBottom: 0.86 },
      { z: -2.56, rx: 0.19, ry: 0.17, yOffset: -0.16 }
    ], 22);
    airframe.add(new THREE.Mesh(cowlGeo, bodyMat));

    // Classic dark twin nose air intakes & landing light lens
    for (const sx of [-0.18, 0.18]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.08), intakeDarkMat);
      intake.position.set(sx, -0.15, -2.42);
      airframe.add(intake);
    }
    const noseLight = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.04, 16), landingLensMat);
    noseLight.rotation.x = Math.PI / 2;
    noseLight.position.set(0, -0.34, -2.40);
    airframe.add(noseLight);

    // Exhaust stack stub under cowling
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 10), exhaustMat);
    exhaust.rotation.x = 0.55;
    exhaust.position.set(-0.22, -0.50, -1.75);
    airframe.add(exhaust);

    // Tapered rear fuselage & classic Skyhawk tailcone (starts cleanly behind rear cockpit bulkhead)
    const rearGeo = createLoftedFuselageGeometry([
      { z: 0.84, rx: 0.68, ry: 0.58, yOffset: 0.10, flatBottom: 0.65 },
      { z: 1.95, rx: 0.52, ry: 0.44, yOffset: 0.04, flatBottom: 0.75 },
      { z: 3.35, rx: 0.30, ry: 0.30, yOffset: 0.06 },
      { z: 4.55, rx: 0.14, ry: 0.19, yOffset: 0.10 },
      { z: 4.95, rx: 0.05, ry: 0.08, yOffset: 0.12 }
    ], 20);
    airframe.add(new THREE.Mesh(rearGeo, bodyMat));

    // Swept dorsal-fillet vertical stabilizer & NACA horizontal tailplane
    const vTailShape = new THREE.Shape();
    vTailShape.moveTo(0, 0);
    vTailShape.lineTo(1.75, 0);
    vTailShape.lineTo(1.18, 1.55);
    vTailShape.lineTo(0.62, 1.55);
    vTailShape.lineTo(-0.35, 0.28);
    vTailShape.closePath();
    const vTailGeo = new THREE.ExtrudeGeometry(vTailShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2
    });
    vTailGeo.center();
    vTailGeo.rotateY(Math.PI / 2);
    const vTail = new THREE.Mesh(vTailGeo, accentMat);
    vTail.position.set(0, 0.88, 4.10);
    airframe.add(vTail);

    for (const side of [-1, 1] as const) {
      const hStab = new THREE.Mesh(createAirfoilWingGeometry(1.72, 0.92, 0.50, 0.11, 0.26, side, 0), bodyMat);
      hStab.position.set(0, 0.14, 4.12);
      airframe.add(hStab);
    }

    // Fixed tricycle landing gear with spring-steel legs & streamlined fiberglass wheel pants
    for (const side of [-1, 1]) {
      airframe.add(makeStrutBetween([side * 0.58, -0.42, 0.12], [side * 1.18, -1.04, 0.18], 0.032, darkMetal));
      const pant = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), bodyMat);
      pant.scale.set(0.72, 0.95, 2.2);
      pant.position.set(side * 1.18, -1.06, 0.18);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.11, 16), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.18, -1.16, 0.18);
      airframe.add(pant, wheel);
    }
    airframe.add(makeStrutBetween([0, -0.46, -2.02], [0, -1.10, -2.08], 0.026, chromeMat));
    const nPant = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), bodyMat);
    nPant.scale.set(0.72, 0.95, 2.0);
    nPant.position.set(0, -1.08, -2.08);
    const nWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.09, 14), tireMat);
    nWheel.rotation.z = Math.PI / 2;
    nWheel.position.set(0, -1.16, -2.08);
    airframe.add(nPant, nWheel);
  } else if (isFighter) {
    // Authentic F/A-18 Hornet: Sharp Ogive Radome + Sculpted LEX + Twin D-Intakes + Twin Canted Tails
    const radomeGeo = createLoftedFuselageGeometry([
      { z: -0.70, rx: 0.60, ry: 0.42, yOffset: -0.06, flatBottom: 0.85 },
      { z: -2.00, rx: 0.50, ry: 0.34, yOffset: -0.08, flatBottom: 0.85 },
      { z: -3.20, rx: 0.35, ry: 0.25, yOffset: -0.10 },
      { z: -4.15, rx: 0.18, ry: 0.14, yOffset: -0.11 },
      { z: -4.75, rx: 0.03, ry: 0.03, yOffset: -0.12 }
    ], 22);
    airframe.add(new THREE.Mesh(radomeGeo, bodyMat));

    const radomeTip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.85, 18), darkMetal);
    radomeTip.rotation.x = -Math.PI / 2;
    radomeTip.position.set(0, -0.115, -4.45);
    airframe.add(radomeTip);

    // Sculpted rear spine & blended fuselage nacelle (strictly behind rear cockpit bulkhead z = 0.82)
    const spineGeo = createLoftedFuselageGeometry([
      { z: 0.82, rx: 0.84, ry: 0.46, yOffset: 0.02, flatBottom: 0.72 },
      { z: 1.95, rx: 0.96, ry: 0.44, yOffset: -0.02, flatBottom: 0.72 },
      { z: 3.30, rx: 0.84, ry: 0.38, yOffset: -0.06, flatBottom: 0.75 },
      { z: 4.18, rx: 0.68, ry: 0.32, yOffset: -0.08, flatBottom: 0.82 }
    ], 22);
    airframe.add(new THREE.Mesh(spineGeo, bodyMat));

    // Leading-Edge Extensions (LEX) & Twin F404 D-Intakes strictly OUTSIDE outer cockpit skin (±0.63)!
    for (const side of [-1, 1]) {
      const lexShape = new THREE.Shape();
      lexShape.moveTo(0, -1.9);
      lexShape.quadraticCurveTo(side * 0.48, -0.7, side * 0.88, 0.65);
      lexShape.lineTo(0, 0.65);
      lexShape.closePath();
      const lexGeo = new THREE.ExtrudeGeometry(lexShape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
      lexGeo.rotateX(Math.PI / 2);
      const lex = new THREE.Mesh(lexGeo, bodyMat);
      lex.position.set(side * 0.635, -0.04, 0);
      airframe.add(lex);

      const intakeShell = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 2.2), bodyMat);
      intakeShell.position.set(side * 0.84, -0.22, 0.25);
      const intakeHole = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.34, 0.12), intakeDarkMat);
      intakeHole.position.set(side * 0.84, -0.22, -0.83);
      const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.36), darkMetal);
      splitter.position.set(side * 0.64, -0.22, -0.87);
      airframe.add(intakeShell, intakeHole, splitter);

      // Metallic turkey-feather exhaust nozzle
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.62, 18), exhaustMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 0.34, -0.10, 4.18);
      const nozzleRim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.18, 16, 1, true), intakeDarkMat);
      nozzleRim.rotation.x = Math.PI / 2;
      nozzleRim.position.set(side * 0.34, -0.10, 4.46);
      airframe.add(nozzle, nozzleRim);

      // Signature F/A-18 Twin Canted Vertical Stabilizers (±20° outward cant)
      const tailShape = new THREE.Shape();
      tailShape.moveTo(0, 0);
      tailShape.lineTo(1.65, 0);
      tailShape.lineTo(0.88, 1.92);
      tailShape.lineTo(0.28, 1.92);
      tailShape.closePath();
      const finGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
      finGeo.center();
      finGeo.rotateY(Math.PI / 2);
      const fin = new THREE.Mesh(finGeo, bodyMat);
      fin.position.set(side * 0.62, 0.92, 3.22);
      fin.rotation.z = side * -0.34;
      const finCap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.68), accentMat);
      finCap.position.set(side * 0.92, 1.80, 3.30);
      finCap.rotation.z = side * -0.34;
      airframe.add(fin, finCap);

      // Swept Horizontal Stabilators
      const hStab = new THREE.Mesh(
        createAirfoilWingGeometry(2.1, 1.45, 0.60, 0.08, 0.65, side as 1 | -1, 0),
        bodyMat
      );
      hStab.position.set(side * 0.52, -0.10, 3.65);
      airframe.add(hStab);
    }

    // Retractable Tricycle Landing Gear (moves smoothly with controls.gearDown!)
    retractGearGroup = new THREE.Group();
    for (const side of [-1, 1]) {
      const leg = makeStrutBetween([side * 0.72, -0.32, 0.85], [side * 1.15, -1.08, 0.95], 0.045, chromeMat);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 18), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.15, -1.16, 0.95);
      retractGearGroup.add(leg, wheel);
    }
    const nLeg = makeStrutBetween([0, -0.30, -2.5], [0, -1.10, -2.6], 0.036, chromeMat);
    const nW = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 16), tireMat);
    nW.rotation.z = Math.PI / 2;
    nW.position.set(0, -1.18, -2.6);
    retractGearGroup.add(nLeg, nW);
    airframe.add(retractGearGroup);
  } else if (isBush) {
    // Carbon Cub STOL: Rounded Yellow + Carbon Cowling, Cheek Fairings, Ribbed Tailcone & Huge 31" Tundra Tires
    const cowlGeo = createLoftedFuselageGeometry([
      { z: -0.68, rx: 0.56, ry: 0.42, yOffset: -0.12, flatBottom: 0.75 },
      { z: -1.42, rx: 0.50, ry: 0.37, yOffset: -0.13, flatBottom: 0.78 },
      { z: -2.02, rx: 0.42, ry: 0.30, yOffset: -0.14, flatBottom: 0.82 },
      { z: -2.34, rx: 0.28, ry: 0.22, yOffset: -0.15 }
    ], 22);
    airframe.add(new THREE.Mesh(cowlGeo, bodyMat));

    // Exposed woven carbon-fiber cowl crown stripe
    const cowlCap = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 1.38), carbonMat);
    cowlCap.position.set(0, 0.21, -1.42);
    airframe.add(cowlCap);

    // Lower carb heat/cooling intake scoop
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.42), carbonMat);
    scoop.position.set(0, -0.44, -1.92);
    airframe.add(scoop);

    // Ribbed fabric-covered tapered tailcone (starts cleanly behind rear cockpit bulkhead)
    const rearGeo = createLoftedFuselageGeometry([
      { z: 0.84, rx: 0.56, ry: 0.54, yOffset: 0.08, flatBottom: 0.72 },
      { z: 1.90, rx: 0.40, ry: 0.38, yOffset: 0.06 },
      { z: 3.30, rx: 0.22, ry: 0.26, yOffset: 0.08 },
      { z: 4.45, rx: 0.08, ry: 0.16, yOffset: 0.10 }
    ], 18);
    airframe.add(new THREE.Mesh(rearGeo, bodyMat));

    // Classic rounded Piper/Cub vertical fin
    const vFin = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.09, 18, 1, false, 0, Math.PI), bodyMat);
    vFin.rotation.z = Math.PI / 2;
    vFin.scale.set(1.0, 1.0, 1.35);
    vFin.position.set(0, 0.20, 4.05);
    airframe.add(vFin);

    for (const side of [-1, 1] as const) {
      const hStab = new THREE.Mesh(createAirfoilWingGeometry(1.55, 0.85, 0.58, 0.09, 0.10, side, 0), bodyMat);
      hStab.position.set(0, 0.16, 4.00);
      airframe.add(hStab);
    }

    // Rugged tubular-steel bungee bush gear + oversized 31-inch Alaskan Bushwheel tundra tires!
    for (const side of [-1, 1]) {
      airframe.add(makeStrutBetween([side * 0.52, -0.38, -0.25], [side * 0.96, -1.02, -0.58], 0.028, darkMetal));
      airframe.add(makeStrutBetween([side * 0.52, -0.38, -0.82], [side * 0.96, -1.02, -0.58], 0.024, darkMetal));
      airframe.add(makeStrutBetween([side * 0.10, -0.44, -0.58], [side * 0.96, -1.02, -0.58], 0.022, darkMetal));
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.16, 14, 24), tireMat);
      tire.rotation.y = Math.PI / 2;
      tire.position.set(side * 0.98, -1.04, -0.58);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 16), chromeMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 0.98, -1.04, -0.58);
      airframe.add(tire, hub);
    }
    // Rear steerable tailwheel
    airframe.add(makeStrutBetween([0, -0.02, 4.25], [0, -0.42, 4.45], 0.018, darkMetal));
    const tailWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.07, 14), tireMat);
    tailWheel.rotation.z = Math.PI / 2;
    tailWheel.position.set(0, -0.46, 4.48);
    airframe.add(tailWheel);
  } else if (isSpitfire) {
    // Long sleek Rolls-Royce Merlin V12 cowling with chin intake scoop & 6-stub exhaust stacks!
    const cowlGeo = createLoftedFuselageGeometry([
      { z: -0.68, rx: 0.56, ry: 0.46, yOffset: -0.08, flatBottom: 0.65 },
      { z: -1.55, rx: 0.50, ry: 0.43, yOffset: -0.09, flatBottom: 0.68 },
      { z: -2.35, rx: 0.40, ry: 0.36, yOffset: -0.10, flatBottom: 0.72 },
      { z: -2.92, rx: 0.25, ry: 0.24, yOffset: -0.10 },
      { z: -3.08, rx: 0.17, ry: 0.17, yOffset: -0.10 }
    ], 24);
    airframe.add(new THREE.Mesh(cowlGeo, bodyMat));

    const chinScoop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.72), darkMetal);
    chinScoop.position.set(0, -0.48, -2.05);
    airframe.add(chinScoop);

    for (const side of [-1, 1]) {
      for (let e = 0; e < 6; e++) {
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.14, 8), exhaustMat);
        stub.rotation.z = side * -Math.PI * 0.42;
        stub.rotation.y = side * -0.25;
        stub.position.set(side * (0.44 - e * 0.015), 0.04, -1.25 - e * 0.24);
        airframe.add(stub);
      }
    }

    // Tapered rear fuselage & classic elliptical tailcone
    const rearGeo = createLoftedFuselageGeometry([
      { z: 0.84, rx: 0.58, ry: 0.56, yOffset: 0.06, flatBottom: 0.60 },
      { z: 2.15, rx: 0.44, ry: 0.44, yOffset: 0.04 },
      { z: 3.65, rx: 0.28, ry: 0.32, yOffset: 0.06 },
      { z: 4.85, rx: 0.14, ry: 0.20, yOffset: 0.10 },
      { z: 5.30, rx: 0.04, ry: 0.08, yOffset: 0.12 }
    ], 22);
    airframe.add(new THREE.Mesh(rearGeo, bodyMat));

    // Rounded elliptical Spitfire vertical tailfin + fin flash!
    const vFin = new THREE.Mesh(new THREE.SphereGeometry(0.92, 18, 14), bodyMat);
    vFin.scale.set(0.08, 1.05, 0.96);
    vFin.position.set(0, 0.86, 4.65);
    airframe.add(vFin);

    const flashRed = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.14), redKnobMat);
    flashRed.position.set(0, 0.82, 4.38);
    const flashWhite = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.56, 0.14), whiteKnobMat);
    flashWhite.position.set(0, 0.82, 4.52);
    const flashBlue = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.56, 0.14), blueKnobMat);
    flashBlue.position.set(0, 0.82, 4.66);
    airframe.add(flashRed, flashWhite, flashBlue);

    // Elliptical horizontal tailplanes
    for (const side of [-1, 1]) {
      const hStab = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 10), bodyMat);
      hStab.scale.set(1.85, 0.065, 0.62);
      hStab.position.set(side * 1.15, 0.14, 4.48);
      airframe.add(hStab);
    }

    // Iconic Spitfire Elliptical Low Wings (true elliptical chord profile + RAF wing roundels + cannons!)
    for (const side of [-1, 1] as const) {
      const eShape = new THREE.Shape();
      const segs = 24;
      const halfSpan = 5.4;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const x = side * u * halfSpan;
        const halfChord = 1.28 * Math.sqrt(Math.max(0.02, 1 - u * u * 0.985));
        const leZ = -halfChord * 0.42 + u * 0.08;
        if (i === 0) eShape.moveTo(x, leZ);
        else eShape.lineTo(x, leZ);
      }
      for (let i = segs; i >= 0; i--) {
        const u = i / segs;
        const x = side * u * halfSpan;
        const halfChord = 1.28 * Math.sqrt(Math.max(0.02, 1 - u * u * 0.985));
        const teZ = halfChord * 0.58 + u * 0.08;
        eShape.lineTo(x, teZ);
      }
      eShape.closePath();

      const wingGeo = new THREE.ExtrudeGeometry(eShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.035,
        bevelSegments: 2
      });
      wingGeo.rotateX(Math.PI / 2);
      const eWing = new THREE.Mesh(wingGeo, bodyMat);
      eWing.position.set(side * 0.48, -0.22, -0.22);
      eWing.rotation.z = side * 0.085; // signature Spitfire dihedral!
      airframe.add(eWing);

      // RAF wing roundels on top of each elliptical wing!
      const rX = side * 3.85;
      const rY = -0.22 + 3.35 * Math.sin(0.085) + 0.055;
      const rBlue = new THREE.Mesh(new THREE.CircleGeometry(0.56, 22), new THREE.MeshBasicMaterial({ color: 0x1e3a8a, side: THREE.DoubleSide }));
      rBlue.rotation.x = -Math.PI / 2;
      rBlue.rotation.z = side * 0.085;
      rBlue.position.set(rX, rY, -0.10);
      const rWhite = new THREE.Mesh(new THREE.CircleGeometry(0.36, 22), new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide }));
      rWhite.rotation.x = -Math.PI / 2;
      rWhite.rotation.z = side * 0.085;
      rWhite.position.set(rX, rY + 0.004, -0.10);
      const rRed = new THREE.Mesh(new THREE.CircleGeometry(0.18, 18), new THREE.MeshBasicMaterial({ color: 0xb91c1c, side: THREE.DoubleSide }));
      rRed.rotation.x = -Math.PI / 2;
      rRed.rotation.z = side * 0.085;
      rRed.position.set(rX, rY + 0.008, -0.10);
      airframe.add(rBlue, rWhite, rRed);

      // Hispano 20mm wing cannon barrel
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.95, 10), darkMetal);
      cannon.rotation.x = Math.PI / 2;
      cannon.position.set(side * 2.25, -0.12, -1.62);
      airframe.add(cannon);

      // Under-wing rectangular radiator housing
      const rad = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 1.15), darkMetal);
      rad.position.set(side * 1.45, -0.44, 0.15);
      airframe.add(rad);

      // Wingtip navigation lights
      const navLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 10, 10),
        new THREE.MeshBasicMaterial({ color: side === -1 ? 0xff2222 : 0x22ff55 })
      );
      navLight.position.set(side * 5.82, -0.22 + 5.34 * Math.sin(0.085), -0.16);
      airframe.add(navLight);
    }

    // Retractable wide-track main gear + fixed tailwheel
    retractGearGroup = new THREE.Group();
    for (const side of [-1, 1]) {
      const leg = makeStrutBetween([side * 0.65, -0.28, -0.62], [side * 1.15, -1.24, -0.78], 0.042, darkMetal);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.15, 18), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.15, -1.32, -0.78);
      retractGearGroup.add(leg, wheel);
    }
    airframe.add(retractGearGroup);
    airframe.add(makeStrutBetween([0, -0.05, 4.70], [0, -0.46, 4.86], 0.02, darkMetal));
    const spTailW = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14), tireMat);
    spTailW.rotation.z = Math.PI / 2;
    spTailW.position.set(0, -0.50, 4.88);
    airframe.add(spTailW);
  } else if (isHeartOfGold) {
    // Iconic Douglas Adams "sleek white running shoe" starship silhouette!
    // Front lower ceramic keel kept strictly below y = -0.18 so panoramic bridge sightlines stay 100% clear!
    const bowKeelGeo = createLoftedFuselageGeometry([
      { z: -0.60, rx: 0.86, ry: 0.36, yOffset: -0.48, flatBottom: 0.72 },
      { z: -1.80, rx: 0.78, ry: 0.32, yOffset: -0.52, flatBottom: 0.75 },
      { z: -3.10, rx: 0.62, ry: 0.24, yOffset: -0.56, flatBottom: 0.80 },
      { z: -4.20, rx: 0.36, ry: 0.15, yOffset: -0.58, flatBottom: 0.85 },
      { z: -4.85, rx: 0.10, ry: 0.06, yOffset: -0.58 }
    ], 24);
    airframe.add(new THREE.Mesh(bowKeelGeo, bodyMat));

    // Sculpted wide sneaker-heel aft engineering hull behind the bridge
    const aftHullGeo = createLoftedFuselageGeometry([
      { z: 0.78, rx: 1.05, ry: 0.74, yOffset: -0.16, flatBottom: 0.62 },
      { z: 1.85, rx: 1.62, ry: 0.96, yOffset: -0.02, flatBottom: 0.58 },
      { z: 3.15, rx: 1.92, ry: 1.12, yOffset: 0.06, flatBottom: 0.56 },
      { z: 4.45, rx: 1.68, ry: 0.96, yOffset: 0.08, flatBottom: 0.60 },
      { z: 5.25, rx: 0.92, ry: 0.56, yOffset: 0.08, flatBottom: 0.68 }
    ], 26);
    airframe.add(new THREE.Mesh(aftHullGeo, bodyMat));

    // Golden-trim lateral stabilizer fins (running-shoe sole accent)
    for (const side of [-1, 1]) {
      const goldFin = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.09, 2.85), goldMat);
      goldFin.position.set(side * 1.48, -0.34, 2.95);
      goldFin.rotation.y = side * -0.18;
      goldFin.rotation.z = side * 0.12;
      airframe.add(goldFin);

      const navLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 10, 10),
        new THREE.MeshBasicMaterial({ color: side === -1 ? 0xff2222 : 0x22ff55 })
      );
      navLight.position.set(side * 2.15, -0.28, 3.35);
      airframe.add(navLight);

      // Golden under-hull anti-gravity levitation glow discs
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      improbGlowDiscs.push(glowMat);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.75, 24), glowMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(side * 0.95, -0.68, 2.65);
      airframe.add(disc);
    }

    // Exterior Spinning Golden Infinite Improbability Generator Core on aft dorsal spine!
    const coreMount = new THREE.Group();
    coreMount.position.set(0, 1.32, 2.95);
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.45, 16), goldMat);
    pylon.position.y = -0.38;
    const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 18), improbCoreMat);
    improbGyroOuter = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.045, 12, 32), goldMat);
    improbGyroInner = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.036, 12, 28), chromeMat);
    coreMount.add(pylon, coreSphere, improbGyroOuter, improbGyroInner);
    animatedEffectsGroup.add(coreMount);

    // Twin Golden-Magenta Improbability Plasma Exhaust Plumes
    const makeImprobPlume = (px: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(px, -0.02, 5.20);
      const outerGeo = new THREE.ConeGeometry(0.42, 4.2, 18);
      outerGeo.rotateX(Math.PI / 2);
      const outer = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xe879f9,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      outer.position.z = 1.95;
      const coreGeo = new THREE.ConeGeometry(0.24, 2.8, 16);
      coreGeo.rotateX(Math.PI / 2);
      const core = new THREE.Mesh(
        coreGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      core.position.z = 1.25;
      g.add(outer, core);
      return g;
    };
    afterburnerLeft = makeImprobPlume(-0.62);
    afterburnerRight = makeImprobPlume(0.62);
    animatedEffectsGroup.add(afterburnerLeft, afterburnerRight);
  }

  // ==================== SCULPTED CAMBERED NACA WINGS (STANDARD AIRCRAFT) ====================
  // Strictly clear of cockpit walls (Cessna ±0.75, Cub ±0.63, F/A-18 ±0.66) & roof (0.74 > 0.72)!
  const wingY = isFighter ? -0.08 : 0.74;
  const wingSpanHalf = isFighter ? 4.7 : isBush ? 5.0 : 5.3;
  const wingRootChord = isFighter ? 2.85 : isBush ? 1.65 : 1.55;
  const wingTipChord = isFighter ? 1.10 : isBush ? 1.25 : 1.02;
  const wingSweep = isFighter ? 1.65 : isBush ? 0.05 : 0.12;
  const wingDihedral = isFighter ? -0.02 : isBush ? 0.025 : 0.035;
  const wingRootX = isFighter ? 0.66 : innerHalfW + wallThick;

  for (const side of (isHeartOfGold || isSpitfire ? [] : ([-1, 1] as const))) {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(side * wingRootX, wingY, isFighter ? 0.80 : -0.22);

    const wingGeo = createAirfoilWingGeometry(
      wingSpanHalf,
      wingRootChord,
      wingTipChord,
      isFighter ? 0.075 : 0.13,
      wingSweep,
      side,
      wingDihedral
    );
    wingGroup.add(new THREE.Mesh(wingGeo, bodyMat));

    const tipX = side * wingSpanHalf;
    const tipY = wingSpanHalf * Math.sin(wingDihedral);
    const tipZ = wingSweep + 0.15 * wingTipChord;

    // Wingtip fairing / accent pod or F/A-18 LAU-7 rail + AIM-9 Sidewinder missile!
    if (isFighter) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 1.95), darkMetal);
      rail.position.set(tipX, tipY, tipZ);
      const mBody = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 2.75, 14), missileBodyMat);
      mBody.rotation.x = Math.PI / 2;
      mBody.position.set(tipX + side * 0.02, tipY - 0.06, tipZ - 0.15);
      const mNose = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.24, 14), darkMetal);
      mNose.rotation.x = -Math.PI / 2;
      mNose.position.set(tipX + side * 0.02, tipY - 0.06, tipZ - 1.64);
      wingGroup.add(rail, mBody, mNose);
    } else {
      const tipCap = new THREE.Mesh(new THREE.SphereGeometry(wingTipChord * 0.11, 14, 12), accentMat);
      tipCap.scale.set(1.4, 0.55, 4.4);
      tipCap.position.set(tipX, tipY, tipZ);
      wingGroup.add(tipCap);
    }

    const navLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 10, 10),
      new THREE.MeshBasicMaterial({ color: side === -1 ? 0xff2222 : 0x22ff55 })
    );
    navLight.position.set(tipX + side * 0.08, tipY + 0.01, tipZ - wingTipChord * 0.32);
    wingGroup.add(navLight);

    const strobe = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending
      })
    );
    strobe.position.set(tipX + side * 0.09, tipY + 0.02, tipZ - wingTipChord * 0.10);
    strobe.visible = false;
    wingGroup.add(strobe);
    strobeLights.push(strobe);

    if (isFighter) {
      const vaporMat = new THREE.MeshBasicMaterial({
        color: 0xe2f1ff,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const vapor = new THREE.Mesh(new THREE.ConeGeometry(0.12, 8.2, 10, 1, true), vaporMat);
      vapor.rotation.x = Math.PI / 2;
      vapor.position.set(tipX + side * 0.02, tipY, tipZ + 4.4);
      wingGroup.add(vapor);
      contrails.push(vapor);
    }

    const aileron = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf * 0.34, 0.045, 0.28), darkMetal);
    aileron.position.set(
      side * wingSpanHalf * 0.72,
      wingSpanHalf * 0.72 * Math.sin(wingDihedral) - 0.01,
      wingSweep * 0.72 + wingTipChord * 0.62
    );
    wingGroup.add(aileron);
    if (side === -1) leftAileron = aileron;
    else rightAileron = aileron;

    const flapMesh = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf * 0.34, 0.05, 0.32), accentMat);
    flapMesh.position.set(
      side * wingSpanHalf * 0.28,
      wingSpanHalf * 0.28 * Math.sin(wingDihedral) - 0.015,
      wingSweep * 0.28 + wingRootChord * 0.56
    );
    wingGroup.add(flapMesh);
    if (side === -1) leftFlapMesh = flapMesh;
    else rightFlapMesh = flapMesh;

    airframe.add(wingGroup);

    // Streamlined wing struts (dual V-struts on Carbon Cub!)
    if (!isFighter) {
      const rootX = side * (innerHalfW + wallThick + 0.02);
      const wingAttachX = side * (isCessna ? 2.65 : 2.35);
      const wingAttachY = wingY + (2.1) * Math.sin(wingDihedral) - 0.04;
      airframe.add(makeStrutBetween([rootX, -0.18, -0.05], [wingAttachX, wingAttachY, -0.08], 0.025, darkMetal));
      if (isBush) {
        airframe.add(makeStrutBetween([rootX, -0.18, -0.05], [wingAttachX, wingAttachY, 0.58], 0.020, darkMetal));
      }
    }
  }

  // ==================== SEALED OUTER CABIN SHELL (ALL BUILT-IN AIRFRAMES) ====================
  // Eliminates hollow mid-fuselage gaps when viewing planes from Wingman / Orbit cameras!
  if (!isHeartOfGold) {
    const outerSideMat = bodyMat.clone();
    outerSideMat.side = THREE.DoubleSide;
    pbrEnvMaterials.push(outerSideMat);
    const skinHalfW = innerHalfW + wallThick + 0.018;
    for (const side of [-1, 1]) {
      const sideSkin = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.56, 1.62), outerSideMat);
      sideSkin.position.set(side * skinHalfW, -0.19, 0.04);
      airframe.add(sideSkin);
    }
    const bellyHull = new THREE.Mesh(new THREE.BoxGeometry(skinHalfW * 2 + 0.03, 0.09, 1.66), outerSideMat);
    bellyHull.position.set(0, -0.495, 0.04);
    const rearBulkhead = new THREE.Mesh(new THREE.BoxGeometry(skinHalfW * 2 + 0.03, 0.72, 0.06), outerSideMat);
    rearBulkhead.position.set(0, -0.12, 0.84);
    airframe.add(bellyHull, rearBulkhead);
    if (isCessna || isBush) {
      const centerWing = new THREE.Mesh(
        createAirfoilWingGeometry(wingRootX * 2 + 0.04, wingRootChord, wingRootChord, 0.13, 0, 1, 0),
        bodyMat
      );
      centerWing.position.set(-(wingRootX + 0.02), wingY, -0.22);
      airframe.add(centerWing);
    }
  }

  // ==================== EXTERIOR-ONLY CLOSED CANOPY & PILOT SILHOUETTE ====================
  // Shown ONLY in Wingman / Orbit views for built-in PBR airframes so cockpits look solid & crewed!
  const exteriorOnlyGroup = new THREE.Group();
  exteriorOnlyGroup.name = 'exterior_only_canopy_and_pilot';
  exteriorOnlyGroup.visible = false;
  root.add(exteriorOnlyGroup);

  const extCanopyMat = trackEnv(new THREE.MeshPhysicalMaterial({
    color: isFighter ? 0x1e3a5f : 0x0f172a,
    roughness: 0.06,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: isHeartOfGold ? 0.52 : 0.68,
    envMapIntensity: 1.8,
    side: THREE.DoubleSide
  }));
  const pilotJacketMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.08 });
  const pilotHelmetMat = new THREE.MeshStandardMaterial({ color: isSpitfire ? 0x5c3a21 : isFighter ? 0xe2e8f0 : 0x334155, roughness: 0.35, metalness: 0.2 });

  if (isCessna || isBush) {
    const ghHalfW = innerHalfW + wallThick + 0.014;
    const wsLen = Math.hypot(0.72 - 0.24, -0.32 - -0.76);
    const extWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(ghHalfW * 2, wsLen, 0.03),
      extCanopyMat
    );
    extWindshield.position.set(0, 0.48, -0.54);
    extWindshield.rotation.x = Math.atan2(-0.32 - -0.76, 0.72 - 0.24);
    exteriorOnlyGroup.add(extWindshield);

    for (const side of [-1, 1]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.64, 1.44), extCanopyMat);
      sideGlass.position.set(side * ghHalfW, 0.40, 0.08);
      exteriorOnlyGroup.add(sideGlass);
    }

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(ghHalfW * 1.94, 0.56, 0.04), extCanopyMat);
    rearGlass.position.set(0, 0.42, 0.82);
    exteriorOnlyGroup.add(rearGlass);
  } else {
    const extCanopy = new THREE.Mesh(
      new THREE.SphereGeometry(isHeartOfGold ? 0.96 : isFighter ? 0.62 : isSpitfire ? 0.52 : 0.66, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
      extCanopyMat
    );
    extCanopy.scale.set(
      isHeartOfGold ? 1.02 : isFighter ? 0.94 : 0.96,
      isHeartOfGold ? 0.86 : isSpitfire ? 0.92 : 0.82,
      isHeartOfGold ? 1.38 : isFighter ? 1.85 : isSpitfire ? 1.55 : 1.28
    );
    extCanopy.position.set(0, isHeartOfGold ? 0.06 : isSpitfire ? 0.14 : 0.12, isFighter ? -0.10 : isSpitfire ? -0.02 : 0.0);
    exteriorOnlyGroup.add(extCanopy);
  }

  const pilotTorso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.24), pilotJacketMat);
  pilotTorso.position.set(config.eyeOffset[0], 0.06, config.eyeOffset[2] + 0.10);
  const pilotHead = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), pilotHelmetMat);
  pilotHead.position.set(config.eyeOffset[0], 0.34, config.eyeOffset[2] + 0.08);
  const pilotVisor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.08), new THREE.MeshBasicMaterial({ color: 0x090d16 }));
  pilotVisor.position.set(config.eyeOffset[0], 0.34, config.eyeOffset[2] - 0.02);
  exteriorOnlyGroup.add(pilotTorso, pilotHead, pilotVisor);

  if (config.propeller) {
    propGroup = new THREE.Group();
    propGroup.position.set(0, isSpitfire ? -0.10 : isBush ? -0.14 : -0.16, isSpitfire ? -3.14 : isBush ? -2.42 : -2.62);

    // Sculpted parabolic aluminum spinner cone
    const spinner = new THREE.Mesh(
      createLoftedFuselageGeometry([
        { z: 0.18, rx: 0.18, ry: 0.18, yOffset: 0 },
        { z: 0.02, rx: 0.15, ry: 0.15, yOffset: 0 },
        { z: -0.16, rx: 0.09, ry: 0.09, yOffset: 0 },
        { z: -0.34, rx: 0.015, ry: 0.015, yOffset: 0 }
      ], 18),
      isSpitfire ? yellowKnobMat : chromeMat
    );
    propGroup.add(spinner);

    propBladeMat = (isBush || isSpitfire ? carbonMat : darkMetal).clone();
    propBladeMat.transparent = true;
    propBladeMat.opacity = 1.0;
    propTipMat = yellowKnobMat.clone();
    propTipMat.transparent = true;
    propTipMat.opacity = 1.0;
    const bladeCount = isSpitfire ? 4 : 2;
    const bladeLen = isSpitfire ? 1.18 : 0.86;
    for (let i = 0; i < bladeCount; i++) {
      const bWrap = new THREE.Group();
      bWrap.rotation.z = (i * Math.PI * 2) / bladeCount;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.115, bladeLen, 0.024), propBladeMat);
      blade.position.y = bladeLen * 0.5 + 0.02;
      blade.rotation.y = 0.24; // realistic blade pitch twist!
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.10, 0.026), propTipMat);
      tip.position.y = bladeLen - 0.03;
      tip.rotation.y = 0.24;
      bWrap.add(blade, tip);
      propGroup.add(bWrap);
    }

    const blurDisc = new THREE.Mesh(
      new THREE.CircleGeometry(isSpitfire ? 1.24 : 0.90, 32),
      new THREE.MeshBasicMaterial({
        map: propBlurTex,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    blurDisc.name = 'propBlur';
    propBlurMesh = blurDisc;
    propGroup.add(blurDisc);
    animatedEffectsGroup.add(propGroup);
  }

  if (isFighter) {
    // Volumetric multi-ring F404 Afterburner Mach-diamond shock plumes!
    const makePlume = (px: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(px, -0.10, 4.48);
      const outerGeo = new THREE.ConeGeometry(0.24, 3.1, 16);
      outerGeo.rotateX(Math.PI / 2);
      const outer = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff6b00,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      outer.position.z = 1.4;
      const coreGeo = new THREE.ConeGeometry(0.15, 1.9, 14);
      coreGeo.rotateX(Math.PI / 2);
      const core = new THREE.Mesh(
        coreGeo,
        new THREE.MeshBasicMaterial({
          color: 0xbae6fd,
          transparent: true,
          opacity: 0.90,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      core.position.z = 0.85;
      g.add(outer, core);
      // 3 glowing shock diamonds down the plume centerline
      for (let d = 0; d < 3; d++) {
        const diamond = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.11 - d * 0.02, 0),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.95 - d * 0.22,
            blending: THREE.AdditiveBlending,
            depthWrite: false
          })
        );
        diamond.scale.set(0.8, 0.8, 1.7);
        diamond.position.z = 0.45 + d * 0.62;
        g.add(diamond);
      }
      g.visible = false;
      return g;
    };
    afterburnerLeft = makePlume(-0.34);
    afterburnerRight = makePlume(0.34);
    animatedEffectsGroup.add(afterburnerLeft, afterburnerRight);
  }

  let aircraftVisible = true;
  let isExternalCameraView = false;
  let hasCustomExterior = false;
  let activeEffectsMode: 'builtin_pbr' | 'flightgear_glb' | 'custom_upload' = 'builtin_pbr';
  const setAircraftVisible = (visible: boolean): void => {
    aircraftVisible = visible;
    cockpitGroup.visible = visible;
    airframe.visible = visible && !hasCustomExterior;
    animatedEffectsGroup.visible = visible && activeEffectsMode !== 'custom_upload';
    customExteriorGroup.visible = visible && hasCustomExterior;
    exteriorOnlyGroup.visible = visible && isExternalCameraView && !hasCustomExterior;
  };
  const setExternalCameraView = (isExternal: boolean): void => {
    isExternalCameraView = isExternal;
    exteriorOnlyGroup.visible = aircraftVisible && isExternal && !hasCustomExterior;
  };

  let currentEnvMap: THREE.Texture | null = null;
  const setEnvironmentMap = (envMap: THREE.Texture | null): void => {
    currentEnvMap = envMap;
    for (let i = 0; i < pbrEnvMaterials.length; i++) {
      pbrEnvMaterials[i].envMap = envMap;
      pbrEnvMaterials[i].needsUpdate = true;
    }
    if (hasCustomExterior) {
      customExteriorGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mats = Array.isArray((obj as THREE.Mesh).material)
            ? ((obj as THREE.Mesh).material as THREE.Material[])
            : [(obj as THREE.Mesh).material as THREE.Material];
          mats.forEach((m) => {
            if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
              m.envMap = envMap;
              m.needsUpdate = true;
            }
          });
        }
      });
    }
  };

  const setCustomExteriorModel = (
    model: THREE.Object3D | null,
    effectsMode: 'builtin_pbr' | 'flightgear_glb' | 'custom_upload' = 'custom_upload'
  ): void => {
    while (customExteriorGroup.children.length > 0) {
      customExteriorGroup.remove(customExteriorGroup.children[0]);
    }
    hasCustomExterior = Boolean(model);
    activeEffectsMode = model ? effectsMode : 'builtin_pbr';

    if (model) {
      customExteriorGroup.add(model);
      if (currentEnvMap) setEnvironmentMap(currentEnvMap);
    }

    if (activeEffectsMode === 'flightgear_glb') {
      if (propGroup) {
        if (isCessna) {
          propGroup.position.set(0, 0.142, -1.91);
        } else if (isBush) {
          propGroup.position.set(0, 0.176, -1.646);
        }
        propGroup.scale.setScalar(1);
      }
      if (afterburnerLeft && afterburnerRight) {
        afterburnerLeft.position.set(-0.45, -0.564, 10.50);
        afterburnerRight.position.set(0.45, -0.564, 10.50);
        abBaseScale = 1.35;
        afterburnerLeft.scale.setScalar(abBaseScale);
        afterburnerRight.scale.setScalar(abBaseScale);
      }
    } else if (activeEffectsMode === 'builtin_pbr') {
      if (propGroup) {
        propGroup.position.set(0, isSpitfire ? -0.10 : isBush ? -0.14 : -0.16, isSpitfire ? -3.14 : isBush ? -2.42 : -2.62);
        propGroup.scale.setScalar(1);
      }
      if (afterburnerLeft && afterburnerRight) {
        afterburnerLeft.position.set(-0.34, -0.10, 4.48);
        afterburnerRight.position.set(0.34, -0.10, 4.48);
        abBaseScale = 1;
        afterburnerLeft.scale.setScalar(abBaseScale);
        afterburnerRight.scale.setScalar(abBaseScale);
      }
    }

    airframe.visible = aircraftVisible && !hasCustomExterior;
    animatedEffectsGroup.visible = aircraftVisible && activeEffectsMode !== 'custom_upload';
    customExteriorGroup.visible = aircraftVisible && hasCustomExterior;
    exteriorOnlyGroup.visible = aircraftVisible && isExternalCameraView && !hasCustomExterior;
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
    if (retractGearGroup) {
      retractGearGroup.visible = controls.gearDown;
    }

    if (propGroup) {
      propGroup.rotation.z += state.engineRpmNorm * 62 * dt;
      const bladeOpacity = THREE.MathUtils.clamp(1 - (state.engineRpmNorm - 0.18) * 1.4, 0.16, 1.0);
      if (propBladeMat) propBladeMat.opacity = bladeOpacity;
      if (propTipMat) propTipMat.opacity = bladeOpacity;
      if (propBlurMesh) {
        const blurAlpha = 0.46 * THREE.MathUtils.clamp((state.engineRpmNorm - 0.2) * 2.0, 0, 1);
        propBlurMesh.visible = blurAlpha > 0.01;
        (propBlurMesh.material as THREE.MeshBasicMaterial).opacity = blurAlpha;
      }
    }

    if (afterburnerLeft && afterburnerRight) {
      if (isHeartOfGold) {
        const showPlume = state.engineRunning && controls.throttle > 0.06 && !controls.airbrake;
        afterburnerLeft.visible = showPlume;
        afterburnerRight.visible = showPlume;
        if (showPlume) {
          const pScale = 0.35 + controls.throttle * (state.afterburnerActive ? 1.45 : 0.85) + Math.random() * 0.15;
          afterburnerLeft.scale.set(0.75 + controls.throttle * 0.35, 0.75 + controls.throttle * 0.35, pScale);
          afterburnerRight.scale.set(0.75 + controls.throttle * 0.35, 0.75 + controls.throttle * 0.35, pScale);
        }
      } else {
        const showAb = state.afterburnerActive;
        afterburnerLeft.visible = showAb;
        afterburnerRight.visible = showAb;
        if (showAb) {
          const flicker = 0.85 + Math.random() * 0.35;
          afterburnerLeft.scale.set(abBaseScale, abBaseScale, abBaseScale * flicker);
          afterburnerRight.scale.set(abBaseScale, abBaseScale, abBaseScale * flicker);
        }
      }
    }

    // Animate Heart of Gold Improbability Core gyros, Nutrimatic tea steam & Marvin's gloom!
    if (isHeartOfGold) {
      improbClock += dt;
      const spinMult = state.afterburnerActive ? 6.0 : state.engineRunning ? 1.2 + controls.throttle * 3.0 : 0.18;
      if (improbGyroOuter) {
        improbGyroOuter.rotation.x += dt * 1.4 * spinMult;
        improbGyroOuter.rotation.y += dt * 0.9 * spinMult;
      }
      if (improbGyroInner) {
        improbGyroInner.rotation.y -= dt * 2.1 * spinMult;
        improbGyroInner.rotation.z += dt * 1.6 * spinMult;
      }
      improbCoreMat.color.setHex(
        state.afterburnerActive ? (Math.sin(improbClock * 18) > 0 ? 0xf0abfc : 0xfef08a) : 0xfef08a
      );
      for (let i = 0; i < improbGlowDiscs.length; i++) {
        improbGlowDiscs[i].color.setHex(state.afterburnerActive ? 0xf0abfc : 0x38bdf8);
        improbGlowDiscs[i].opacity = state.engineRunning ? 0.55 + Math.sin(improbClock * 5 + i) * 0.18 : 0.08;
      }
      for (let i = 0; i < teaSteamPuffs.length; i++) {
        const ph = (improbClock * 0.55 + i * 0.33) % 1;
        teaSteamPuffs[i].position.y = 0.085 + ph * 0.12;
        teaSteamPuffs[i].position.x = Math.sin(improbClock * 2.2 + i * 2.1) * 0.015;
        teaSteamPuffs[i].scale.setScalar(0.65 + ph * 1.0);
        (teaSteamPuffs[i].material as THREE.MeshBasicMaterial).opacity = (1 - ph) * 0.36;
      }
      if (marvinHeadPivot) {
        // Slow gloomy head droop + occasional resigned side-shake
        marvinHeadPivot.rotation.x = 0.24 + Math.sin(improbClock * 0.65) * 0.09;
        marvinHeadPivot.rotation.y = 0.26 + Math.sin(improbClock * 0.38) * 0.18;
        marvinHeadPivot.rotation.z = Math.sin(improbClock * 0.51) * 0.08;
      }
      const blink = (improbClock % 5.8) > 5.65;
      for (let i = 0; i < marvinEyeMats.length; i++) {
        marvinEyeMats[i].color.setHex(blink ? 0x064e3b : state.afterburnerActive ? 0xfbbf24 : 0x34d399);
      }
    }
  };

  const dispose = (): void => {
    const sharedTextures = new Set<THREE.Texture | null>([
      panelGrainTex,
      gripTex,
      leatherTex,
      carbonWeave.map,
      carbonWeave.bump,
      propBlurTex,
      livery.map,
      livery.bump,
      livery.roughness,
      instruments.panelTexture,
      instruments.hudTexture,
      instruments.mfdLeftTexture,
      instruments.mfdRightTexture
    ]);
    // Detach any user-supplied .glb exterior so switching planes does not destroy it
    while (customExteriorGroup.children.length > 0) {
      customExteriorGroup.remove(customExteriorGroup.children[0]);
    }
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
    setExternalCameraView,
    setEnvironmentMap,
    setCustomExteriorModel,
    updateVisuals,
    dispose
  };
}
