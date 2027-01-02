import * as THREE from 'three';
import {
  fetchNearbyForestSites,
  pickNearestRefillSite,
  selectCuratedFireSites
} from './BushfireSites';

export type FirePayloadType = 'water' | 'retardant';

export interface BushfireEventCallbacks {
  onDropStart?: (payload: FirePayloadType) => void;
  onFireHit?: (
    fireName: string,
    intensityPct: number,
    containedNow: boolean,
    remainingActive: number,
    allContained: boolean,
    isDirectHit: boolean
  ) => void;
  onTankEmpty?: () => void;
  onTankRefilled?: (capacityL: number) => void;
}

export interface BushfireTelemetry {
  active: boolean;
  totalFires: number;
  containedCount: number;
  allContained: boolean;
  waveNumber: number;
  elapsedSec: number;
  tankLitres: number;
  tankCapacityL: number;
  payloadType: FirePayloadType;
  isDropping: boolean;
  isRefilling: boolean;
  totalLitresDropped: number;
  nearestFireName: string;
  nearestFireIntensityPct: number;
  nearestFireDistM: number;
  nearestFireBearingDeg: number;
  refillDistM: number;
  refillBearingDeg: number;
  bannerText: string;
}

interface FireSmokePuff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  age: number;
  life: number;
  offsetX: number;
  offsetZ: number;
  riseSpeed: number;
  swirlPhase: number;
  baseScale: number;
}

interface FireFlameNode {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  localX: number;
  localZ: number;
  baseScale: number;
  phase: number;
}

interface FireState {
  name: string;
  x: number;
  z: number;
  surfaceY: number;
  intensity: number; // 0..1 (<= 0.12 -> contained)
  contained: boolean;
  retardantTimer: number; // seconds remaining of Phos-Chek coating
  hitCooldown: number;
  group: THREE.Group;
  flames: FireFlameNode[];
  glowMesh: THREE.Mesh;
  glowMat: THREE.MeshBasicMaterial;
  retardantMeshes: THREE.Mesh[];
  retardantMats: THREE.MeshBasicMaterial[];
  smokePuffs: FireSmokePuff[];
  labelSprite: THREE.Sprite;
  labelCanvas: HTMLCanvasElement;
  labelCtx: CanvasRenderingContext2D;
  labelTex: THREE.CanvasTexture;
  lastLabelKey: string;
}

interface DropParticle {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  payload: FirePayloadType;
  releaseAgl: number;
}

interface SteamParticle {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
}

const WAVE_NAMES: string[][] = [
  ['Ironbark Ridge', 'Eucalyptus Spur', 'Gumtree Gully', 'Redgum Crest', 'Banksia Front'],
  ['Stringybark Gorge', 'Wattle Creek', 'Wollemi Escarpment', 'Kangaroo Valley', 'Bluegum Flats']
];

const DROP_POOL_SIZE = 140;
const STEAM_POOL_SIZE = 60;
const SMOKE_PER_FIRE = 10;

function makeSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.35, 'rgba(235,235,235,0.75)');
  grad.addColorStop(0.7, 'rgba(210,210,210,0.30)');
  grad.addColorStop(1, 'rgba(200,200,200,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFlameTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Outer fiery red-orange aura
  const outer = ctx.createRadialGradient(64, 86, 8, 64, 70, 56);
  outer.addColorStop(0, 'rgba(255,245,160,0.98)');
  outer.addColorStop(0.28, 'rgba(255,155,32,0.92)');
  outer.addColorStop(0.62, 'rgba(234,62,14,0.68)');
  outer.addColorStop(1, 'rgba(180,25,0,0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.moveTo(64, 6);
  ctx.bezierCurveTo(106, 46, 118, 92, 64, 122);
  ctx.bezierCurveTo(10, 92, 22, 46, 64, 6);
  ctx.fill();

  // Bright yellow-white core tongue
  const inner = ctx.createRadialGradient(64, 92, 4, 64, 84, 30);
  inner.addColorStop(0, 'rgba(255,255,240,1.0)');
  inner.addColorStop(0.5, 'rgba(255,220,75,0.88)');
  inner.addColorStop(1, 'rgba(255,120,0,0.0)');
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.moveTo(64, 34);
  ctx.bezierCurveTo(88, 64, 92, 98, 64, 116);
  ctx.bezierCurveTo(36, 98, 40, 64, 64, 34);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,190,70,0.95)');
  grad.addColorStop(0.35, 'rgba(255,95,20,0.58)');
  grad.addColorStop(0.75, 'rgba(220,38,10,0.16)');
  grad.addColorStop(1, 'rgba(180,20,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDropletTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.96)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRefillLabelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(7, 22, 38, 0.86)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 96, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e0f2fe';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('💧 RFS REFILL ZONE', 256, 44);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('FLY LOW TO RELOAD WATER / RETARDANT', 256, 80);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRetardantDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 32, 6, 64, 32, 60);
  grad.addColorStop(0, 'rgba(225,29,72,0.88)');
  grad.addColorStop(0.55, 'rgba(244,63,94,0.52)');
  grad.addColorStop(1, 'rgba(190,18,60,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function bearingToDeg(dx: number, dz: number): number {
  // North is -Z, East is +X
  return (THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) + 360) % 360;
}

export class BushfireManager {
  public readonly group = new THREE.Group();

  private readonly callbacks: BushfireEventCallbacks;
  private enabled = false;
  private isGoogleTiles = false;
  private originLat = -33.8445;
  private originLon = 151.2215;
  private baseElevationM = 22;
  private getProceduralHeight?: (x: number, z: number) => number;
  private spawnSeq = 0;
  private firstFireBearingDeg: number | null = null;

  // Shared reusable textures & geometries
  private readonly smokeTex = makeSmokeTexture();
  private readonly flameTex = makeFlameTexture();
  private readonly glowTex = makeGlowTexture();
  private readonly dropletTex = makeDropletTexture();
  private readonly retardantDecalTex = makeRetardantDecalTexture();
  private readonly refillLabelTex = makeRefillLabelTexture();
  private readonly glowGeo = new THREE.PlaneGeometry(140, 140);
  private readonly retardantGeo = new THREE.PlaneGeometry(88, 34);

