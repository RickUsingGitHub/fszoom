import * as THREE from 'three';
import { CelestialBody } from '../types';

export interface ImprobabilityEventUpdate {
  cameraShake: number;
  whaleImpactJustHappened: boolean;
  petuniaImpactJustHappened: boolean;
  whaleSpokenLine: string | null;
  petuniaSpokenLine: string | null;
}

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

const WHALE_THOUGHT_SCHEDULE: Array<{ frac: number; bubble: string; spoken: string }> = [
  {
    frac: 0.03,
    bubble: "Ah...! What's happening?!\nWho am I?",
    spoken: "Ah! What's happening? Who am I?"
  },
  {
    frac: 0.24,
    bubble: "Whoa! Rushing air!\nLet's call it... WIND!",
    spoken: "Whoa! What's that rushing sound? Let's call it... wind!"
  },
  {
    frac: 0.63,
    bubble: 'Ooh! A big round thing!\nGROUND! Will it be friends?',
    spoken: 'Ooh, a big round thing! Ground! I wonder if it will be friends with me?'
  },
  {
    frac: 0.90,
    bubble: 'HELLO GROUND!!',
    spoken: 'Hello ground!'
  }
];

function createThoughtBubbleCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, tex };
}

function drawThoughtBubble(
  ctx: CanvasRenderingContext2D,
  tex: THREE.CanvasTexture,
  text: string,
  accent = '#0ea5e9',
  bg = 'rgba(248, 250, 252, 0.96)',
  fg = '#0f172a'
): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Cloud-pill comic bubble
  ctx.fillStyle = bg;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(16, 12, W - 32, H - 56, 46);
  ctx.fill();
  ctx.stroke();

  // Thought tail dots
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(W * 0.44, H - 30, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W * 0.40, H - 10, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.font = 'bold 28px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = text.split('\n');
  const startY = lines.length === 1 ? (H - 36) / 2 : (H - 36) / 2 - 19;
  lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, startY + i * 38, W - 72);
  });
  tex.needsUpdate = true;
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
  private readonly whaleBubble: THREE.Sprite;
  private readonly whaleBubbleCtx: CanvasRenderingContext2D;
  private readonly whaleBubbleTex: THREE.CanvasTexture;
  private readonly blowholeMist: THREE.Sprite;

  private readonly potGroup = new THREE.Group();
  private readonly potBubble: THREE.Sprite;
  private readonly potBubbleTex: THREE.CanvasTexture;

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

  // Active fall simulation state
  private active = false;
  private whaleLanded = false;
  private potLanded = false;
  private elapsed = 0;
  private plannedFallSec = 11.5;
  private impactScale = 1.0;
  private gEff = 14.0;
  private whalePos = new THREE.Vector3();
  private whaleVel = new THREE.Vector3();
  private whaleGroundY = 0;
  private potPos = new THREE.Vector3();
  private potVel = new THREE.Vector3();
  private potGroundY = 0;
  private whaleThoughtIdx = -1;
  private potSpoke = false;
  private cameraShake = 0;
  private currentBody: CelestialBody = 'earth';
  private impactPos = new THREE.Vector3();

  constructor() {
    this.root.name = 'improbability_whale_event';
    this.buildWhaleMesh();
    this.whaleGroup.visible = false;
    this.root.add(this.whaleGroup);

    const wBub = createThoughtBubbleCanvas();
    this.whaleBubbleCtx = wBub.ctx;
    this.whaleBubbleTex = wBub.tex;
    this.whaleBubble = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.whaleBubbleTex,
        transparent: true,
        depthWrite: false
      })
    );
    this.whaleBubble.scale.set(22, 8.25, 1);
    this.whaleBubble.visible = false;
    this.root.add(this.whaleBubble);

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

    const pBub = createThoughtBubbleCanvas();
    this.potBubbleTex = pBub.tex;
    drawThoughtBubble(pBub.ctx, pBub.tex, 'Oh no, not again.', '#d946ef', 'rgba(253,244,255,0.96)', '#4a044e');
    this.potBubble = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.potBubbleTex,
        transparent: true,
        depthWrite: false
      })
    );
    this.potBubble.scale.set(14, 5.25, 1);
    this.potBubble.visible = false;
    this.root.add(this.potBubble);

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
    this.whaleGroup.scale.setScalar(1.35);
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
  ): number {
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

    const isLowG = body === 'moon' || body === 'enceladus' || body === 'europa';
    const T = isLowG ? 12.2 : 11.5;
    this.plannedFallSec = T;

    // Predict where the Heart of Gold will be at impact time t = T at its normal unchanged speed/heading!
    const predShipX = shipPos.x + shipVel.x * T;
    const predShipZ = shipPos.z + shipVel.z * T;
    const predShipY = shipPos.y + THREE.MathUtils.clamp(shipVel.y, -15, 15) * T;

    // Spawn whale visibly well out in front of the bow at t = 0 (never on or under the nose!)
    const spawnLeadM = THREE.MathUtils.clamp(160 + shipSpeedH * 0.55, 160, 420);

    // Two-pass ground & clear forward downward viewing angle lead so impact happens dead ahead in panoramic view!
    const g0 = sampleGroundY(predShipX + fwd.x * 260, predShipZ + fwd.z * 260);
    const predAgl = Math.max(75, predShipY - g0);
    const impactLeadM = Math.max(spawnLeadM + 80, THREE.MathUtils.clamp(predAgl * 3.3, 240, 1100));
    const impactX = predShipX + fwd.x * impactLeadM;
    const impactZ = predShipZ + fwd.z * impactLeadM;
    const impactGroundY = sampleGroundY(impactX, impactZ);
    this.impactScale = THREE.MathUtils.clamp(impactLeadM / 280, 1.0, 2.5);

    const spawnX = shipPos.x + fwd.x * spawnLeadM;
    const spawnZ = shipPos.z + fwd.z * spawnLeadM;
    const spawnY = Math.max(shipPos.y + 42, impactGroundY + 145);

    this.whalePos.set(spawnX, spawnY, spawnZ);
    this.whaleVel.set((impactX - spawnX) / T, -2.0, (impactZ - spawnZ) / T);
    this.whaleGroundY = impactGroundY;

    // Exact vertical gravity so impact occurs cleanly at t = T right at (impactX, impactGroundY, impactZ)
    const fallH = Math.max(40, spawnY - (impactGroundY + 1.8));
    this.gEff = Math.max(1.5, (2 * (fallH - 2.0 * T)) / (T * T));

    // Bowl of Petunias spawns 10m right and hits ~0.35s after the whale right beside the crater
    const potT = T + 0.35;
    const potSpawnX = spawnX + right.x * 10;
    const potSpawnZ = spawnZ + right.z * 10;
    const potTargetX = impactX + right.x * 16;
    const potTargetZ = impactZ + right.z * 16;
    this.potPos.set(potSpawnX, spawnY + 8, potSpawnZ);
    this.potVel.set((potTargetX - potSpawnX) / potT, 1.2, (potTargetZ - potSpawnZ) / potT);
    this.potGroundY = sampleGroundY(potTargetX, potTargetZ);

    this.active = true;
    this.whaleLanded = false;
    this.potLanded = false;
    this.elapsed = 0;
    this.whaleThoughtIdx = -1;
    this.potSpoke = false;

    this.whaleGroup.position.copy(this.whalePos);
    this.whaleGroup.rotation.set(0.15, Math.atan2(fwd.x, fwd.z), 0.1);
    this.whaleGroup.visible = true;
    this.whaleBubble.visible = true;

    this.potGroup.position.copy(this.potPos);
    this.potGroup.visible = true;
    this.potBubble.visible = true;

    drawThoughtBubble(
      this.whaleBubbleCtx,
      this.whaleBubbleTex,
      WHALE_THOUGHT_SCHEDULE[0].bubble,
      '#0284c7'
    );
    return T;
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
    this.whaleBubble.visible = false;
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
    this.potBubble.visible = false;
    const pImpact = new THREE.Vector3(this.potPos.x, this.potGroundY, this.potPos.z);
    this.spawnCraterDecal(pImpact.x, pImpact.y, pImpact.z, 4.2 * s, true);
    this.emitParticles(pImpact, 'pot', 18, 4 * s, 14 * s, 8 * s, 22 * s, 0.45 * s, 0.95 * s, 2.8, 4.8);
    this.emitParticles(pImpact, 'petal', 14, 2 * s, 10 * s, 5 * s, 16 * s, 0.55 * s, 1.1 * s, 4.2, 7.5);
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    sampleGroundY: (x: number, z: number) => number
  ): ImprobabilityEventUpdate {
    const out: ImprobabilityEventUpdate = {
      cameraShake: 0,
      whaleImpactJustHappened: false,
      petuniaImpactJustHappened: false,
      whaleSpokenLine: null,
      petuniaSpokenLine: null
    };

    const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);

    if (this.active) {
      this.elapsed += clampedDt;
      const frac = Math.min(1, this.elapsed / Math.max(2, this.plannedFallSec));

      if (!this.whaleLanded) {
        this.whaleVel.y -= this.gEff * clampedDt;
        this.whalePos.addScaledVector(this.whaleVel, clampedDt);
        this.whaleGroundY = sampleGroundY(this.whalePos.x, this.whalePos.z);

        // Frantic tail flapping & comical tumbling!
        this.whaleGroup.position.copy(this.whalePos);
        this.whaleGroup.rotation.x += clampedDt * 1.15;
        this.whaleGroup.rotation.z = Math.sin(this.elapsed * 3.1) * 0.48;
        this.whaleTailPivot.rotation.x = Math.sin(this.elapsed * 14.0) * 0.52;
        this.blowholeMist.scale.setScalar(3.5 + Math.sin(this.elapsed * 8.0) * 1.4);

        const wDist = this.whalePos.distanceTo(cameraPos);
        const wBubW = THREE.MathUtils.clamp(wDist * 0.16, 16, 95);
        this.whaleBubble.scale.set(wBubW, wBubW * 0.375, 1);
        this.whaleBubble.position.set(this.whalePos.x, this.whalePos.y + Math.max(10, wBubW * 0.32), this.whalePos.z);

        for (let i = WHALE_THOUGHT_SCHEDULE.length - 1; i >= 0; i--) {
          if (frac >= WHALE_THOUGHT_SCHEDULE[i].frac) {
            if (i > this.whaleThoughtIdx) {
              this.whaleThoughtIdx = i;
              drawThoughtBubble(
                this.whaleBubbleCtx,
                this.whaleBubbleTex,
                WHALE_THOUGHT_SCHEDULE[i].bubble,
                i >= 2 ? '#ea580c' : '#0284c7'
              );
              out.whaleSpokenLine = WHALE_THOUGHT_SCHEDULE[i].spoken;
            }
            break;
          }
        }

        if (this.whalePos.y < this.whaleGroundY + 1.8) {
          this.whalePos.y = this.whaleGroundY + 1.8;
          this.impactWhale();
          out.whaleImpactJustHappened = true;
        }
      }

      if (!this.potLanded) {
        this.potVel.y -= this.gEff * clampedDt;
        this.potPos.addScaledVector(this.potVel, clampedDt);
        this.potGroundY = sampleGroundY(this.potPos.x, this.potPos.z);
        this.potGroup.position.copy(this.potPos);
        this.potGroup.rotation.x += clampedDt * 3.8;
        this.potGroup.rotation.z += clampedDt * 2.7;
        const pDist = this.potPos.distanceTo(cameraPos);
        const pBubW = THREE.MathUtils.clamp(pDist * 0.11, 12, 62);
        this.potBubble.scale.set(pBubW, pBubW * 0.375, 1);
        this.potBubble.position.set(this.potPos.x, this.potPos.y + Math.max(5.5, pBubW * 0.3), this.potPos.z);

        if (!this.potSpoke && frac >= 0.50) {
          this.potSpoke = true;
          out.petuniaSpokenLine = 'Oh no, not again.';
        }

        if (this.potPos.y <= this.potGroundY + 0.9) {
          this.potPos.y = this.potGroundY + 0.9;
          this.impactPetunias();
          out.petuniaImpactJustHappened = true;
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
    this.whaleGroup.visible = false;
    this.whaleBubble.visible = false;
    this.potGroup.visible = false;
    this.potBubble.visible = false;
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
    this.whaleBubbleTex.dispose();
    this.potBubbleTex.dispose();
    this.craterTex.dispose();
    this.petuniaSplatTex.dispose();
    this.shockwaveRing.geometry.dispose();
    this.shockwaveMat.dispose();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
  }
}
