import * as THREE from 'three';
import { CelestialBody, PlanetaryBody } from '../types';
import {
  geodesicStepFromOrigin,
  getMetersPerDegLat,
  getMetersPerDegLon,
  PLANET_CONFIGS,
  PlanetConfig
} from './PlanetaryData';

interface DemTileData {
  key: string;
  z: number;
  row: number;
  col: number;
  pixels: Uint8Array;
  width: number;
  height: number;
  lastUsed: number;
}

interface TextureCacheEntry {
  texture: THREE.Texture;
  lastUsed: number;
}

interface TerrainTileMesh {
  key: string;
  tier: 'inner' | 'mid' | 'global';
  z: number;
  row: number;
  col: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  geo: THREE.PlaneGeometry;
  segs: number;
  skirtOffsetM: number;
  lastDemStamp: number;
}

const MAX_TEXTURE_CACHE = 120;
const MAX_DEM_CACHE = 64;

/**
 * Deterministic lightweight micro-relief noise so low-altitude Moon craters & Mars dunes
 * retain crisp tactile detail between real 128ppd LOLA / 463m MOLA DEM postings.
 */
function microReliefM(body: PlanetaryBody, latDeg: number, lonDeg: number): number {
  const s1 = Math.sin(latDeg * 310.7 + lonDeg * 241.3) * Math.cos(lonDeg * 289.1 - latDeg * 173.9);
  const s2 = Math.sin(latDeg * 920.3 - lonDeg * 811.7) * Math.sin(lonDeg * 743.9 + latDeg * 631.1);
  if (body === 'moon') {
    const crat = Math.abs(Math.sin(latDeg * 195.1 + lonDeg * 157.3) * Math.cos(lonDeg * 213.7));
    return s1 * 18.0 + s2 * 5.5 + (crat < 0.08 ? -14.0 * (0.08 - crat) / 0.08 : 0);
  }
  if (body === 'titan') {
    // Broad sweeping hydrocarbon dunes & smooth river basins
    const dune = Math.sin(latDeg * 95.0 + Math.sin(lonDeg * 28.0) * 1.4);
    return dune * 62.0 + s1 * 34.0 + s2 * 10.0;
  }
  if (body === 'enceladus') {
    // Crisp fractured icy ridges + deep Tiger Stripe canyons near the south pole (lat < -65°)
    const stripeWave = Math.sin(lonDeg * 22.0 + latDeg * 18.0);
    const tigerTrench =
      latDeg < -65 && Math.abs(stripeWave) < 0.24
        ? -340.0 * (1 - Math.abs(stripeWave) / 0.24)
        : 0;
    const ridge = Math.abs(Math.sin(latDeg * 62.0 - lonDeg * 47.0)) * 95.0;
    return tigerTrench + ridge + s1 * 28.0 + s2 * 8.0;
  }
  if (body === 'europa') {
    // Intersecting icy linea double-ridges & fractured chaos ice blocks
    const lineA = Math.exp(-Math.pow(Math.sin(latDeg * 44.0 + lonDeg * 31.0), 2) * 32.0) * 85.0;
    const lineB = Math.exp(-Math.pow(Math.sin(latDeg * 37.0 - lonDeg * 53.0), 2) * 28.0) * 72.0;
    return lineA + lineB + s1 * 26.0 + s2 * 9.0 - 28.0;
  }
  return s1 * 22.0 + s2 * 6.5;
}

function latLonToTile(lat: number, lon: number, z: number): { row: number; col: number; cols: number; rows: number } {
  const cols = 1 << (z + 1);
  const rows = 1 << z;
  const col = ((Math.floor(((lon + 180) / 360) * cols) % cols) + cols) % cols;
  const row = Math.max(0, Math.min(rows - 1, Math.floor(((90 - lat) / 180) * rows)));
  return { row, col, cols, rows };
}

function tileBounds(z: number, row: number, col: number): {
  latNorth: number;
  latSouth: number;
  lonWest: number;
  lonEast: number;
} {
  const cols = 1 << (z + 1);
  const rows = 1 << z;
  const lonWest = (col / cols) * 360 - 180;
  const lonEast = ((col + 1) / cols) * 360 - 180;
  const latNorth = 90 - (row / rows) * 180;
  const latSouth = 90 - ((row + 1) / rows) * 180;
  return { latNorth, latSouth, lonWest, lonEast };
}