  // Fires & wave state
  private fires: FireState[] = [];
  private waveNumber = 1;
  private elapsedSec = 0;
  private allContained = false;
  private groundPollIdx = 0;
  private groundPollAccum = 0;
  private clock = 0;

  // Tank & payload state
  private tankCapacityL = 3000;
  private drainRateLps = 1000;
  private tankLitres = 3000;
  private payloadType: FirePayloadType = 'water';
  private salvoTimer = 0;
  private wasDropping = false;
  private emptyNotified = false;
  private refilledNotified = true;
  private isRefilling = false;
  private dropSpawnAccum = 0;
  private totalLitresDropped = 0;
  private bannerText = '';
  private bannerTimer = 0;

  // Refill zone visuals
  private readonly refillGroup = new THREE.Group();
  private refillX = 760;
  private refillZ = -480;
  private refillY = 2;
  private refillRingMesh: THREE.Mesh;

  // Ballistic CCIP drop reticle
  private readonly reticleGroup = new THREE.Group();
  private readonly reticleRingMat: THREE.MeshBasicMaterial;
  private readonly reticleCrossMat: THREE.MeshBasicMaterial;

  // Particle pools (zero runtime allocations!)
  private readonly dropPool: DropParticle[] = [];
  private dropCursor = 0;
  private readonly steamPool: SteamParticle[] = [];
  private steamCursor = 0;

  private readonly colorWaterDrop = new THREE.Color(0xe0f7ff);
  private readonly colorRetardantDrop = new THREE.Color(0xf43f5e);
  private readonly colorSmokeDark = new THREE.Color(0x3a3734);
  private readonly colorSmokeLight = new THREE.Color(0xdbeafe);
  private readonly colorSmokeWarm = new THREE.Color(0x6b4b38);

