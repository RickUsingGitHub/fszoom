import * as THREE from 'three';
import { CelestialBody } from '../types';

export interface ImprobabilityEventUpdate {
  cameraShake: number;
  whaleImpactJustHappened: boolean;
  petuniaImpactJustHappened: boolean;
  whaleDiveJustStarted: boolean;
  speakRequest: {
    token: number;
    text: string;
    isPetunia: boolean;
    rate?: number;
    pitch?: number;
  } | null;
  bannerText: string | null;
}

type WhaleComedyPhase =
  | 'idle'
  | 'pre_beat'
  | 'whale_b1_speak'
  | 'whale_b1_pause'
  | 'whale_b2_speak'
  | 'whale_b2_pause'
  | 'whale_b3_speak'
  | 'whale_b3_pause'
  | 'whale_b4_dive'
  | 'whale_b4_impact_beat'
  | 'post_whale_beat'
  | 'petunia_speak'
  | 'petunia_impact_beat'
  | 'done';

interface DebrisParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  life: number;
  kind: 'mist' | 'blubber' | 'bone' | 'dust' | 'pot' | 'petal';
  baseScale: number;
  active: boolean;
}

function createWhaleCraterTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Radial scorched crater rim & outer dust ring
  const rimGrad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 240);
  rimGrad.addColorStop(0.0, 'rgba(56, 10, 12, 0.96)');
  rimGrad.addColorStop(0.32, 'rgba(136, 19, 25, 0.92)');
  rimGrad.addColorStop(0.56, 'rgba(42, 34, 30, 0.72)');
  rimGrad.addColorStop(0.78, 'rgba(65, 58, 52, 0.30)');
  rimGrad.addColorStop(1.0, 'rgba(40, 35, 30, 0.0)');
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.fill();

  // Vivid crimson & blubber-pink radial splatter streaks (graphic!)
  let s = 42019;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 42; i++) {
    const ang = rnd() * Math.PI * 2;
    const len = 80 + rnd() * 155;
    const width = 5 + rnd() * 18;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(251, 113, 133, 0.85)'
        : i % 2 === 0
        ? 'rgba(185, 28, 28, 0.92)'
        : 'rgba(127, 29, 29, 0.92)';
    ctx.beginPath();
    ctx.ellipse(len * 0.48, 0, len * 0.52, width * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Trailing droplets
    for (let d = 0; d < 2; d++) {
      ctx.beginPath();
      ctx.arc(len + 8 + rnd() * 26, (rnd() - 0.5) * 18, 3 + rnd() * 8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Dark crumpled whale silhouette impression + scattered ivory bone arcs
  ctx.fillStyle = 'rgba(51, 65, 85, 0.65)';
  ctx.beginPath();
  ctx.ellipse(cx - 10, cy + 4, 72, 28, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.88)';
  ctx.lineWidth = 4;
  for (let b = 0; b < 7; b++) {
    const bx = cx - 40 + b * 14;
    const by = cy + Math.sin(b * 1.4) * 18;
    ctx.beginPath();
    ctx.arc(bx, by, 14 + (b % 3) * 4, 0.2, Math.PI * 1.15);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPetuniaSplatTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = 64;
  const cy = 64;
  ctx.fillStyle = 'rgba(120, 53, 15, 0.82)';
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.fillStyle = i % 2 === 0 ? '#c2410c' : '#e879f9';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32, 14, 7, a, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Infinite Improbability Drive Signature Event:
 * Spawns a panicked ~15m 3D Sperm Whale & Bowl of Petunias tumbling from the sky
 * with comic thought bubbles, frantic tail flapping, a giant graphic crater/splat decal,
 * shockwave ring, and 140+ bouncing 3D blubber, bone, crimson mist, terracotta & petal particles!
 */
export class ImprobabilityEventManager {
  public readonly root = new THREE.Group();

  private readonly whaleGroup = new THREE.Group();
  private readonly whaleTailPivot = new THREE.Group();
  private readonly blowholeMist: THREE.Sprite;

  private readonly potGroup = new THREE.Group();

  private readonly shockwaveRing: THREE.Mesh;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;
  private shockwaveAge = -1;

  private readonly craterTex: THREE.CanvasTexture;
  private readonly petuniaSplatTex: THREE.CanvasTexture;
  private readonly craters: THREE.Mesh[] = [];

  private readonly debrisPool: DebrisParticle[] = [];
  private readonly debrisGroup = new THREE.Group();

  // Shared disposable geometries/materials for particles
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  // Active fall simulation & event-driven comedic beat state
  private active = false;
  private whaleLanded = false;
  private potLanded = false;
  private elapsed = 0;
  private impactScale = 1.0;
  private whalePos = new THREE.Vector3();
  private whaleGroundY = 0;
  private whaleDiveTarget = new THREE.Vector3();
  private whaleRightDir = new THREE.Vector3(1, 0, 0);
  private potPos = new THREE.Vector3();
  private potGroundY = 0;
  private potTarget = new THREE.Vector3();
  private phase: WhaleComedyPhase = 'idle';
  private phaseTimer = 0;
  private phaseSpoken = false;
  private speechTokenCounter = 0;
  private activeSpeechToken = 0;
  private cameraShake = 0;
  private currentBody: CelestialBody = 'earth';
  private impactPos = new THREE.Vector3();

  constructor() {
    this.root.name = 'improbability_whale_event';
    this.buildWhaleMesh();
    this.whaleGroup.visible = false;
    this.root.add(this.whaleGroup);

    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 64;
    mistCanvas.height = 64;
    const mctx = mistCanvas.getContext('2d')!;
    const mg = mctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    mg.addColorStop(0, 'rgba(240, 249, 255, 0.9)');
    mg.addColorStop(1, 'rgba(240, 249, 255, 0.0)');
    mctx.fillStyle = mg;
    mctx.fillRect(0, 0, 64, 64);
    const mistTex = new THREE.CanvasTexture(mistCanvas);
    this.blowholeMist = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.72, depthWrite: false })
    );
    this.blowholeMist.position.set(0, 2.2, -5.2);
    this.blowholeMist.scale.set(4.5, 4.5, 1);
    this.whaleGroup.add(this.blowholeMist);

    this.buildPetuniaPotMesh();
    this.potGroup.visible = false;
    this.root.add(this.potGroup);

    // Expanding shockwave ring
    const ringGeo = new THREE.RingGeometry(4.5, 6.2, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0xfca5a5,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.shockwaveRing = new THREE.Mesh(ringGeo, this.shockwaveMat);
    this.shockwaveRing.visible = false;
    this.root.add(this.shockwaveRing);

    this.craterTex = createWhaleCraterTexture();
    this.petuniaSplatTex = createPetuniaSplatTexture();

    this.buildDebrisPool();
    this.root.add(this.debrisGroup);
  }

  private buildWhaleMesh(): void {
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.08 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.55, metalness: 0.04 });
    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x090d16 });

    // Classic huge squared-off sperm whale head (~7m long, boxy prow!)
    const head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.6, 6.8), skinMat);
    head.position.set(0, 0.2, -3.1);
    const headBrow = new THREE.Mesh(new THREE.SphereGeometry(1.85, 16, 14), skinMat);
    headBrow.scale.set(0.95, 0.96, 1.45);
    headBrow.position.set(0, 0.2, -5.8);

    // Underslung lighter narrow lower jaw
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 5.2), bellyMat);
    jaw.position.set(0, -1.6, -2.5);
    jaw.rotation.x = 0.14;

    // Tapered body & tailstock
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.05, 5.6, 18), skinMat);
    torso.rotation.x = Math.PI / 2;
    torso.position.set(0, 0.05, 2.5);

    const belly = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 0.78, 5.0, 14), bellyMat);
    belly.rotation.x = Math.PI / 2;
    belly.position.set(0, -0.58, 2.2);

    // Dorsal ridge humps
    for (let i = 0; i < 4; i++) {
      const bump = new THREE.Mesh(new THREE.SphereGeometry(0.42 - i * 0.05, 10, 8), skinMat);
      bump.scale.set(0.7, 0.65, 1.4);
      bump.position.set(0, 1.65 - i * 0.18, 1.5 + i * 1.15);
      this.whaleGroup.add(bump);
    }

    // Left & right pectoral flippers
    for (const side of [-1, 1]) {
      const flipper = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.28, 1.35), skinMat);
      flipper.position.set(side * 2.4, -0.85, -0.2);
      flipper.rotation.z = side * -0.42;
      flipper.rotation.y = side * -0.28;
      this.whaleGroup.add(flipper);

      // Comically panicked bulging wide-open eyes!
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), eyeWhiteMat);
      eye.position.set(side * 1.72, -0.15, -2.2);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), pupilMat);
      pupil.position.set(side * 2.02, -0.15, -2.35);
      this.whaleGroup.add(eye, pupil);
    }

    // Articulated tailstock + flapping wide flukes
    this.whaleTailPivot.position.set(0, 0, 5.2);
    const peduncle = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.42, 3.2, 14), skinMat);
    peduncle.rotation.x = Math.PI / 2;
    peduncle.position.set(0, 0, 1.5);
    const flukeL = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.22, 1.6), skinMat);
    flukeL.position.set(-1.55, 0, 3.0);
    flukeL.rotation.y = 0.28;
    const flukeR = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.22, 1.6), skinMat);
    flukeR.position.set(1.55, 0, 3.0);
    flukeR.rotation.y = -0.28;
    this.whaleTailPivot.add(peduncle, flukeL, flukeR);

    this.whaleGroup.add(head, headBrow, jaw, torso, belly, this.whaleTailPivot);
    this.whaleGroup.scale.setScalar(1.65);
  }

  private buildPetuniaPotMesh(): void {
    const potMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.68, metalness: 0.05 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.65 });
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xd946ef, roughness: 0.42 });
    const centerMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.72, 1.65, 18), potMat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.14, 10, 20), potMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.78;
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.06, 0.14, 16), soilMat);
    soil.position.y = 0.72;
    this.potGroup.add(pot, rim, soil);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), leafMat);
      leaf.scale.set(1.4, 0.35, 0.8);
      leaf.position.set(Math.cos(a) * 0.58, 0.92, Math.sin(a) * 0.58);
      leaf.rotation.y = -a;
      this.potGroup.add(leaf);
    }

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const petal = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.42, 6), petalMat);
      petal.rotation.x = Math.PI;
      petal.position.set(Math.cos(a) * 0.44, 1.24 + (i % 2) * 0.14, Math.sin(a) * 0.44);
      const bud = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), centerMat);
      bud.position.set(Math.cos(a) * 0.44, 1.38 + (i % 2) * 0.14, Math.sin(a) * 0.44);
      this.potGroup.add(petal, bud);
    }
    this.potGroup.scale.setScalar(1.35);
  }

  private buildDebrisPool(): void {
    const sphereGeo = new THREE.SphereGeometry(1, 8, 6);
    const boxGeo = new THREE.BoxGeometry(1, 0.65, 1.25);
    const boneGeo = new THREE.CylinderGeometry(0.22, 0.28, 2.2, 6);
    const shardGeo = new THREE.ConeGeometry(0.55, 1.1, 4);
    const petalGeo = new THREE.PlaneGeometry(1.1, 1.1);
    this.sharedGeos.push(sphereGeo, boxGeo, boneGeo, shardGeo, petalGeo);

    const mistMat = new THREE.MeshBasicMaterial({ color: 0xb91c1c, transparent: true, opacity: 0.85, depthWrite: false });
    const mistBrightMat = new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.8, depthWrite: false });
    const blubberMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.28 });
    const meatMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.35 });
    const fatMat = new THREE.MeshStandardMaterial({ color: 0xfda4af, roughness: 0.32 });
    const boneMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.52 });
    const dustMat = new THREE.MeshBasicMaterial({ color: 0xd6d3d1, transparent: true, opacity: 0.68, depthWrite: false });
    const potMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.72 });
    const petalMat = new THREE.MeshBasicMaterial({ color: 0xe879f9, side: THREE.DoubleSide });
    this.sharedMats.push(mistMat, mistBrightMat, blubberMat, meatMat, fatMat, boneMat, dustMat, potMat, petalMat);

    const addGroup = (
      count: number,
      geo: THREE.BufferGeometry,
      mats: THREE.Material[],
      kind: DebrisParticle['kind']
    ) => {
      for (let i = 0; i < count; i++) {
        const mat = mats[i % mats.length].clone();
        this.sharedMats.push(mat);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.visible = false;
        this.debrisGroup.add(mesh);
        this.debrisPool.push({
          mesh,
          vel: new THREE.Vector3(),
          rotVel: new THREE.Vector3(),
          age: 0,
          life: 1,
          kind,
          baseScale: 1,
          active: false
        });
      }
    };

    // 140 graphic whale impact particles + 32 terracotta pot & petunia petal shards!
    addGroup(48, sphereGeo, [mistMat, mistBrightMat], 'mist');
    addGroup(46, boxGeo, [blubberMat, meatMat, fatMat], 'blubber');
    addGroup(18, boneGeo, [boneMat], 'bone');
    addGroup(28, sphereGeo, [dustMat], 'dust');
    addGroup(18, shardGeo, [potMat], 'pot');
    addGroup(14, petalGeo, [petalMat], 'petal');
  }

  public triggerWhaleAndPetunias(
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipVel: THREE.Vector3,
    body: CelestialBody,
    sampleGroundY: (x: number, z: number) => number
  ): void {
    this.currentBody = body;
    const shipSpeedH = Math.hypot(shipVel.x, shipVel.z);
    const fwd = new THREE.Vector3();
    if (shipSpeedH > 4.0) {
      fwd.set(shipVel.x, 0, shipVel.z).normalize();
    } else {
      fwd.set(0, 0, -1).applyQuaternion(shipQuat);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
      fwd.normalize();
    }
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    this.whaleRightDir.copy(right);

    // Spawn whale high up in the upper-front sky (clearly visible far ahead of the bow!)
    const spawnLeadM = THREE.MathUtils.clamp(360 + shipSpeedH * 0.75, 360, 720);
    const spawnX = shipPos.x + fwd.x * spawnLeadM;
    const spawnZ = shipPos.z + fwd.z * spawnLeadM;
    const impactGroundY = sampleGroundY(spawnX, spawnZ);
    const spawnY = Math.max(shipPos.y + 340, impactGroundY + 580);

    this.impactScale = THREE.MathUtils.clamp(spawnLeadM / 280, 1.0, 2.5);
    this.whalePos.set(spawnX, spawnY, spawnZ);
    this.whaleGroundY = impactGroundY;
    this.whaleDiveTarget.set(spawnX, impactGroundY, spawnZ);

    // Bowl of Petunias trails higher and slightly right of the Whale
    const potSpawnX = spawnX + right.x * 16;
    const potSpawnZ = spawnZ + right.z * 16;
    this.potGroundY = sampleGroundY(potSpawnX, potSpawnZ);
    this.potPos.set(potSpawnX, Math.max(spawnY + 45, this.potGroundY + 145), potSpawnZ);
    this.potTarget.set(potSpawnX, this.potGroundY, potSpawnZ);

    this.active = true;
    this.whaleLanded = false;
    this.potLanded = false;
    this.elapsed = 0;
    this.speechTokenCounter++;
    this.activeSpeechToken = 0;
    this.phase = 'pre_beat';
    this.phaseTimer = 0.22;
    this.phaseSpoken = false;

    this.whaleGroup.position.copy(this.whalePos);
    this.whaleGroup.rotation.set(0.15, Math.atan2(fwd.x, fwd.z), 0.1);
    this.whaleGroup.visible = true;

    this.potGroup.position.copy(this.potPos);
    this.potGroup.visible = true;
  }

  public notifySpeechFinished(token: number): void {
    if (!this.active || token !== this.activeSpeechToken) return;
    this.activeSpeechToken = 0;
    switch (this.phase) {
      case 'whale_b1_speak':
        this.phase = 'whale_b1_pause';
        this.phaseTimer = 0.35;
        break;
      case 'whale_b2_speak':
        this.phase = 'whale_b2_pause';
        this.phaseTimer = 0.42;
        break;
      case 'whale_b3_speak':
        this.phase = 'whale_b3_pause';
        this.phaseTimer = 0.34;
        break;
      case 'whale_b4_dive':
        this.phase = 'whale_b4_impact_beat';
        this.phaseTimer = 0.11;
        break;
      case 'petunia_speak':
        this.phase = 'petunia_impact_beat';
        this.phaseTimer = 0.16;
        break;
      default:
        break;
    }
  }

  private spawnCraterDecal(x: number, y: number, z: number, radius: number, isPetunia: boolean): void {
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: isPetunia ? this.petuniaSplatTex : this.craterTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const decal = new THREE.Mesh(geo, mat);
    decal.position.set(x, y + 0.6, z);
    decal.rotation.y = Math.random() * Math.PI * 2;
    this.root.add(decal);
    this.craters.push(decal);

    // Keep at most 4 decals (oldest removed & disposed) so memory stays tiny
    while (this.craters.length > 4) {
      const old = this.craters.shift()!;
      this.root.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
  }

  private emitParticles(
    origin: THREE.Vector3,
    kind: DebrisParticle['kind'],
    count: number,
    speedMin: number,
    speedMax: number,
    upMin: number,
    upMax: number,
    scaleMin: number,
    scaleMax: number,
    lifeMin: number,
    lifeMax: number,
    oceanSplash = false
  ): void {
    let emitted = 0;
    for (let i = 0; i < this.debrisPool.length && emitted < count; i++) {
      const p = this.debrisPool[i];
      if (p.active || p.kind !== kind) continue;
      p.active = true;
      p.age = 0;
      p.life = lifeMin + Math.random() * (lifeMax - lifeMin);
      p.baseScale = scaleMin + Math.random() * (scaleMax - scaleMin);
      p.mesh.position.set(
        origin.x + (Math.random() - 0.5) * (kind === 'pot' || kind === 'petal' ? 1.5 : 8),
        origin.y + 1.2 + Math.random() * 2.5,
        origin.z + (Math.random() - 0.5) * (kind === 'pot' || kind === 'petal' ? 1.5 : 8)
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      p.vel.set(Math.cos(ang) * spd, upMin + Math.random() * (upMax - upMin), Math.sin(ang) * spd);
      p.rotVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
      p.mesh.scale.setScalar(p.baseScale);
      if (kind === 'dust' && oceanSplash) {
        (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(0xe0f2fe);
      } else if (kind === 'dust') {
        (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(
          this.currentBody === 'mars' ? 0xd97742 : this.currentBody === 'titan' ? 0xf59e0b : 0xd6d3d1
        );
      }
      p.mesh.visible = true;
      emitted++;
    }
  }

  private impactWhale(): void {
    this.whaleLanded = true;
    this.whaleGroup.visible = false;
    this.impactPos.copy(this.whalePos);
    this.impactPos.y = this.whaleGroundY;

    const s = this.impactScale;
    const nearOcean = this.currentBody === 'earth' && this.whaleGroundY <= 2.5;
    this.spawnCraterDecal(this.whalePos.x, this.whaleGroundY, this.whalePos.z, 19 * s, false);

    // Expanding ground shockwave ring (strictly above terrain!)
    this.shockwaveRing.position.set(this.whalePos.x, this.whaleGroundY + 1.2, this.whalePos.z);
    this.shockwaveRing.scale.setScalar(s);
    this.shockwaveMat.color.setHex(nearOcean ? 0xbae6fd : 0xfca5a5);
    this.shockwaveMat.opacity = 0.88;
    this.shockwaveRing.visible = true;
    this.shockwaveAge = 0;

    // Dramatic graphic gore, blubber chunks, ivory bones & dust/ocean splash fountain!
    this.emitParticles(this.impactPos, 'mist', 48, 4 * s, 24 * s, 14 * s, 42 * s, 2.2 * s, 5.2 * s, 1.8, 3.6, nearOcean);
    this.emitParticles(this.impactPos, 'blubber', 46, 8 * s, 34 * s, 18 * s, 48 * s, 0.8 * s, 2.4 * s, 3.2, 6.2, nearOcean);
    this.emitParticles(this.impactPos, 'bone', 18, 6 * s, 26 * s, 16 * s, 42 * s, 0.9 * s, 1.7 * s, 3.8, 6.5, nearOcean);
    this.emitParticles(this.impactPos, 'dust', 28, 6 * s, 28 * s, 12 * s, 34 * s, 3.2 * s, 7.5 * s, 2.6, 5.4, nearOcean);

    this.cameraShake = 1.0;
  }

  private impactPetunias(): void {
    const s = this.impactScale;
    this.potLanded = true;
    this.potGroup.visible = false;
    const pImpact = new THREE.Vector3(this.potPos.x, this.potGroundY, this.potPos.z);
    this.spawnCraterDecal(pImpact.x, pImpact.y, pImpact.z, 4.2 * s, true);
    this.emitParticles(pImpact, 'pot', 18, 4 * s, 14 * s, 8 * s, 22 * s, 0.45 * s, 0.95 * s, 2.8, 4.8);
    this.emitParticles(pImpact, 'petal', 14, 2 * s, 10 * s, 5 * s, 16 * s, 0.55 * s, 1.1 * s, 4.2, 7.5);
  }

  private issueSpeak(
    out: ImprobabilityEventUpdate,
    text: string,
    isPetunia: boolean,
    rate: number,
    pitch: number,
    bannerText?: string
  ): void {
    this.phaseSpoken = true;
    const token = ++this.speechTokenCounter;
    this.activeSpeechToken = token;
    out.speakRequest = { token, text, isPetunia, rate, pitch };
    if (bannerText) out.bannerText = bannerText;
  }

  public update(
    dt: number,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipVel: THREE.Vector3,
    sampleGroundY: (x: number, z: number) => number
  ): ImprobabilityEventUpdate {
    const out: ImprobabilityEventUpdate = {
      cameraShake: 0,
      whaleImpactJustHappened: false,
      petuniaImpactJustHappened: false,
      whaleDiveJustStarted: false,
      speakRequest: null,
      bannerText: null
    };

    const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);

    if (this.active) {
      this.elapsed += clampedDt;

      // Compute ship horizontal forward/right basis for smooth windshield framing
      const shipSpeedH = Math.hypot(shipVel.x, shipVel.z);
      const fwd = new THREE.Vector3();
      if (shipSpeedH > 4.0) {
        fwd.set(shipVel.x, 0, shipVel.z).normalize();
      } else {
        fwd.set(0, 0, -1).applyQuaternion(shipQuat);
        fwd.y = 0;
        if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
        fwd.normalize();
      }
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      this.whaleRightDir.copy(right);

      const shipGroundY = sampleGroundY(shipPos.x, shipPos.z);
      const shipAgl = Math.max(75, shipPos.y - shipGroundY);
      const leadM = THREE.MathUtils.clamp(Math.max(360, shipAgl * 3.1), 360, 1150);

      // Advance event-driven comedic beat state machine
      switch (this.phase) {
        case 'pre_beat':
          this.phaseTimer -= clampedDt;
          if (this.phaseTimer <= 0) {
            this.phase = 'whale_b1_speak';
            this.phaseSpoken = false;
          }
          break;
        case 'whale_b1_speak':
          if (!this.phaseSpoken) {
            this.issueSpeak(
              out,
              "Ah! What's happening? Who am I?",
              false,
              1.14,
              1.12,
              "🐋 Whale: \"Ah! What's happening? Who am I?\""
            );
          }
          break;
        case 'whale_b1_pause':
          this.phaseTimer -= clampedDt;
          if (this.phaseTimer <= 0) {
            this.phase = 'whale_b2_speak';
            this.phaseSpoken = false;
          }
          break;
        case 'whale_b2_speak':
          if (!this.phaseSpoken) {
            this.issueSpeak(
              out,
              "Whoa! What's that rushing sound? Let's call it... wind!",
              false,
              1.14,
              1.10,
              "🐋 Whale: \"Whoa! What's that rushing sound? Let's call it... wind!\""
            );
          }
          break;
        case 'whale_b2_pause':
          this.phaseTimer -= clampedDt;
          if (this.phaseTimer <= 0) {
            this.phase = 'whale_b3_speak';
            this.phaseSpoken = false;
          }
          break;
        case 'whale_b3_speak':
          if (!this.phaseSpoken) {
            this.issueSpeak(
              out,
              'Ooh! A big round thing! Ground! I wonder if it will be friends with me?',
              false,
              1.12,
              1.12,
              '🐋 Whale: "Ooh! A big round thing! Ground! I wonder if it will be friends with me?"'
            );
          }
          break;
        case 'whale_b3_pause':
          this.phaseTimer -= clampedDt;
          if (this.phaseTimer <= 0) {
            // Lock horizontal impact target ahead of the ship and begin the Beat 4 plunge!
            const predX = shipPos.x + shipVel.x * 1.3;
            const predZ = shipPos.z + shipVel.z * 1.3;
            const impactLeadM = THREE.MathUtils.clamp(Math.max(360, shipAgl * 3.1), 360, 1150);
            const targetX = predX + fwd.x * impactLeadM;
            const targetZ = predZ + fwd.z * impactLeadM;
            const targetGroundY = sampleGroundY(targetX, targetZ);
            this.whaleDiveTarget.set(targetX, targetGroundY, targetZ);
            this.impactScale = THREE.MathUtils.clamp(impactLeadM / 280, 1.0, 2.5);
            this.phase = 'whale_b4_dive';
            this.phaseSpoken = false;
            out.whaleDiveJustStarted = true;
          }
          break;
        case 'whale_b4_dive':
          if (!this.phaseSpoken) {
            this.issueSpeak(
              out,
              'Hello ground!',
              false,
              1.18,
              1.18,
              '🐋 Whale: "Hello ground!"'
            );
          }
          break;
        case 'whale_b4_impact_beat':
          this.phaseTimer -= clampedDt;
          break;
        case 'post_whale_beat':
          this.phaseTimer -= clampedDt;
          if (this.phaseTimer <= 0) {
            this.phase = 'petunia_speak';
            this.phaseSpoken = false;
          }
          break;
        case 'petunia_speak':
          if (!this.phaseSpoken) {
            this.issueSpeak(
              out,
              'Oh no, not again.',
              true,
              0.98,
              0.88,
              '🪴 Bowl of Petunias: "Oh no, not again."'
            );
          }
          break;
        case 'petunia_impact_beat':
          this.phaseTimer -= clampedDt;
          break;
        default:
          break;
      }

      // Sync Whale 3D physics to the active comedic phase
      if (!this.whaleLanded) {
        if (this.phase === 'whale_b4_dive') {
          const hxAlpha = 1 - Math.exp(-clampedDt * 3.2);
          this.whalePos.x += (this.whaleDiveTarget.x - this.whalePos.x) * hxAlpha;
          this.whalePos.z += (this.whaleDiveTarget.z - this.whalePos.z) * hxAlpha;
          this.whaleGroundY = sampleGroundY(this.whalePos.x, this.whalePos.z);

          // Dive aggressively toward 26m AGL, never splatting until "Hello ground!" finishes!
          const diveFloorY = this.whaleGroundY + 26;
          const distAbove = this.whalePos.y - diveFloorY;
          if (distAbove > 0) {
            const diveAlpha = 1 - Math.exp(-clampedDt * 2.6);
            this.whalePos.y = Math.max(this.whaleGroundY + 24, this.whalePos.y - distAbove * diveAlpha);
          }
        } else if (this.phase === 'whale_b4_impact_beat') {
          const hxAlpha = 1 - Math.exp(-clampedDt * 5.0);
          this.whalePos.x += (this.whaleDiveTarget.x - this.whalePos.x) * hxAlpha;
          this.whalePos.z += (this.whaleDiveTarget.z - this.whalePos.z) * hxAlpha;
          this.whaleGroundY = sampleGroundY(this.whalePos.x, this.whalePos.z);

          if (this.phaseTimer <= 0) {
            this.whalePos.y -= 280 * clampedDt;
          } else {
            this.whalePos.y = Math.max(this.whaleGroundY + 10, this.whalePos.y - 60 * clampedDt);
          }
        } else {
          // Staging descent during Beats 1–3: frame cleanly ahead of the windshield & never dip below 135m AGL
          const stageX = shipPos.x + fwd.x * leadM;
          const stageZ = shipPos.z + fwd.z * leadM;
          const hxAlpha = 1 - Math.exp(-clampedDt * 1.6);
          this.whalePos.x += (stageX - this.whalePos.x) * hxAlpha;
          this.whalePos.z += (stageZ - this.whalePos.z) * hxAlpha;
          this.whaleGroundY = sampleGroundY(this.whalePos.x, this.whalePos.z);

          const stageTargetY = this.whaleGroundY + 175;
          const diffY = this.whalePos.y - stageTargetY;
          if (diffY > 0) {
            const yAlpha = 1 - Math.exp(-clampedDt * 0.58);
            this.whalePos.y -= Math.max(8 * clampedDt, diffY * yAlpha);
          }
          this.whalePos.y = Math.max(this.whaleGroundY + 135, this.whalePos.y);
        }

        // Frantic tail flapping & comical tumbling!
        const panicSpin = this.phase === 'whale_b4_dive' || this.phase === 'whale_b4_impact_beat' ? 2.4 : 1.15;
        this.whaleGroup.position.copy(this.whalePos);
        this.whaleGroup.rotation.x += clampedDt * panicSpin;
        this.whaleGroup.rotation.z = Math.sin(this.elapsed * 3.1) * 0.48;
        this.whaleTailPivot.rotation.x = Math.sin(this.elapsed * 14.0) * 0.52;
        this.blowholeMist.scale.setScalar(3.5 + Math.sin(this.elapsed * 8.0) * 1.4);

        if (this.phase === 'whale_b4_impact_beat' && this.phaseTimer <= 0 && this.whalePos.y <= this.whaleGroundY + 1.8) {
          this.whalePos.y = this.whaleGroundY + 1.8;
          this.impactWhale();
          out.whaleImpactJustHappened = true;
          this.potTarget.set(
            this.impactPos.x + this.whaleRightDir.x * 18,
            this.whaleGroundY,
            this.impactPos.z + this.whaleRightDir.z * 18
          );
          this.phase = 'post_whale_beat';
          this.phaseTimer = 0.68;
          this.phaseSpoken = false;
        }
      }

      // Sync Bowl of Petunias trajectory to the comedic beat
      if (!this.potLanded) {
        if (!this.whaleLanded) {
          const potDesiredX = this.whalePos.x + this.whaleRightDir.x * 16;
          const potDesiredZ = this.whalePos.z + this.whaleRightDir.z * 16;
          const pAlpha = 1 - Math.exp(-clampedDt * 2.2);
          this.potPos.x += (potDesiredX - this.potPos.x) * pAlpha;
          this.potPos.z += (potDesiredZ - this.potPos.z) * pAlpha;
          this.potGroundY = sampleGroundY(this.potPos.x, this.potPos.z);
          const minPotY = Math.max(this.whalePos.y + 45, this.potGroundY + 145);
          this.potPos.y += (minPotY - this.potPos.y) * (1 - Math.exp(-clampedDt * 1.8));
          this.potPos.y = Math.max(minPotY - 4, this.potPos.y);
        } else if (this.phase === 'post_whale_beat') {
          const pAlpha = 1 - Math.exp(-clampedDt * 2.8);
          this.potPos.x += (this.potTarget.x - this.potPos.x) * pAlpha;
          this.potPos.z += (this.potTarget.z - this.potPos.z) * pAlpha;
          this.potGroundY = sampleGroundY(this.potPos.x, this.potPos.z);
          const beatAlt = this.potGroundY + 95;
          this.potPos.y += (beatAlt - this.potPos.y) * (1 - Math.exp(-clampedDt * 2.2));
        } else if (this.phase === 'petunia_speak') {
          const pAlpha = 1 - Math.exp(-clampedDt * 3.5);
          this.potPos.x += (this.potTarget.x - this.potPos.x) * pAlpha;
          this.potPos.z += (this.potTarget.z - this.potPos.z) * pAlpha;
          this.potGroundY = sampleGroundY(this.potPos.x, this.potPos.z);
          const holdY = this.potGroundY + 16;
          const distAbove = this.potPos.y - holdY;
          if (distAbove > 0) {
            this.potPos.y = Math.max(
              this.potGroundY + 14,
              this.potPos.y - distAbove * (1 - Math.exp(-clampedDt * 2.6))
            );
          }
        } else if (this.phase === 'petunia_impact_beat') {
          const pAlpha = 1 - Math.exp(-clampedDt * 4.5);
          this.potPos.x += (this.potTarget.x - this.potPos.x) * pAlpha;
          this.potPos.z += (this.potTarget.z - this.potPos.z) * pAlpha;
          this.potGroundY = sampleGroundY(this.potPos.x, this.potPos.z);
          if (this.phaseTimer <= 0) {
            this.potPos.y -= 150 * clampedDt;
          } else {
            this.potPos.y = Math.max(this.potGroundY + 6, this.potPos.y - 35 * clampedDt);
          }
        }

        this.potGroup.position.copy(this.potPos);
        this.potGroup.rotation.x += clampedDt * 3.8;
        this.potGroup.rotation.z += clampedDt * 2.7;

        if (this.phase === 'petunia_impact_beat' && this.phaseTimer <= 0 && this.potPos.y <= this.potGroundY + 0.9) {
          this.potPos.y = this.potGroundY + 0.9;
          this.impactPetunias();
          out.petuniaImpactJustHappened = true;
          this.phase = 'done';
        }
      }

      if (this.whaleLanded && this.potLanded) {
        this.active = false;
      }
    }

    // Shockwave expansion
    if (this.shockwaveAge >= 0) {
      this.shockwaveAge += clampedDt;
      const u = this.shockwaveAge / 1.8;
      if (u >= 1) {
        this.shockwaveAge = -1;
        this.shockwaveRing.visible = false;
      } else {
        this.shockwaveRing.scale.setScalar(this.impactScale * (1 + u * 20));
        this.shockwaveMat.opacity = (1 - u) * (1 - u) * 0.85;
      }
    }

    // Update graphic debris particles (gravity + ground bounce + fade)
    const pGrav = this.currentBody === 'moon' || this.currentBody === 'enceladus' || this.currentBody === 'europa' ? 9.5 : 22.0;
    for (let i = 0; i < this.debrisPool.length; i++) {
      const p = this.debrisPool[i];
      if (!p.active) continue;
      p.age += clampedDt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const u = p.age / p.life;
      if (p.kind === 'petal') {
        p.vel.y = Math.max(-4.5, p.vel.y - 4.2 * clampedDt);
        p.vel.x += Math.sin(p.age * 5.0 + i) * 3.0 * clampedDt;
      } else if (p.kind === 'mist' || p.kind === 'dust') {
        p.vel.y -= pGrav * 0.35 * clampedDt;
        p.vel.multiplyScalar(Math.exp(-clampedDt * 0.9));
        p.mesh.scale.setScalar(p.baseScale * (1 + u * 1.45));
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - u) * (p.kind === 'mist' ? 0.85 : 0.65);
      } else {
        p.vel.y -= pGrav * clampedDt;
      }
      p.mesh.position.addScaledVector(p.vel, clampedDt);
      p.mesh.rotation.x += p.rotVel.x * clampedDt;
      p.mesh.rotation.y += p.rotVel.y * clampedDt;
      p.mesh.rotation.z += p.rotVel.z * clampedDt;

      // Strict anti-underground floor for EVERY debris particle (solid bounce, mist/dust/petals stay above!)
      const pGround = sampleGroundY(p.mesh.position.x, p.mesh.position.z);
      if (p.mesh.position.y < pGround + 0.45) {
        p.mesh.position.y = pGround + 0.45;
        if (p.kind === 'blubber' || p.kind === 'bone' || p.kind === 'pot') {
          p.vel.y = Math.abs(p.vel.y) * 0.28;
          p.vel.x *= 0.55;
          p.vel.z *= 0.55;
          p.rotVel.multiplyScalar(0.5);
        } else {
          p.vel.y = Math.max(0, p.vel.y);
        }
      }
    }

    if (this.cameraShake > 0.005) {
      out.cameraShake = this.cameraShake;
      this.cameraShake = Math.max(0, this.cameraShake - clampedDt * 0.82);
    }

    return out;
  }

  public clear(): void {
    this.active = false;
    this.whaleLanded = false;
    this.potLanded = false;
    this.speechTokenCounter++;
    this.activeSpeechToken = 0;
    this.phase = 'idle';
    this.phaseTimer = 0;
    this.phaseSpoken = false;
    this.whaleGroup.visible = false;
    this.potGroup.visible = false;
    this.shockwaveRing.visible = false;
    this.shockwaveAge = -1;
    this.cameraShake = 0;

    for (let i = 0; i < this.debrisPool.length; i++) {
      this.debrisPool[i].active = false;
      this.debrisPool[i].mesh.visible = false;
    }
    while (this.craters.length > 0) {
      const old = this.craters.pop()!;
      this.root.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
  }

  public dispose(): void {
    this.clear();
    this.craterTex.dispose();
    this.petuniaSplatTex.dispose();
    this.shockwaveRing.geometry.dispose();
    this.shockwaveMat.dispose();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
  }
}