function formatWmtsUrl(template: string, z: number, row: number, col: number): string {
  return template
    .replace('{z}', String(z))
    .replace('{row}', String(row))
    .replace('{col}', String(col));
}

export class PlanetaryTerrainManager {
  public readonly group = new THREE.Group();

  private body: PlanetaryBody = 'moon';
  private originLat = 0.6741;
  private originLon = 23.4730;
  private originBaseElevM = -1900;
  private active = false;
  private tickCount = 0;

  private tiles = new Map<string, TerrainTileMesh>();
  private textureCache = new Map<string, TextureCacheEntry>();
  private textureInflight = new Set<string>();
  private demCache = new Map<string, DemTileData>();
  private demInflight = new Set<string>();
  private demStamp = 1;
  private demCanvas: HTMLCanvasElement;
  private demCtx: CanvasRenderingContext2D | null;
  private baseFallbackTex: THREE.CanvasTexture;
  private lastBuildCenterKey = '';
  private onTileProgress?: (loaded: number, total: number) => void;
  private activeInnerTotal = 25;

  private readonly _rayTargets: THREE.Object3D[] = [];
  private readonly _tmpOrigin = new THREE.Vector3();
  private readonly _downVec = new THREE.Vector3(0, -1, 0);
  private readonly _localRay = new THREE.Raycaster();