  constructor(scene: THREE.Scene, callbacks: BushfireEventCallbacks = {}) {
    this.callbacks = callbacks;
    this.group.name = 'bushfire_manager';
    this.group.visible = false;
    scene.add(this.group);

    this.glowGeo.rotateX(-Math.PI / 2);
    this.retardantGeo.rotateX(-Math.PI / 2);

    // Portable RFS Dip Tank / Water Refill Zone
    const tankBase = new THREE.Mesh(
      new THREE.CylinderGeometry(14, 15, 2.6, 20),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65, metalness: 0.1 })
    );
    tankBase.position.y = 1.3;
    this.refillGroup.add(tankBase);

    const waterDisc = new THREE.Mesh(
      new THREE.CircleGeometry(13.2, 20),
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9, side: THREE.DoubleSide })
    );
    waterDisc.rotation.x = -Math.PI / 2;
    waterDisc.position.y = 2.65;
    this.refillGroup.add(waterDisc);

    this.refillRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(42, 2.4, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
    );
    this.refillRingMesh.position.y = 46;
    this.refillGroup.add(this.refillRingMesh);

    const refillSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.refillLabelTex, transparent: true, depthWrite: false, fog: true })
    );
    refillSprite.position.set(0, 102, 0);
    refillSprite.scale.set(140, 31, 1);
    this.refillGroup.add(refillSprite);
    this.group.add(this.refillGroup);

    // Ballistic CCIP drop reticle
    this.reticleRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ringGeo = new THREE.RingGeometry(24, 30, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.reticleGroup.add(new THREE.Mesh(ringGeo, this.reticleRingMat));

    this.reticleCrossMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const barAGeo = new THREE.PlaneGeometry(54, 2.6);
    barAGeo.rotateX(-Math.PI / 2);
    const barBGeo = new THREE.PlaneGeometry(2.6, 54);
    barBGeo.rotateX(-Math.PI / 2);
    this.reticleGroup.add(new THREE.Mesh(barAGeo, this.reticleCrossMat));
    this.reticleGroup.add(new THREE.Mesh(barBGeo, this.reticleCrossMat));
    this.reticleGroup.visible = false;
    this.group.add(this.reticleGroup);

    // Pre-allocate water/retardant drop particle pool
    for (let i = 0; i < DROP_POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.dropletTex,
        color: this.colorWaterDrop.clone(),
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.dropPool.push({
        active: false,
        sprite,
        mat,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 1,
        startScale: 5,
        endScale: 24,
        payload: 'water',
        releaseAgl: 180
      });
    }

    // Pre-allocate knockdown steam puff pool
    for (let i = 0; i < STEAM_POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: new THREE.Color(0xf8fafc),
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.steamPool.push({
        active: false,
        sprite,
        mat,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 2.2,
        startScale: 16,
        endScale: 68
      });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
    if (!enabled) {
      this.reticleGroup.visible = false;
      this.salvoTimer = 0;
      this.wasDropping = false;
    }
  }

  public configureForLocation(opts: {
    isGoogleTiles: boolean;
    originLat: number;
    originLon: number;
    baseElevationM: number;
    getProceduralHeight?: (x: number, z: number) => number;
  }): void {
    this.isGoogleTiles = opts.isGoogleTiles;
    this.originLat = opts.originLat;
    this.originLon = opts.originLon;
    this.baseElevationM = opts.baseElevationM;
    this.getProceduralHeight = opts.getProceduralHeight;
  }

  public getFirstFireBearingDeg(): number | null {
    return this.firstFireBearingDeg;
  }

  private latLonToLocalXZ(lat: number, lon: number): { x: number; z: number } {
    const mPerLat = 111320;
    const mPerLon = 111320 * Math.cos(THREE.MathUtils.degToRad(this.originLat));
    return {
      x: (lon - this.originLon) * mPerLon,
      z: -(lat - this.originLat) * mPerLat
    };
  }

  public setAircraftCapacity(aircraftId: string, supermanActive: boolean): void {
    let nextCap = 3000;
    let nextDrain = 1000;
    if (supermanActive) {
      nextCap = 6000;
      nextDrain = 1500;
    } else if (aircraftId === 'bushplane') {
      nextCap = 2000;
      nextDrain = 750;
    } else if (aircraftId === 'spitfire') {
      nextCap = 4000;
      nextDrain = 1300;
    } else if (aircraftId === 'fighter') {
      nextCap = 12000;
      nextDrain = 2600;
    } else if (aircraftId === 'heart_of_gold') {
      nextCap = 20000;
      nextDrain = 6500;
    }
    if (nextCap !== this.tankCapacityL) {
      const ratio = this.tankCapacityL > 0 ? this.tankLitres / this.tankCapacityL : 1;
      this.tankCapacityL = nextCap;
      this.drainRateLps = nextDrain;
      this.tankLitres = Math.round(THREE.MathUtils.clamp(ratio, 0, 1) * nextCap);
    }
  }

  public getPayloadType(): FirePayloadType {
    return this.payloadType;
  }

  public setPayloadType(payload: FirePayloadType): void {
    if (this.payloadType === payload) return;
    this.payloadType = payload;
    this.setBanner(
      payload === 'retardant'
        ? '🟥 Payload: Phos-Chek Fire Retardant (1.45× knockdown + barrier)'
        : '💧 Payload: Water + Wetting Agent',
      2.6
    );
  }

  public togglePayload(): FirePayloadType {
    const next: FirePayloadType = this.payloadType === 'water' ? 'retardant' : 'water';
    this.setPayloadType(next);
    return next;
  }

  public triggerSalvo(durationSec = 1.25): void {
    if (!this.enabled) return;
    if (this.tankLitres <= 5) {
      this.setBanner('⚠️ Tank empty — fly low over water or RFS Refill Zone!', 3.0);
      if (!this.emptyNotified) {
        this.emptyNotified = true;
        this.callbacks.onTankEmpty?.();
      }
      return;
    }
    this.salvoTimer = Math.max(this.salvoTimer, durationSec);
  }

  public resetMission(
    startPos: THREE.Vector3,
    headingDeg: number,
    sampleSurfaceAt?: (x: number, z: number) => number | null
  ): void {
    this.waveNumber = 1;
    this.totalLitresDropped = 0;
    this.elapsedSec = 0;
    this.allContained = false;
    this.tankLitres = this.tankCapacityL;
    this.salvoTimer = 0;
    this.wasDropping = false;
    this.emptyNotified = false;
    this.refilledNotified = true;
    this.isRefilling = false;
    this.clearParticlePools();
    this.spawnWave(startPos, headingDeg, sampleSurfaceAt);
    this.setBanner('🔥 Bushfire Season — Spot smoke ahead! Drop Water (Z) · Switch Retardant (C)', 5.0);
  }

  public startNextWave(
    acPos: THREE.Vector3,
    headingDeg: number,
    sampleSurfaceAt?: (x: number, z: number) => number | null
  ): void {
    this.waveNumber++;
    this.allContained = false;
    this.elapsedSec = 0;
    this.tankLitres = this.tankCapacityL;
    this.emptyNotified = false;
    this.refilledNotified = true;
    this.spawnWave(acPos, headingDeg, sampleSurfaceAt);
    this.setBanner(`🔥 Wave ${this.waveNumber} Outbreak — 5 new firelines spotted!`, 4.5);
  }

  private setBanner(text: string, durationSec: number): void {
    this.bannerText = text;
    this.bannerTimer = durationSec;
  }

  private clearParticlePools(): void {
    for (const p of this.dropPool) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const s of this.steamPool) {
      s.active = false;
      s.sprite.visible = false;
    }
  }

  private clearFires(): void {
    for (const f of this.fires) {
      this.group.remove(f.group);
      f.labelTex.dispose();
      f.glowMat.dispose();
      for (const rm of f.retardantMats) rm.dispose();
      for (const fl of f.flames) fl.mat.dispose();
      for (const sp of f.smokePuffs) sp.mat.dispose();
    }
    this.fires.length = 0;
  }

  private spawnWave(
    originPos: THREE.Vector3,
    headingDeg: number,
    sampleSurfaceAt?: (x: number, z: number) => number | null
  ): void {
    const seq = ++this.spawnSeq;
    this.clearFires();
    const fallbackNames = WAVE_NAMES[(this.waveNumber - 1) % WAVE_NAMES.length];
    const hdgRad = THREE.MathUtils.degToRad(headingDeg);
    const fallbackIndices: number[] = [];

    if (this.isGoogleTiles) {
      const curated = selectCuratedFireSites(this.originLat, this.originLon, this.waveNumber, 5, 22);
      for (let i = 0; i < curated.length; i++) {
        const site = curated[i];
        const pt = this.latLonToLocalXZ(site.lat, site.lon);
        const sampled = sampleSurfaceAt ? sampleSurfaceAt(pt.x, pt.z) : null;
        const surfaceY = sampled !== null ? sampled : 18;
        const f = this.createFireEntity(
          site.name,
          pt.x,
          pt.z,
          surfaceY,
          i === 0 ? 0.90 : 0.74 + (i % 3) * 0.09
        );
        this.fires.push(f);
        this.group.add(f.group);
      }

      // If fewer than 5 curated sites exist near a random global town, place temporary slots
      // and asynchronously upgrade them to real forested OSM polygons via Overpass!
      if (curated.length < 5) {
        const tempSpecs: Array<{ dist: number; relDeg: number }> = [
          { dist: 1450, relDeg: 18 },
          { dist: 1950, relDeg: -48 },
          { dist: 2450, relDeg: 72 },
          { dist: 2850, relDeg: -115 },
          { dist: 3250, relDeg: 142 }
        ];
        for (let i = curated.length; i < 5; i++) {
          const spec = tempSpecs[i];
          const ang = hdgRad + THREE.MathUtils.degToRad(spec.relDeg);
          const x = originPos.x + Math.sin(ang) * spec.dist;
          const z = originPos.z - Math.cos(ang) * spec.dist;
          const sampled = sampleSurfaceAt ? sampleSurfaceAt(x, z) : null;
          const surfaceY = sampled !== null ? sampled : 18;
          const f = this.createFireEntity(
            fallbackNames[i],
            x,
            z,
            surfaceY,
            i === 0 ? 0.88 : 0.74 + (i % 3) * 0.08
          );
          fallbackIndices.push(this.fires.length);
          this.fires.push(f);
          this.group.add(f.group);
        }

        void fetchNearbyForestSites(this.originLat, this.originLon, 10).then((forests) => {
          if (seq !== this.spawnSeq || !this.enabled || forests.length === 0) return;
          let fCursor = 0;
          for (const fireIdx of fallbackIndices) {
            const target = this.fires[fireIdx];
            if (!target) continue;
            while (fCursor < forests.length) {
              const cand = forests[fCursor++];
              const pt = this.latLonToLocalXZ(cand.lat, cand.lon);
              const overlaps = this.fires.some(
                (other, oi) => oi !== fireIdx && Math.hypot(other.x - pt.x, other.z - pt.z) < 420
              );
              if (overlaps) continue;
              const surf = sampleSurfaceAt ? sampleSurfaceAt(pt.x, pt.z) : null;
              target.name = cand.name;
              target.x = pt.x;
              target.z = pt.z;
              target.surfaceY = surf !== null ? surf : Math.max(12, target.surfaceY);
              target.group.position.set(target.x, target.surfaceY, target.z);
              target.lastLabelKey = '';
              this.updateFireLabel(target);
              if (fireIdx === 0) {
                this.firstFireBearingDeg = bearingToDeg(
                  target.x - originPos.x,
                  target.z - originPos.z
                );
              }
              break;
            }
          }
        });
      }

      // Place RFS Water Refill Zone over a real nearby harbour/lake/river if curated
      const refillSite = pickNearestRefillSite(this.originLat, this.originLon, 16);
      if (refillSite) {
        const rp = this.latLonToLocalXZ(refillSite.lat, refillSite.lon);
        this.refillX = rp.x;
        this.refillZ = rp.z;
        this.refillY = 2;
      } else {
        const refillAng = hdgRad + THREE.MathUtils.degToRad(-58);
        this.refillX = originPos.x + Math.sin(refillAng) * 920;
        this.refillZ = originPos.z - Math.cos(refillAng) * 920;
        const rSurf = sampleSurfaceAt ? sampleSurfaceAt(this.refillX, this.refillZ) : null;
        this.refillY = rSurf !== null ? rSurf : 6;
      }
    } else {
      // Procedural Coastal Bay: explicitly reject bay water (< 22 m) so every fire sits on green ridges!
      const placed: Array<{ x: number; z: number }> = [];
      let angDeg = headingDeg;
      for (let attempt = 0; attempt < 90 && placed.length < 5; attempt++) {
        const dist = 1050 + ((attempt * 370) % 2100);
        const rad = THREE.MathUtils.degToRad(angDeg);
        const x = originPos.x + Math.sin(rad) * dist;
        const z = originPos.z - Math.cos(rad) * dist;
        angDeg += 37;
        const elev = this.getProceduralHeight ? this.getProceduralHeight(x, z) : 45;
        if (elev < 22) continue;
        if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < 520)) continue;
        placed.push({ x, z });
        const f = this.createFireEntity(
          fallbackNames[placed.length - 1],
          x,
          z,
          elev,
          placed.length === 1 ? 0.90 : 0.74 + (placed.length % 3) * 0.08
        );
        this.fires.push(f);
        this.group.add(f.group);
      }
      // Put RFS Water Refill Zone squarely in the procedural coastal bay water
      this.refillX = -120;
      this.refillZ = -700;
      this.refillY = 2;
    }

    this.refillGroup.position.set(this.refillX, this.refillY, this.refillZ);
    this.groundPollIdx = 0;

    if (this.fires.length > 0) {
      let closest = this.fires[0];
      let bestDist = Math.hypot(closest.x - originPos.x, closest.z - originPos.z);
      for (let i = 1; i < this.fires.length; i++) {
        const d = Math.hypot(this.fires[i].x - originPos.x, this.fires[i].z - originPos.z);
        if (d < bestDist) {
          bestDist = d;
          closest = this.fires[i];
        }
      }
      this.firstFireBearingDeg = bearingToDeg(closest.x - originPos.x, closest.z - originPos.z);
    } else {
      this.firstFireBearingDeg = null;
    }
    void this.baseElevationM;
  }

  private createFireEntity(
    name: string,
    x: number,
    z: number,
    surfaceY: number,
    initialIntensity: number
  ): FireState {
    const group = new THREE.Group();
    group.position.set(x, surfaceY, z);

    // Warm pulsing ground glow
    const glowMat = new THREE.MeshBasicMaterial({
      map: this.glowTex,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const glowMesh = new THREE.Mesh(this.glowGeo, glowMat);
    glowMesh.position.y = 3;
    group.add(glowMesh);

    // 3 ground-hugging Phos-Chek crimson-pink retardant bands (fade in on retardant drop)
    const retardantMeshes: THREE.Mesh[] = [];
    const retardantMats: THREE.MeshBasicMaterial[] = [];
    const bandOffsets: Array<[number, number, number]> = [
      [-28, -8, 0.28],
      [2, 2, -0.15],
      [30, -6, 0.18]
    ];
    for (const [bx, bz, rot] of bandOffsets) {
      const rMat = new THREE.MeshBasicMaterial({
        map: this.retardantDecalTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const rMesh = new THREE.Mesh(this.retardantGeo, rMat);
      rMesh.position.set(bx, 3.6, bz);
      rMesh.rotation.y = rot;
      group.add(rMesh);
      retardantMeshes.push(rMesh);
      retardantMats.push(rMat);
    }

    // 4 multi-node flame clusters along a curved ~70 m fireline
    const clusterOffsets: Array<[number, number]> = [
      [-32, 6],
      [-10, -7],
      [14, -4],
      [34, 8]
    ];
    const flames: FireFlameNode[] = [];
    for (let c = 0; c < clusterOffsets.length; c++) {
      const [cx, cz] = clusterOffsets[c];
      for (let j = 0; j < 2; j++) {
        const mat = new THREE.SpriteMaterial({
          map: this.flameTex,
          color: j === 0 ? 0xffffff : 0xffedd5,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const sprite = new THREE.Sprite(mat);
        const baseScale = j === 0 ? 34 + (c % 2) * 8 : 24;
        const lx = cx + (j === 1 ? 6 : -3);
        const lz = cz + (j === 1 ? -4 : 3);
        sprite.position.set(lx, baseScale * 0.42, lz);
        sprite.scale.set(baseScale * 0.85, baseScale, 1);
        group.add(sprite);
        flames.push({
          sprite,
          mat,
          localX: lx,
          localZ: lz,
          baseScale,
          phase: c * 1.9 + j * 2.7
        });
      }
    }

    // 10 billowing rising smoke plume sprites (drifting downwind for visual spotting!)
    const smokePuffs: FireSmokePuff[] = [];
    for (let s = 0; s < SMOKE_PER_FIRE; s++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: this.colorSmokeDark.clone(),
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        fog: true
      });
      const sprite = new THREE.Sprite(mat);
      const life = 8.5 + (s % 3) * 1.4;
      group.add(sprite);
      smokePuffs.push({
        sprite,
        mat,
        age: (s / SMOKE_PER_FIRE) * life,
        life,
        offsetX: (s - SMOKE_PER_FIRE * 0.5) * 4.5,
        offsetZ: ((s * 37) % 10 - 5) * 3.5,
        riseSpeed: 46 + (s % 4) * 8,
        swirlPhase: s * 1.37,
        baseScale: 52 + (s % 3) * 13
      });
    }

    // Floating status badge above smoke base
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 512;
    labelCanvas.height = 96;
    const labelCtx = labelCanvas.getContext('2d')!;
    const labelTex = new THREE.CanvasTexture(labelCanvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const labelSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false, fog: true })
    );
    labelSprite.position.set(0, 128, 0);
    labelSprite.scale.set(170, 32, 1);
    group.add(labelSprite);

    const state: FireState = {
      name,
      x,
      z,
      surfaceY,
      intensity: initialIntensity,
      contained: false,
      retardantTimer: 0,
      hitCooldown: 0,
      group,
      flames,
      glowMesh,
      glowMat,
      retardantMeshes,
      retardantMats,
      smokePuffs,
      labelSprite,
      labelCanvas,
      labelCtx,
      labelTex,
      lastLabelKey: ''
    };
    this.updateFireLabel(state);
    return state;
  }

  private updateFireLabel(f: FireState): void {
    const pct = Math.round(f.intensity * 100);
    const retTag = f.retardantTimer > 1 ? ' · RET' : '';
    const key = f.contained ? 'DONE' : `${pct}${retTag}`;
    if (key === f.lastLabelKey) return;
    f.lastLabelKey = key;

    const ctx = f.labelCtx;
    ctx.clearRect(0, 0, 512, 96);
    ctx.fillStyle = 'rgba(7, 17, 30, 0.84)';
    ctx.strokeStyle = f.contained ? '#10b981' : f.retardantTimer > 1 ? '#f43f5e' : '#f97316';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(8, 8, 496, 80, 18);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 28px monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(f.name.toUpperCase(), 256, 36);

    ctx.font = 'bold 22px monospace';
    if (f.contained) {
      ctx.fillStyle = '#34d399';
      ctx.fillText('✅ CONTAINED', 256, 66);
    } else if (f.retardantTimer > 1) {
      ctx.fillStyle = '#fda4af';
      ctx.fillText(`🔥 ${pct}% · RETARDANT HELD`, 256, 66);
    } else {
      ctx.fillStyle = '#fdba74';
      ctx.fillText(`🔥 ACTIVE · ${pct}%`, 256, 66);
    }
    f.labelTex.needsUpdate = true;
  }

  private spawnDropPuff(
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    aglM: number,
    payload: FirePayloadType
  ): void {
    const p = this.dropPool[this.dropCursor];
    this.dropCursor = (this.dropCursor + 1) % DROP_POOL_SIZE;
    p.active = true;
    p.payload = payload;
    p.age = 0;
    p.life = THREE.MathUtils.clamp(Math.sqrt((2 * Math.max(25, aglM)) / 9.81) + 0.9, 1.5, 7.5);
    p.releaseAgl = Math.max(15, aglM);
    p.startScale = 6 + Math.random() * 4;
    p.endScale = 24 + Math.random() * 14;
    p.pos.set(
      acPos.x + (Math.random() - 0.5) * 4.5,
      acPos.y - 3.2,
      acPos.z + (Math.random() - 0.5) * 4.5
    );
    p.vel.set(
      acVel.x * 0.85 + (Math.random() - 0.5) * 4.0,
      Math.min(acVel.y * 0.4, -4) - 4.5 - Math.random() * 3.0,
      acVel.z * 0.85 + (Math.random() - 0.5) * 4.0
    );
    p.mat.color.copy(payload === 'retardant' ? this.colorRetardantDrop : this.colorWaterDrop);
    p.mat.opacity = 0.86;
    p.sprite.position.copy(p.pos);
    p.sprite.scale.set(p.startScale, p.startScale, 1);
    p.sprite.visible = true;
  }

  private spawnSteamPuff(x: number, y: number, z: number): void {
    const s = this.steamPool[this.steamCursor];
    this.steamCursor = (this.steamCursor + 1) % STEAM_POOL_SIZE;
    s.active = true;
    s.age = 0;
    s.life = 1.9 + Math.random() * 1.1;
    s.startScale = 18 + Math.random() * 8;
    s.endScale = 62 + Math.random() * 24;
    s.pos.set(x + (Math.random() - 0.5) * 26, y + 6, z + (Math.random() - 0.5) * 26);
    s.vel.set((Math.random() - 0.5) * 8, 22 + Math.random() * 14, (Math.random() - 0.5) * 8);
    s.mat.opacity = 0.68;
    s.sprite.position.copy(s.pos);
    s.sprite.scale.set(s.startScale, s.startScale, 1);
    s.sprite.visible = true;
  }

  public update(
    dt: number,
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    aglM: number,
    acGroundY: number,
    windDirDeg: number,
    windSpeedMps: number,
    dropHeld: boolean,
    sampleSurfaceAt?: (x: number, z: number) => number | null
  ): BushfireTelemetry {
    if (!this.enabled) {
      return {
        active: false,
        totalFires: 0,
        containedCount: 0,
        allContained: false,
        waveNumber: this.waveNumber,
        elapsedSec: 0,
        tankLitres: this.tankLitres,
        tankCapacityL: this.tankCapacityL,
        payloadType: this.payloadType,
        isDropping: false,
        isRefilling: false,
        totalLitresDropped: this.totalLitresDropped,
        nearestFireName: '',
        nearestFireIntensityPct: 0,
        nearestFireDistM: 0,
        nearestFireBearingDeg: 0,
        refillDistM: 0,
        refillBearingDeg: 0,
        bannerText: ''
      };
    }

    this.clock += dt;
    if (!this.allContained) this.elapsedSec += dt;
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.bannerText = '';
    }
    if (this.salvoTimer > 0) {
      this.salvoTimer = Math.max(0, this.salvoTimer - dt);
    }

    // Round-robin live terrain snapping against streaming Google 3D Tiles
    if (sampleSurfaceAt && this.fires.length > 0) {
      this.groundPollAccum += dt;
      if (this.groundPollAccum >= 0.30) {
        this.groundPollAccum = 0;
        const idx = this.groundPollIdx % (this.fires.length + 1);
        this.groundPollIdx++;
        if (idx < this.fires.length) {
          const f = this.fires[idx];
          const surf = sampleSurfaceAt(f.x, f.z);
          if (surf !== null && Number.isFinite(surf)) {
            f.surfaceY = THREE.MathUtils.lerp(f.surfaceY, surf, 0.55);
            f.group.position.y = f.surfaceY;
          }
        } else {
          const rSurf = sampleSurfaceAt(this.refillX, this.refillZ);
          if (rSurf !== null && Number.isFinite(rSurf)) {
            this.refillY = THREE.MathUtils.lerp(this.refillY, rSurf, 0.55);
            this.refillGroup.position.y = this.refillY;
          }
        }
      }
    }

    // Gentle pulse on RFS Refill Zone ring
    this.refillRingMesh.rotation.y += dt * 0.65;
    const pulse = 1 + Math.sin(this.clock * 3.2) * 0.05;
    this.refillRingMesh.scale.set(pulse, pulse, 1);

    // Check RFS Refill Zone OR low-level water skim
    const dxRefill = this.refillX - acPos.x;
    const dzRefill = this.refillZ - acPos.z;
    const refillDistM = Math.hypot(dxRefill, dzRefill);
    const inRefillZone = refillDistM < 155 && aglM < 130;
    const skimmingWater = this.isGoogleTiles
      ? aglM <= 65 && acGroundY <= 6
      : aglM <= 55 && acGroundY <= 0.5;
    this.isRefilling = (inRefillZone || skimmingWater) && this.tankLitres < this.tankCapacityL - 1;
    if (this.isRefilling) {
      const refillRate = Math.max(1200, this.tankCapacityL / 2.2);
      this.tankLitres = Math.min(this.tankCapacityL, this.tankLitres + refillRate * dt);
      this.emptyNotified = false;
      if (this.tankLitres >= this.tankCapacityL - 1 && !this.refilledNotified) {
        this.refilledNotified = true;
        this.setBanner(
          `✅ Tank Full (${Math.round(this.tankCapacityL).toLocaleString()} L) — Ready for drop!`,
          2.8
        );
        this.callbacks.onTankRefilled?.(this.tankCapacityL);
      } else if (this.tankLitres < this.tankCapacityL - 1) {
        this.refilledNotified = false;
      }
    }

    // Drop triggering (hold Z/Space/VR Trigger OR salvo tap)
    const wantDrop = dropHeld || this.salvoTimer > 0;
    const isDropping = wantDrop && this.tankLitres > 1;
    if (isDropping) {
      if (!this.wasDropping) {
        this.callbacks.onDropStart?.(this.payloadType);
      }
      const drained = Math.min(this.tankLitres, this.drainRateLps * dt);
      this.tankLitres -= drained;
      this.totalLitresDropped += drained;
      if (this.tankLitres < this.tankCapacityL - 5) {
        this.refilledNotified = false;
      }
      this.dropSpawnAccum += dt;
      while (this.dropSpawnAccum >= 0.022) {
        this.dropSpawnAccum -= 0.022;
        this.spawnDropPuff(acPos, acVel, aglM, this.payloadType);
      }
      if (this.tankLitres <= 1) {
        this.tankLitres = 0;
        this.salvoTimer = 0;
        if (!this.emptyNotified) {
          this.emptyNotified = true;
          this.setBanner('⚠️ Tank Empty! Skim low over water or fly to RFS Refill Zone', 3.5);
          this.callbacks.onTankEmpty?.();
        }
      }
    } else if (wantDrop && this.tankLitres <= 1 && !this.emptyNotified) {
      this.emptyNotified = true;
      this.callbacks.onTankEmpty?.();
    }
    this.wasDropping = isDropping;

    // Wind vector (direction FROM which wind blows -> downwind drift vector)
    const windRad = THREE.MathUtils.degToRad(windDirDeg);
    const windX = -Math.sin(windRad) * Math.max(2.5, windSpeedMps);
    const windZ = Math.cos(windRad) * Math.max(2.5, windSpeedMps);

    // Update falling water/retardant droplet curtain
    for (let i = 0; i < DROP_POOL_SIZE; i++) {
      const p = this.dropPool[i];
      if (!p.active) continue;
      p.age += dt;
      p.vel.y -= 9.81 * dt;
      p.vel.x += (windX - p.vel.x * 0.28) * dt;
      p.vel.z += (windZ - p.vel.z * 0.28) * dt;
      p.pos.addScaledVector(p.vel, dt);

      const t = THREE.MathUtils.clamp(p.age / p.life, 0, 1);
      const scale = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.pow(t, 0.72));
      p.sprite.position.copy(p.pos);
      p.sprite.scale.set(scale, scale * 1.18, 1);
      p.mat.opacity = 0.85 * (1 - t * 0.45);

      const hitGround = p.pos.y <= acGroundY + 2 && p.age > 0.12;
      let hitFireSurf = false;
      if (!hitGround && p.age > 0.12) {
        for (let fi = 0; fi < this.fires.length; fi++) {
          const f = this.fires[fi];
          if (Math.hypot(p.pos.x - f.x, p.pos.z - f.z) < 120 && p.pos.y <= f.surfaceY + 6) {
            hitFireSurf = true;
            this.applyDropImpact(p.pos.x, f.surfaceY, p.pos.z, p.payload, p.releaseAgl);
            break;
          }
        }
      }
      if (hitGround && !hitFireSurf) {
        this.applyDropImpact(p.pos.x, Math.max(0, acGroundY), p.pos.z, p.payload, p.releaseAgl);
      }

      if (hitGround || hitFireSurf || p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
      }
    }

    // Update rising white steam puffs
    for (let i = 0; i < STEAM_POOL_SIZE; i++) {
      const s = this.steamPool[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      s.vel.x += windX * 0.18 * dt;
      s.vel.z += windZ * 0.18 * dt;
      s.pos.addScaledVector(s.vel, dt);
      const t = s.age / s.life;
      const sc = THREE.MathUtils.lerp(s.startScale, s.endScale, Math.pow(t, 0.7));
      s.sprite.position.copy(s.pos);
      s.sprite.scale.set(sc, sc, 1);
      s.mat.opacity = 0.62 * (1 - t);
    }

    // Update fires (flickering flames, glow, Phos-Chek bands, convective smoke plume, regrowth)
    let containedCount = 0;
    let nearestFire: FireState | null = null;
    let nearestDist = Infinity;

    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (f.hitCooldown > 0) f.hitCooldown = Math.max(0, f.hitCooldown - dt);
      if (f.retardantTimer > 0) {
        f.retardantTimer = Math.max(0, f.retardantTimer - dt);
        if (!f.contained) {
          // Ongoing Phos-Chek retardant line damping
          f.intensity = Math.max(0.12, f.intensity - 0.025 * dt);
        }
      } else if (!f.contained && f.intensity > 0.12) {
        // Active un-retarded bushfire slowly re-intensifies until knocked down!
        f.intensity = Math.min(1.0, f.intensity + 0.008 * dt);
      }

      if (f.contained) containedCount++;
      const dist = Math.hypot(f.x - acPos.x, f.z - acPos.z);
      if (!f.contained && dist < nearestDist) {
        nearestDist = dist;
        nearestFire = f;
      }

      // Ground glow & Phos-Chek retardant decals
      const retFade = THREE.MathUtils.clamp(f.retardantTimer / 6, 0, 1);
      for (let r = 0; r < f.retardantMats.length; r++) {
        f.retardantMats[r].opacity = retFade * 0.82;
        f.retardantMeshes[r].visible = retFade > 0.01;
      }

      if (f.contained) {
        f.glowMat.opacity = 0;
        f.glowMesh.visible = false;
      } else {
        f.glowMesh.visible = true;
        const glowPulse = 0.88 + Math.sin(this.clock * 7.5 + i * 2.1) * 0.12;
        const glowScale = 0.45 + f.intensity * 0.95;
        f.glowMesh.scale.set(glowScale, 1, glowScale);
        f.glowMat.opacity = THREE.MathUtils.clamp(f.intensity * 0.78 * glowPulse, 0.12, 0.85);
      }

      // Flickering flame tongues
      for (let k = 0; k < f.flames.length; k++) {
        const fl = f.flames[k];
        if (f.contained) {
          fl.sprite.visible = false;
          continue;
        }
        fl.sprite.visible = true;
        const flick = 0.84 + Math.sin(this.clock * 11 + fl.phase) * 0.16 + Math.cos(this.clock * 19 + fl.phase * 1.4) * 0.08;
        const hScale = fl.baseScale * (0.32 + f.intensity * 0.92) * flick;
        const wScale = hScale * 0.82;
        fl.sprite.scale.set(wScale, hScale, 1);
        fl.sprite.position.set(fl.localX, hScale * 0.44, fl.localZ);
        fl.mat.opacity = THREE.MathUtils.clamp(0.45 + f.intensity * 0.55, 0.2, 0.96);
      }

      // Convective smoke column (dark heavy smoke -> light wispy white steam as intensity drops)
      for (let s = 0; s < f.smokePuffs.length; s++) {
        const sp = f.smokePuffs[s];
        sp.age += dt;
        if (sp.age >= sp.life) {
          sp.age = 0;
        }
        const t = sp.age / sp.life;
        const intensityScale = f.contained ? 0.35 : 0.45 + f.intensity * 0.95;
        const rise = t * sp.riseSpeed * sp.life * intensityScale;
        const driftX = windX * t * sp.life * 2.1 + Math.sin(this.clock * 0.8 + sp.swirlPhase) * (8 + t * 24);
        const driftZ = windZ * t * sp.life * 2.1 + Math.cos(this.clock * 0.7 + sp.swirlPhase) * (8 + t * 24);
        sp.sprite.position.set(
          sp.offsetX * (1 + t * 0.8) + driftX,
          20 + rise,
          sp.offsetZ * (1 + t * 0.8) + driftZ
        );
        const puffScale = sp.baseScale * (0.7 + t * 2.9) * intensityScale;
        sp.sprite.scale.set(puffScale, puffScale, 1);

        if (f.contained) {
          sp.mat.color.copy(this.colorSmokeLight);
          sp.mat.opacity = Math.sin(t * Math.PI) * 0.18;
        } else {
          if (t < 0.18) {
            sp.mat.color.copy(this.colorSmokeWarm).lerp(this.colorSmokeDark, t / 0.18);
          } else {
            sp.mat.color.copy(this.colorSmokeDark).lerp(this.colorSmokeLight, (1 - f.intensity) * 0.65);
          }
          sp.mat.opacity = Math.sin(t * Math.PI) * (0.28 + f.intensity * 0.34);
        }
      }

      // Label distance fade (visible across Sydney Harbour & surrounding bushland up to 10.5 km!)
      f.labelSprite.visible = dist < 10500;
      if (f.labelSprite.visible) {
        const lScale = THREE.MathUtils.clamp(dist / 1200, 1.0, 2.6);
        f.labelSprite.scale.set(170 * lScale, 32 * lScale, 1);
        f.labelSprite.position.y = 128 + (lScale - 1) * 48;
        this.updateFireLabel(f);
      }
    }

    // Ballistic CCIP drop reticle when armed and near any active fire
    if (nearestFire && nearestDist < 1600 && this.tankLitres > 10) {
      const tFall = THREE.MathUtils.clamp(Math.sqrt((2 * Math.max(15, aglM)) / 9.81), 0.4, 7.5);
      const predX = acPos.x + acVel.x * tFall * 0.88;
      const predZ = acPos.z + acVel.z * tFall * 0.88;
      const aimDist = Math.hypot(predX - nearestFire.x, predZ - nearestFire.z);
      const onTarget = aimDist <= 95;
      const retCol = onTarget
        ? this.payloadType === 'retardant'
          ? 0xf43f5e
          : 0x34d399
        : 0xfbbf24;
      this.reticleRingMat.color.setHex(retCol);
      this.reticleCrossMat.color.setHex(retCol);
      const sPulse = onTarget ? 1.12 + Math.sin(this.clock * 14) * 0.08 : 1.0;
      this.reticleGroup.scale.set(sPulse, 1, sPulse);
      this.reticleGroup.position.set(predX, nearestFire.surfaceY + 4.5, predZ);
      this.reticleGroup.visible = true;
    } else {
      this.reticleGroup.visible = false;
    }

    return {
      active: true,
      totalFires: this.fires.length,
      containedCount,
      allContained: this.allContained,
      waveNumber: this.waveNumber,
      elapsedSec: this.elapsedSec,
      tankLitres: Math.round(this.tankLitres),
      tankCapacityL: this.tankCapacityL,
      payloadType: this.payloadType,
      isDropping,
      isRefilling: this.isRefilling,
      totalLitresDropped: Math.round(this.totalLitresDropped),
      nearestFireName: nearestFire ? nearestFire.name : 'All Contained',
      nearestFireIntensityPct: nearestFire ? Math.round(nearestFire.intensity * 100) : 0,
      nearestFireDistM: nearestFire ? nearestDist : 0,
      nearestFireBearingDeg: nearestFire ? bearingToDeg(nearestFire.x - acPos.x, nearestFire.z - acPos.z) : 0,
      refillDistM,
      refillBearingDeg: bearingToDeg(dxRefill, dzRefill),
      bannerText: this.bannerText
    };
  }

  private applyDropImpact(
    x: number,
    y: number,
    z: number,
    payload: FirePayloadType,
    releaseAgl: number
  ): void {
    const lowAltBonus = releaseAgl < 240 ? 1.2 : releaseAgl < 420 ? 1.0 : 0.72;
    const payloadMult = payload === 'retardant' ? 1.45 : 1.0;

    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (f.contained) continue;
      const dist = Math.hypot(x - f.x, z - f.z);
      if (dist > 105) continue;

      const isDirectHit = dist <= 58;
      const proximity = isDirectHit ? 1.0 : 0.55;
      // Each particle delivers a smooth slice of knockdown so an accurate salvo drops ~55–85% intensity!
      const dmg = 0.036 * proximity * lowAltBonus * payloadMult;
      f.intensity = Math.max(0, f.intensity - dmg);
      if (payload === 'retardant') {
        f.retardantTimer = 35;
      }

      if (Math.random() < 0.45) {
        this.spawnSteamPuff(x, Math.max(y, f.surfaceY), z);
      }

      let containedNow = false;
      if (f.intensity <= 0.12) {
        f.intensity = 0;
        f.contained = true;
        containedNow = true;
        for (let k = 0; k < 6; k++) {
          this.spawnSteamPuff(f.x, f.surfaceY, f.z);
        }
      }

      const remainingActive = this.fires.filter((item) => !item.contained).length;
      const allDone = remainingActive === 0;
      if (allDone && !this.allContained) {
        this.allContained = true;
        this.setBanner(
          `🏆 Sector Clear! All ${this.fires.length} fires contained in ${Math.round(this.elapsedSec)}s!`,
          8.0
        );
      } else if (containedNow) {
        this.setBanner(`✅ ${f.name} CONTAINED! (${remainingActive} active left)`, 4.0);
      } else if (f.hitCooldown <= 0) {
        f.hitCooldown = 1.6;
        this.callbacks.onFireHit?.(
          f.name,
          Math.round(f.intensity * 100),
          false,
          remainingActive,
          allDone,
          isDirectHit
        );
        continue;
      }

      if (containedNow || allDone) {
        this.callbacks.onFireHit?.(
          f.name,
          Math.round(f.intensity * 100),
          containedNow,
          remainingActive,
          allDone,
          isDirectHit
        );
      }
    }
  }
}