  constructor(onTileProgress?: (loaded: number, total: number) => void) {
    this.onTileProgress = onTileProgress;
    this.group.visible = false;
    this.demCanvas = document.createElement('canvas');
    this.demCanvas.width = 256;
    this.demCanvas.height = 256;
    this.demCtx = this.demCanvas.getContext('2d', { willReadFrequently: true });

    const fb = document.createElement('canvas');
    fb.width = 64;
    fb.height = 64;
    const fctx = fb.getContext('2d');
    if (fctx) {
      fctx.fillStyle = '#84868a';
      fctx.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 420; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
        const g = 115 + ((i * 29) % 34);
        fctx.fillStyle = `rgb(${g},${g},${g})`;
        fctx.fillRect(Math.abs(x) * 64, Math.abs(y) * 64, 2, 2);
      }
    }
    this.baseFallbackTex = new THREE.CanvasTexture(fb);
    this.baseFallbackTex.colorSpace = THREE.SRGBColorSpace;
  }

  public getBody(): PlanetaryBody {
    return this.body;
  }

  public getConfig(): PlanetConfig {
    return PLANET_CONFIGS[this.body];
  }

  public setVisible(visible: boolean): void {
    this.active = visible;
    this.group.visible = visible;
  }

  public setBodyAndOrigin(
    body: CelestialBody,
    lat: number,
    lon: number,
    baseElevationM: number
  ): void {
    if (body === 'earth') {
      this.setVisible(false);
      return;
    }

    const bodyChanged = this.body !== body;
    this.body = body;
    this.originLat = lat;
    this.originLon = lon;
    this.originBaseElevM = baseElevationM;
    this.active = true;
    this.group.visible = true;

    if (bodyChanged) {
      this.clearMeshes();
      this.textureCache.forEach((e) => e.texture.dispose());
      this.textureCache.clear();
      this.textureInflight.clear();
      this.demCache.clear();
      this.demInflight.clear();
      this.demStamp++;
      this.lastBuildCenterKey = '';
    } else {
      // Shift/rebuild mesh vertices around the new origin
      this.lastBuildCenterKey = '';
    }

    this.rebuildRingIfNeeded(0, 0, true, true);
  }

  public recenterOrigin(lat: number, lon: number, baseElevationM: number): void {
    if (!this.active) return;
    this.originLat = lat;
    this.originLon = lon;
    this.originBaseElevM = baseElevationM;
    this.lastBuildCenterKey = '';
    this.rebuildRingIfNeeded(0, 0, true, true);
  }

  public getLoadingProgress(): { loaded: number; total: number; pending: number } {
    const innerTiles = Array.from(this.tiles.values()).filter((t) => t.tier === 'inner');
    const total = Math.max(1, innerTiles.length || this.activeInnerTotal);
    const loaded = innerTiles.filter((t) => t.mat.map !== this.baseFallbackTex).length;
    return { loaded, total, pending: this.textureInflight.size + this.demInflight.size };
  }

  public update(aircraftPos: THREE.Vector3): void {
    if (!this.active) return;
    this.tickCount++;
    this.rebuildRingIfNeeded(aircraftPos.x, aircraftPos.z, false);

    // Refresh any tile meshes whose DEM resolution improved after async tile decode
    let updatedCount = 0;
    for (const tile of this.tiles.values()) {
      if (tile.lastDemStamp < this.demStamp && updatedCount < 6) {
        this.displaceTileGeometry(tile);
        tile.lastDemStamp = this.demStamp;
        updatedCount++;
      }
    }
  }

  /**
   * Converts local world tangent XZ coordinates back to planet (lat, lon) in degrees
   * using exact 3D great-circle stepping so pole crossings never clamp or distort!
   */
  public localXZToLatLon(x: number, z: number): { lat: number; lon: number } {
    const step = geodesicStepFromOrigin(
      this.originLat,
      this.originLon,
      x,
      z,
      PLANET_CONFIGS[this.body].radiusM
    );
    return { lat: step.lat, lon: step.lon };
  }

  /**
   * Converts planet (lat, lon) into local scene XZ coordinates relative to current origin.
   */
  public latLonToLocalXZ(lat: number, lon: number): { x: number; z: number } {
    const mLat = getMetersPerDegLat(this.body);
    const mLon = getMetersPerDegLon(this.body, this.originLat);
    let dLon = lon - this.originLon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    return {
      x: dLon * mLon,
      z: (this.originLat - lat) * mLat
    };
  }

  /**
   * Samples exact bilinearly interpolated NASA DEM elevation relative to current originBaseElevM,
   * including spherical planet curvature drop so ground collision matches rendered terrain!
   */
  public sampleHeightAt(x: number, z: number): number {
    const { lat, lon } = this.localXZToLatLon(x, z);
    const elevM = this.sampleAbsoluteElevationM(lat, lon);
    const rPlanet = PLANET_CONFIGS[this.body].radiusM;
    const horizDistSq = x * x + z * z;
    const curveDrop =
      horizDistSq < rPlanet * rPlanet * 0.9
        ? rPlanet - Math.sqrt(Math.max(0, rPlanet * rPlanet - horizDistSq))
        : rPlanet * 0.68;
    return elevM - this.originBaseElevM - curveDrop;
  }

  public sampleAbsoluteElevationM(lat: number, lon: number): number {
    const cfg = PLANET_CONFIGS[this.body];
    // Try highest available cached DEM zoom first (inner -> mid -> lower)
    for (let z = cfg.demInnerZoom; z >= 0; z--) {
      const { row, col, cols, rows } = latLonToTile(lat, lon, z);
      const key = `${this.body}_dem_${z}_${row}_${col}`;
      const entry = this.demCache.get(key);
      if (!entry) continue;
      entry.lastUsed = this.tickCount;

      const uTile = ((lon + 180) / 360) * cols - col;
      const vTile = ((90 - lat) / 180) * rows - row;
      const px = THREE.MathUtils.clamp(uTile, 0, 1) * (entry.width - 1);
      const py = THREE.MathUtils.clamp(vTile, 0, 1) * (entry.height - 1);
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      const x1 = Math.min(entry.width - 1, x0 + 1);
      const y1 = Math.min(entry.height - 1, y0 + 1);
      const fx = px - x0;
      const fy = py - y0;

      const p00 = entry.pixels[y0 * entry.width + x0];
      const p10 = entry.pixels[y0 * entry.width + x1];
      const p01 = entry.pixels[y1 * entry.width + x0];
      const p11 = entry.pixels[y1 * entry.width + x1];

      const top = p00 + (p10 - p00) * fx;
      const bot = p01 + (p11 - p01) * fx;
      const norm = (top + (bot - top) * fy) / 255;
      return cfg.demMinM + norm * (cfg.demMaxM - cfg.demMinM) + microReliefM(this.body, lat, lon);
    }
    return this.originBaseElevM + microReliefM(this.body, lat, lon);
  }

  public raycastTerrain(raycaster: THREE.Raycaster, maxDist = 25000): THREE.Vector3 | null {
    if (!this.active || this._rayTargets.length === 0) return null;
    const prevFar = raycaster.far;
    raycaster.far = maxDist;
    const hits = raycaster.intersectObjects(this._rayTargets, false);
    raycaster.far = prevFar;
    if (hits.length > 0) return hits[0].point.clone();

    // Fallback quick vertical step check near origin
    this._tmpOrigin.copy(raycaster.ray.origin);
    this._localRay.set(this._tmpOrigin, this._downVec);
    this._localRay.far = maxDist;
    const downHits = this._localRay.intersectObjects(this._rayTargets, false);
    return downHits.length > 0 ? downHits[0].point.clone() : null;
  }

  private rebuildRingIfNeeded(
    localX: number,
    localZ: number,
    force: boolean,
    forceDisplaceAll = false
  ): void {
    const cfg = PLANET_CONFIGS[this.body];
    const { lat, lon } = this.localXZToLatLon(localX, localZ);

    const innerC = latLonToTile(lat, lon, cfg.imageryInnerZoom);
    const midC = latLonToTile(lat, lon, cfg.imageryMidZoom);
    const globC = latLonToTile(lat, lon, cfg.imageryGlobalZoom);

    const centerKey = `${this.body}_${innerC.row}_${innerC.col}_${midC.row}_${midC.col}_${globC.row}_${globC.col}`;
    if (!force && centerKey === this.lastBuildCenterKey) return;
    this.lastBuildCenterKey = centerKey;

    const needed = new Set<string>();
    const cosLatSafe = Math.max(0.14, Math.cos(THREE.MathUtils.degToRad(lat)));

    // Tier 1: Inner high-res ring (widens longitude span near poles so no pie-slice gaps!)
    const innerRadius = 2;
    const innerColRadius = Math.min(8, Math.max(2, Math.ceil(2 / cosLatSafe)));
    const innerRowStart = lat > 74 ? 0 : Math.max(0, innerC.row - innerRadius);
    const innerRowEnd = lat < -74 ? innerC.rows - 1 : Math.min(innerC.rows - 1, innerC.row + innerRadius);
    for (let r = innerRowStart; r <= innerRowEnd; r++) {
      const nearPolarCap = r === 0 || r === innerC.rows - 1;
      const cStart = nearPolarCap ? 0 : -innerColRadius;
      const cEnd = nearPolarCap ? innerC.cols - 1 : innerColRadius;
      for (let dc = cStart; dc <= cEnd; dc++) {
        const c = nearPolarCap ? dc : ((innerC.col + dc) % innerC.cols + innerC.cols) % innerC.cols;
        const key = `${this.body}_inner_${cfg.imageryInnerZoom}_${r}_${c}`;
        needed.add(key);
        this.ensureTileMesh(key, 'inner', cfg.imageryInnerZoom, r, c, 24, 0, forceDisplaceAll);
      }
    }
    this.activeInnerTotal = Math.max(1, needed.size);

    // Tier 2: Mid ring (full 360° polar cap rows near North/South Poles so zero missing wedges!)
    const midRadius = 2;
    for (let dr = -midRadius; dr <= midRadius; dr++) {
      const r = midC.row + dr;
      if (r < 0 || r >= midC.rows) continue;
      const isPolarRow = r <= 1 || r >= midC.rows - 2;
      if (isPolarRow) {
        for (let c = 0; c < midC.cols; c++) {
          const key = `${this.body}_mid_${cfg.imageryMidZoom}_${r}_${c}`;
          needed.add(key);
          this.ensureTileMesh(key, 'mid', cfg.imageryMidZoom, r, c, 16, -320, forceDisplaceAll);
        }
      } else {
        for (let dc = -midRadius; dc <= midRadius; dc++) {
          const c = ((midC.col + dc) % midC.cols + midC.cols) % midC.cols;
          const key = `${this.body}_mid_${cfg.imageryMidZoom}_${r}_${c}`;
          needed.add(key);
          this.ensureTileMesh(key, 'mid', cfg.imageryMidZoom, r, c, 16, -320, forceDisplaceAll);
        }
      }
    }

    // Tier 3: Global limb shell (full rows at z=1 Moon / z=2 Mars for 50-120 km orbital view!)
    const gRows = globC.rows;
    const gCols = globC.cols;
    for (let r = 0; r < gRows; r++) {
      for (let c = 0; c < gCols; c++) {
        const key = `${this.body}_global_${cfg.imageryGlobalZoom}_${r}_${c}`;
        needed.add(key);
        this.ensureTileMesh(key, 'global', cfg.imageryGlobalZoom, r, c, 10, -1200, forceDisplaceAll);
      }
    }

    // Prune stale tiles
    for (const [key, tile] of this.tiles.entries()) {
      if (!needed.has(key)) {
        this.group.remove(tile.mesh);
        tile.geo.dispose();
        tile.mat.dispose();
        this.tiles.delete(key);
      }
    }

    this._rayTargets.length = 0;
    for (const tile of this.tiles.values()) {
      if (tile.tier === 'inner' || tile.tier === 'mid') {
        this._rayTargets.push(tile.mesh);
      }
    }

    // Prefetch DEM tiles around current location
    this.ensureDemForLatLon(lat, lon, cfg.demInnerZoom, 1);
    this.ensureDemForLatLon(lat, lon, cfg.demMidZoom, 1);
    if (cfg.demMidZoom > 2) this.ensureDemForLatLon(lat, lon, 2, 0);

    // Emit initial progress ping
    const prog = this.getLoadingProgress();
    this.onTileProgress?.(prog.loaded, prog.total);
  }

  private ensureTileMesh(
    key: string,
    tier: 'inner' | 'mid' | 'global',
    z: number,
    row: number,
    col: number,
    segs: number,
    skirtOffsetM: number,
    forceDisplace = false
  ): void {
    const existing = this.tiles.get(key);
    if (existing) {
      if (forceDisplace || existing.lastDemStamp < this.demStamp) {
        this.displaceTileGeometry(existing);
        existing.lastDemStamp = this.demStamp;
      }
      return;
    }

    const cfg = PLANET_CONFIGS[this.body];
    const geo = new THREE.PlaneGeometry(1, 1, segs, segs);
    const texKey = `${this.body}_img_${z}_${row}_${col}`;
    const cached = this.textureCache.get(texKey);
    const initialTex = cached ? cached.texture : this.baseFallbackTex;
    if (cached) cached.lastUsed = this.tickCount;

    const tintMap: Record<PlanetaryBody, number> = {
      moon: 0xe5e7eb,
      mars: 0xf4e4d6,
      titan: 0xe8c796,
      enceladus: 0xf0f8ff,
      europa: 0xf0eadc
    };
    const roughMap: Record<PlanetaryBody, number> = {
      moon: 0.96,
      mars: 0.92,
      titan: 0.90,
      enceladus: 0.62,
      europa: 0.72
    };
    const mat = new THREE.MeshStandardMaterial({
      color: tintMap[this.body] ?? 0xe5e7eb,
      map: initialTex,
      roughness: roughMap[this.body] ?? 0.92,
      metalness: 0.0,
      side: tier === 'global' ? THREE.FrontSide : THREE.DoubleSide,
      polygonOffset: tier !== 'inner',
      polygonOffsetFactor: tier === 'mid' ? 2 : tier === 'global' ? 4 : 0,
      polygonOffsetUnits: tier === 'mid' ? 4 : tier === 'global' ? 8 : 0
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = key;
    mesh.frustumCulled = true;
    // Hide unloaded inner tiles so the real NASA mid tile shows cleanly underneath instead of grey fallback patches!
    mesh.visible = tier !== 'inner' || Boolean(cached);
    mesh.receiveShadow = tier === 'inner';
    mesh.castShadow = false;
    mesh.renderOrder = tier === 'global' ? -2 : tier === 'mid' ? -1 : 0;

    const tile: TerrainTileMesh = {
      key,
      tier,
      z,
      row,
      col,
      mesh,
      mat,
      geo,
      segs,
      skirtOffsetM,
      lastDemStamp: 0
    };

    this.displaceTileGeometry(tile);
    tile.lastDemStamp = this.demStamp;

    this.group.add(mesh);
    this.tiles.set(key, tile);

    if (!cached) {
      this.fetchImageryTexture(texKey, formatWmtsUrl(cfg.imageryUrlTemplate, z, row, col), tile);
    }

    // Request corresponding DEM covering the center of this tile (for inner/mid tiers)
    if (tier !== 'global') {
      const b = tileBounds(z, row, col);
      const midLat = (b.latNorth + b.latSouth) * 0.5;
      const midLon = (b.lonWest + b.lonEast) * 0.5;
      const targetDemZ = tier === 'inner' ? cfg.demInnerZoom : cfg.demMidZoom;
      this.ensureDemForLatLon(midLat, midLon, targetDemZ, 0);
    }
  }

  private displaceTileGeometry(tile: TerrainTileMesh): void {
    const { z, row, col, geo, segs, skirtOffsetM } = tile;
    const b = tileBounds(z, row, col);
    const rPlanet = PLANET_CONFIGS[this.body].radiusM;
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute;

    const latSpan = b.latNorth - b.latSouth;
    const lonSpan = b.lonEast - b.lonWest;
    const stride = segs + 1;
    const oLatR = THREE.MathUtils.degToRad(this.originLat);
    const oLonR = THREE.MathUtils.degToRad(this.originLon);
    const cosOLat = Math.cos(oLatR);
    const sinOLat = Math.sin(oLatR);
    const overlap = tile.tier === 'global' ? 1.0 : 1.004;

    for (let iy = 0; iy < stride; iy++) {
      const v = iy / segs; // 0 = north (top), 1 = south (bottom)
      const vAdj = (v - 0.5) * overlap + 0.5;
      const lat = THREE.MathUtils.clamp(b.latNorth - vAdj * latSpan, -89.99, 89.99);
      const latR = THREE.MathUtils.degToRad(lat);
      const cosLat = Math.cos(latR);
      const sinLat = Math.sin(latR);
      const dLatR = latR - oLatR;
      const sinHalfLat = Math.sin(dLatR * 0.5);
      const sinHalfLatSq = sinHalfLat * sinHalfLat;

      for (let ix = 0; ix < stride; ix++) {
        const u = ix / segs;
        const uAdj = (u - 0.5) * overlap + 0.5;
        const lon = b.lonWest + uAdj * lonSpan;
        const idx = iy * stride + ix;

        const absElev = this.sampleAbsoluteElevationM(lat, lon);
        const lonR = THREE.MathUtils.degToRad(lon);
        const dLonR = lonR - oLonR;
        const sinHalfLon = Math.sin(dLonR * 0.5);

        // Unified exact 64-bit spherical projection (stable half-angle formula!) for ALL 3 tiers:
        // zero hairline cracks, zero tier curvature divergence, zero jitter on recenter!
        const oneMinusPY = 2 * (sinHalfLatSq + cosLat * cosOLat * sinHalfLon * sinHalfLon);
        const pY = 1 - oneMinusPY;
        const pX = cosLat * Math.sin(dLonR);
        const pZ = -(sinLat * cosOLat - cosLat * sinOLat * Math.cos(dLonR));

        const rr = rPlanet + absElev + skirtOffsetM;
        const vx = pX * rr;
        const vy =
          (absElev + skirtOffsetM - this.originBaseElevM) * pY -
          (rPlanet + this.originBaseElevM) * oneMinusPY;
        const vz = pZ * rr;
        posAttr.setXYZ(idx, vx, vy, vz);

        uvAttr.setXY(idx, u, 1 - v);
      }
    }

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
  }

  private fetchImageryTexture(texKey: string, url: string, targetTile: TerrainTileMesh): void {
    if (this.textureInflight.has(texKey)) return;
    this.textureInflight.add(texKey);

    const reqBody = this.body;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.textureInflight.delete(texKey);
      if (this.body !== reqBody) return;

      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 4;
      tex.needsUpdate = true;

      this.textureCache.set(texKey, { texture: tex, lastUsed: this.tickCount });
      this.evictTexturesIfNeeded();

      // Apply to matching live tile(s) and reveal inner tile once real NASA texture is ready
      const tileNow = this.tiles.get(targetTile.key);
      if (tileNow && tileNow.mat) {
        tileNow.mat.map = tex;
        tileNow.mat.needsUpdate = true;
        tileNow.mesh.visible = true;
      }

      const prog = this.getLoadingProgress();
      this.onTileProgress?.(prog.loaded, prog.total);
    };
    img.onerror = () => {
      this.textureInflight.delete(texKey);
    };
    img.src = url;
  }

  private ensureDemForLatLon(lat: number, lon: number, demZ: number, radius: number): void {
    const cfg = PLANET_CONFIGS[this.body];
    if (!cfg.demUrlTemplate) return;
    const z = Math.max(0, Math.min(cfg.demMaxZoom, demZ));
    const center = latLonToTile(lat, lon, z);
    for (let dr = -radius; dr <= radius; dr++) {
      const r = center.row + dr;
      if (r < 0 || r >= center.rows) continue;
      for (let dc = -radius; dc <= radius; dc++) {
        const c = ((center.col + dc) % center.cols + center.cols) % center.cols;
        const key = `${this.body}_dem_${z}_${r}_${c}`;
        if (this.demCache.has(key) || this.demInflight.has(key)) continue;
        this.fetchDemTile(key, z, r, c, formatWmtsUrl(cfg.demUrlTemplate, z, r, c));
      }
    }
  }

  private fetchDemTile(key: string, z: number, row: number, col: number, url: string): void {
    this.demInflight.add(key);
    const reqBody = this.body;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.demInflight.delete(key);
      if (this.body !== reqBody || !this.demCtx) return;

      const w = Math.min(256, img.naturalWidth || 256);
      const h = Math.min(256, img.naturalHeight || 256);
      this.demCanvas.width = w;
      this.demCanvas.height = h;
      this.demCtx.drawImage(img, 0, 0, w, h);
      const rgba = this.demCtx.getImageData(0, 0, w, h).data;
      const pixels = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) {
        pixels[i] = rgba[i * 4]; // Grayscale 8-bit PNG elevation
      }

      this.demCache.set(key, { key, z, row, col, pixels, width: w, height: h, lastUsed: this.tickCount });
      this.evictDemsIfNeeded();
      this.demStamp++;
    };
    img.onerror = () => {
      this.demInflight.delete(key);
    };
    img.src = url;
  }

  private evictTexturesIfNeeded(): void {
    if (this.textureCache.size <= MAX_TEXTURE_CACHE) return;
    const activeMaps = new Set<THREE.Texture>();
    for (const tile of this.tiles.values()) {
      if (tile.mat.map) activeMaps.add(tile.mat.map);
    }
    const entries = Array.from(this.textureCache.entries()).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [k, e] of entries) {
      if (this.textureCache.size <= MAX_TEXTURE_CACHE) break;
      if (activeMaps.has(e.texture)) continue;
      e.texture.dispose();
      this.textureCache.delete(k);
    }
  }

  private evictDemsIfNeeded(): void {
    if (this.demCache.size <= MAX_DEM_CACHE) return;
    const entries = Array.from(this.demCache.entries()).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [k] of entries) {
      if (this.demCache.size <= MAX_DEM_CACHE) break;
      this.demCache.delete(k);
    }
  }

  private clearMeshes(): void {
    for (const tile of this.tiles.values()) {
      this.group.remove(tile.mesh);
      tile.geo.dispose();
      tile.mat.dispose();
    }
    this.tiles.clear();
    this._rayTargets.length = 0;
  }

  public dispose(): void {
    this.clearMeshes();
    this.textureCache.forEach((e) => e.texture.dispose());
    this.textureCache.clear();
    this.demCache.clear();
    this.baseFallbackTex.dispose();
  }
}
