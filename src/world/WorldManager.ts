import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import {
  CesiumIonAuthPlugin,
  GLTFExtensionsPlugin,
  GoogleCloudAuthPlugin,
  ReorientationPlugin
} from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { getCloudPuffTexture, getRunwayTexture } from '../aircraft/ProceduralTextures';
import { CelestialBody, LiveWeatherState, TilesQuality } from '../types';
import { getPresetWeather, SolarState } from './LiveEnvironment';
import { getPlanetRadiusM, PLANET_CONFIGS } from './PlanetaryData';
import { PlanetaryTerrainManager } from './PlanetaryTerrainManager';
import { buildRealCelestialSky, RealCelestialSky } from './RealStarCatalog';

export interface WorldLoadOptions {
  googleMapsApiKey: string;
  celestialBody?: CelestialBody;
  cesiumIonToken?: string;
  lat: number;
  lon: number;
  baseElevationM: number;
  tilesQuality: TilesQuality;
  onStatus?: (msg: string, isGoogleTiles: boolean) => void;
  onFallbackToProcedural?: (reason: string, isQuotaLimit: boolean) => void;
  onDebugLog?: (event: string, data: Record<string, unknown>) => void;
}

const QUOTA_STORAGE_KEY = 'fszoom_google_quota_exhausted_v1';
const rootQuotaCooldownUntil = new Map<string, number>();

// Clear any stale 24h localStorage lockout written by pre-v3.3.0 transient child-tile 429 bursts!
try {
  localStorage.removeItem(QUOTA_STORAGE_KEY);
} catch {
  // ignore storage errors
}

function getPacificDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function keyFingerprint(key: string): string {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

// Smooth EGM96 geoid undulation (WGS84 ellipsoid height of 0 m Mean Sea Level)
// so ocean animations align accurately with Google 3D Tiles water surfaces worldwide.
const GEOID_CTRL_PTS: ReadonlyArray<[number, number, number]> = [
  [-33.85, 151.22, 22],   // Sydney
  [-27.47, 153.40, 40],   // Brisbane / Gold Coast
  [-16.92, 145.78, 62],   // Cairns / PNG
  [-37.85, 144.96, 6],    // Melbourne
  [-42.88, 147.33, -4],   // Hobart
  [-34.93, 138.60, -6],   // Adelaide
  [-31.95, 115.86, -28],  // Perth
  [-12.46, 130.85, 50],   // Darwin
  [-36.85, 174.76, 30],   // Auckland / NZ
  [-41.29, 174.78, 16],   // Wellington / South Island NZ
  [51.50, -0.04, 47],     // UK / English Channel
  [64.15, -21.94, 65],    // Iceland
  [43.00, 12.00, 44],     // Continental Europe / Med
  [37.83, -122.50, -33],  // US West Coast
  [40.69, -74.03, -32],   // US East Coast
  [21.31, -157.86, 15],   // Hawaii
  [35.62, 139.78, 36],    // Japan / Tokyo
  [8.00, 78.00, -95],     // India / Sri Lanka
  [-33.92, 18.42, 30],    // South Africa
  [-33.45, -71.60, 20],   // Chile / West South America
  [-14.20, -38.50, -10]   // Brazil / Atlantic South America
];

function estimateGeoidUndulationM(latDeg: number, lonDeg: number): number {
  const latR = THREE.MathUtils.degToRad(latDeg);
  const lonR = THREE.MathUtils.degToRad(lonDeg);
  const sLat = Math.sin(latR);
  const cLat = Math.cos(latR);
  let wSum = 0;
  let vSum = 0;
  for (let i = 0; i < GEOID_CTRL_PTS.length; i++) {
    const [pLat, pLon, val] = GEOID_CTRL_PTS[i];
    const pLatR = THREE.MathUtils.degToRad(pLat);
    const pLonR = THREE.MathUtils.degToRad(pLon);
    const cosAng = Math.max(-1, Math.min(1, sLat * Math.sin(pLatR) + cLat * Math.cos(pLatR) * Math.cos(lonR - pLonR)));
    const ang = Math.acos(cosAng);
    const w = Math.exp(-(ang * ang) / 0.012) + 0.0001;
    wSum += w;
    vSum += w * val;
  }
  return THREE.MathUtils.clamp(vSum / Math.max(1e-6, wSum), -105, 85);
}

function isRootQuotaCoolingDown(apiKey: string): boolean {
  const until = rootQuotaCooldownUntil.get(keyFingerprint(apiKey)) ?? 0;
  return Date.now() < until;
}

function markRootQuotaCooldown(apiKey: string): void {
  // Short in-memory 60s cooldown ONLY when root.json itself returns HTTP 429 (never persisted across reloads!)
  rootQuotaCooldownUntil.set(keyFingerprint(apiKey), Date.now() + 60_000);
}

export class WorldManager {
  public readonly group = new THREE.Group();
  public isUsingGoogleTiles = false;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;

  private tilesRenderer: TilesRenderer | null = null;
  private reorientationPlugin: ReorientationPlugin | null = null;
  private dracoLoader: DRACOLoader | null = null;
  private currentQuality: TilesQuality = 'high';
  private currentApiKey = '';
  private currentBody: CelestialBody = 'earth';
  private planetaryTerrain: PlanetaryTerrainManager;
  private earthriseGroup: THREE.Group | null = null;
  private earthriseMesh: THREE.Mesh | null = null;
  private saturnGroup: THREE.Group | null = null;
  private saturnMesh: THREE.Mesh | null = null;
  private jupiterGroup: THREE.Group | null = null;
  private jupiterMesh: THREE.Mesh | null = null;
  private cryoGeysers: THREE.Points | null = null;
  private cryoPos: Float32Array | null = null;
  private cryoSeeds: Float32Array | null = null;
  private planetaryLoadProgress = 1;
  private currentOriginLat = -33.8445;
  private currentOriginLon = 151.2215;
  private currentBaseElevM = 0;
  private lastLoadSignature = '';
  private debugLog?: (event: string, data: Record<string, unknown>) => void;
  private proceduralGroup: THREE.Group | null = null;
  private proceduralOceanMesh: THREE.Mesh | null = null;
  private magratheaGroup: THREE.Group | null = null;
  private magratheaOcean: THREE.Mesh | null = null;
  private magratheaActive = false;
  private magratheaSeed = 42;
  private magratheaBiomeName = '';
  private magratheaLabels: Array<{ name: string; x: number; y: number; z: number }> = [];
  private skyMesh: THREE.Mesh | null = null;
  private skyUniforms: {
    zenithColor: { value: THREE.Color };
    midSkyColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    groundHazeColor: { value: THREE.Color };
    sunColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    moonDir: { value: THREE.Vector3 };
    nightFactor: { value: number };
    overcastFactor: { value: number };
    lightningFlash: { value: number };
    uHorizonDip: { value: number };
    uSpaceFactor: { value: number };
  } | null = null;
  private horizonSkirtMesh: THREE.Mesh | null = null;
  private horizonSkirtUniforms: {
    uCenterXZ: { value: THREE.Vector2 };
    uMaxRadius: { value: number };
    uSeaColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uWaterEnabled: { value: number };
  } | null = null;
  private celestialSky: RealCelestialSky | null = null;
  private baseStarVis = 0;
  private baseMilkyWayVis = 0;
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private sceneFog: THREE.FogExp2 | null = null;
  private baseFogDensity = 0.0000045;
  private cloudsMesh: THREE.InstancedMesh | null = null;
  private cloudUniforms: {
    uCloudTex: { value: THREE.Texture };
    uTopColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunGlowColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uCloudCover: { value: number };
    uOvercast: { value: number };
    uFogDensity: { value: number };
    uLightning: { value: number };
    uCloudScroll: { value: THREE.Vector2 };
    uCloudCenter: { value: THREE.Vector2 };
  } | null = null;
  private rainLines: THREE.LineSegments | null = null;
  private rainMat: THREE.LineBasicMaterial | null = null;
  private rainSeeds: Float32Array | null = null;
  private oceanUniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uDeepColor: { value: THREE.Color };
    uShallowColor: { value: THREE.Color };
    uSkyReflectColor: { value: THREE.Color };
    uSunSpecColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
  } | null = null;
  private papiLights: THREE.MeshBasicMaterial[] = [];
  private runwayEdgeLightsMat: THREE.MeshBasicMaterial | null = null;
  private proceduralRunwayGroup: THREE.Group | null = null;
  private showProceduralRunway = false;
  private tileBasicMaterials = new Set<THREE.MeshBasicMaterial>();
  private tileTintColor = new THREE.Color(0xffffff);
  private readonly _waterCamPos = new THREE.Vector3();
  private readonly waterTileUniforms = {
    uWaterTime: { value: 0 },
    uWaterEnabled: { value: 1.0 },
    uWaterSunDir: { value: new THREE.Vector3(0.45, 0.48, -0.75).normalize() },
    uWaterSunColor: { value: new THREE.Color(0xfff5de) },
    uWaterSkyColor: { value: new THREE.Color(0xbfe4ff) },
    uWaterWindDir: { value: new THREE.Vector2(0.7, 0.7) },
    uWaterWindSpeed: { value: 6.0 },
    uSeaLevelY: { value: -22.0 },
    uWaterCamPos: { value: new THREE.Vector3() },
    uWaterScrollXZ: { value: new THREE.Vector2(0, 0) },
    uWaterNight: { value: 0.0 },
    uWaterAltFade: { value: 1.0 }
  };
  private currentWeather: LiveWeatherState = getPresetWeather('partly_cloudy');
  private currentNightFactor = 0;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private skyEnvRT: THREE.WebGLRenderTarget | null = null;
  private skyEnvCanvas: HTMLCanvasElement | null = null;
  private lastEnvSig = '';
  private onEnvMapUpdated?: (envMap: THREE.Texture | null) => void;
  private lightningCooldown = 5.5;
  private lightningFlash = 0;
  private onLightningCallback?: () => void;

  private readonly raycaster = new THREE.Raycaster();
  private readonly downVec = new THREE.Vector3(0, -1, 0);
  private readonly rayOrigin = new THREE.Vector3();
  private readonly tmpBox = new THREE.Box3();
  private readonly candidateScenes: THREE.Object3D[] = [];
  private lastGroundSample = 0;
  private groundSampleAccum = 0;
  private elapsedTime = 0;
  private readonly isMobileVr: boolean;
  private readonly isQuest1: boolean;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    const ua = navigator.userAgent;
    this.isMobileVr = /OculusBrowser|Quest|Mobile VR/i.test(ua);
    const devMem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
    // Quest 1 reports "Quest" without "Quest 2/3/Pro" (or <= 4 GB RAM on mobile VR)
    this.isQuest1 =
      this.isMobileVr &&
      ((/Quest\b/i.test(ua) && !/Quest\s*[234]|Quest\s*Pro/i.test(ua)) || devMem <= 4);
    this.scene.add(this.group);

    this.planetaryTerrain = new PlanetaryTerrainManager((loaded, total) => {
      this.planetaryLoadProgress = total > 0 ? loaded / total : 1;
    });
    this.group.add(this.planetaryTerrain.group);

    this.buildSkyAndLighting();
    this.buildEarthrise();
    this.buildSaturnInSky();
    this.buildJupiterInSky();
    this.buildCryoGeysers();
    this.buildHorizonSkirt();
    this.buildVolumetricClouds();
    this.buildRainSystem();
  }

  public getCelestialBody(): CelestialBody {
    return this.currentBody;
  }

  public getPlanetaryTerrain(): PlanetaryTerrainManager {
    return this.planetaryTerrain;
  }

  private createSkyPlanetMaterial(
    tex: THREE.Texture,
    limbColorHex: number,
    minShadow = 0.24
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      depthTest: true,
      fog: false,
      uniforms: {
        uMap: { value: tex },
        uLimbColor: { value: new THREE.Color(limbColorHex) },
        uMinShadow: { value: minShadow }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uLimbColor;
        uniform float uMinShadow;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vec3 baseCol = texture2D(uMap, vUv).rgb;
          vec3 N = normalize(vNormalV);
          vec3 V = normalize(vViewPos);
          // Consistent sunlit 3D crescent/gibbous lighting from upper-front-left
          vec3 L = normalize(vec3(-0.55, 0.42, 0.72));
          float diff = max(dot(N, L), 0.0);
          float lit = mix(uMinShadow, 1.18, smoothstep(-0.08, 0.88, diff));
          float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 col = baseCol * lit + uLimbColor * fres * (0.28 + diff * 0.22);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
  }

  private buildEarthrise(): void {
    const grp = new THREE.Group();
    grp.visible = false;
    grp.renderOrder = -95;

    // Procedural blue-marble Earth texture (zero external requests, crisp in VR!)
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#eef6ff');
      grad.addColorStop(0.12, '#1f5ea8');
      grad.addColorStop(0.5, '#0b3e7e');
      grad.addColorStop(0.88, '#1a569e');
      grad.addColorStop(1, '#eef6ff');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#3b8c52';
      const blobs: Array<[number, number, number, number]> = [
        [62, 46, 26, 16],
        [78, 76, 16, 22],
        [134, 44, 24, 18],
        [142, 68, 18, 22],
        [192, 48, 30, 17],
        [208, 86, 16, 11]
      ];
      for (const [bx, by, rx, ry] of blobs) {
        ctx.beginPath();
        ctx.ellipse(bx, by, rx, ry, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#b99c6b';
      ctx.beginPath();
      ctx.ellipse(140, 52, 16, 9, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      for (let i = 0; i < 28; i++) {
        const cx = (i * 53) % 256;
        const cy = 14 + ((i * 37) % 100);
        const rw = 14 + (i % 5) * 7;
        const rh = 2.5 + (i % 3) * 1.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rw, rh, (i % 4) * 0.15 - 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const earthGeo = new THREE.SphereGeometry(2400, 32, 24);
    const earthMat = this.createSkyPlanetMaterial(tex, 0x60a5fa, 0.24);
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthMesh.rotation.z = THREE.MathUtils.degToRad(23.4);
    earthMesh.renderOrder = -95;
    this.earthriseMesh = earthMesh;
    grp.add(earthMesh);

    const haloGeo = new THREE.SphereGeometry(2620, 28, 20);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.22,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.renderOrder = -96;
    grp.add(halo);

    this.earthriseGroup = grp;
    this.scene.add(grp);
  }

  private buildSaturnInSky(): void {
    const grp = new THREE.Group();
    grp.visible = false;
    grp.renderOrder = -94;

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const bands: Array<[number, string]> = [
        [0.0, '#78684c'],
        [0.12, '#cbb486'],
        [0.24, '#e6d3a7'],
        [0.36, '#c2a673'],
        [0.48, '#f0dfb4'],
        [0.60, '#d3b884'],
        [0.72, '#e2cd9d'],
        [0.86, '#a99062'],
        [1.0, '#6d5e43']
      ];
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      for (const [stop, color] of bands) grad.addColorStop(stop, color);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 128);
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,248,220,0.12)' : 'rgba(92,68,36,0.12)';
        ctx.fillRect(0, (i * 128) / 24, 256, 2.5);
      }
    }
    const satTex = new THREE.CanvasTexture(c);
    satTex.colorSpace = THREE.SRGBColorSpace;

    const body = new THREE.Mesh(
      new THREE.SphereGeometry(4200, 32, 24),
      this.createSkyPlanetMaterial(satTex, 0xfde68a, 0.24)
    );
    body.renderOrder = -94;
    this.saturnMesh = body;
    grp.add(body);

    // Concentric translucent multi-band rings with Cassini Division!
    const rc = document.createElement('canvas');
    rc.width = 512;
    rc.height = 16;
    const rctx = rc.getContext('2d');
    if (rctx) {
      for (let x = 0; x < 512; x++) {
        const t = x / 511; // 0 = inner edge, 1 = outer edge
        let alpha = 0;
        let r = 225, g = 205, b = 166;
        if (t > 0.06 && t < 0.22) {
          alpha = 0.24 + 0.1 * Math.sin(t * 160);
          r = 185; g = 170; b = 148;
        } else if (t >= 0.22 && t < 0.56) {
          alpha = 0.84 + 0.12 * Math.sin(t * 210);
          r = 242; g = 226; b = 186;
        } else if (t >= 0.56 && t < 0.63) {
          // Cassini Division gap
          alpha = 0.05;
        } else if (t >= 0.63 && t < 0.92) {
          alpha = 0.56 + 0.14 * Math.cos(t * 190);
          r = 218; g = 202; b = 170;
        }
        rctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        rctx.fillRect(x, 0, 1, 16);
      }
    }
    const ringTex = new THREE.CanvasTexture(rc);
    ringTex.colorSpace = THREE.SRGBColorSpace;
    const ringGeo = new THREE.RingGeometry(5200, 10800, 64);
    const pos = ringGeo.attributes.position as THREE.BufferAttribute;
    const uv = ringGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const dist = Math.hypot(pos.getX(i), pos.getY(i));
      uv.setXY(i, THREE.MathUtils.clamp((dist - 5200) / (10800 - 5200), 0, 1), 0.5);
    }
    uv.needsUpdate = true;
    const rings = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        map: ringTex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        fog: false
      })
    );
    rings.rotation.x = Math.PI / 2;
    rings.renderOrder = -93;
    grp.add(rings);

    grp.rotation.set(THREE.MathUtils.degToRad(26), THREE.MathUtils.degToRad(12), THREE.MathUtils.degToRad(-18));
    this.saturnGroup = grp;
    this.scene.add(grp);
  }

  private buildJupiterInSky(): void {
    const grp = new THREE.Group();
    grp.visible = false;
    grp.renderOrder = -94;

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const bands: Array<[number, string]> = [
        [0.0, '#6e6456'],
        [0.14, '#c7ab88'],
        [0.24, '#a66d48'],
        [0.34, '#e6d7bd'],
        [0.44, '#c48356'],
        [0.54, '#f0e2c8'],
        [0.64, '#a35d3a'],
        [0.74, '#dbc6a4'],
        [0.86, '#9c7858'],
        [1.0, '#5a5046']
      ];
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      for (const [stop, color] of bands) grad.addColorStop(stop, color);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 128);
      // Swirling turbulence streaks
      for (let i = 0; i < 36; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,244,225,0.16)' : 'rgba(130,68,38,0.18)';
        ctx.fillRect(0, (i * 128) / 36, 256, 2);
      }
      // Great Red Spot!
      ctx.fillStyle = '#c85432';
      ctx.beginPath();
      ctx.ellipse(148, 82, 20, 10, -0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e5885c';
      ctx.beginPath();
      ctx.ellipse(146, 81, 11, 5, -0.06, 0, Math.PI * 2);
      ctx.fill();
    }
    const jTex = new THREE.CanvasTexture(c);
    jTex.colorSpace = THREE.SRGBColorSpace;

    const jupMesh = new THREE.Mesh(
      new THREE.SphereGeometry(5200, 32, 24),
      this.createSkyPlanetMaterial(jTex, 0xfdba74, 0.24)
    );
    jupMesh.renderOrder = -94;
    this.jupiterMesh = jupMesh;
    grp.add(jupMesh);

    this.jupiterGroup = grp;
    this.scene.add(grp);
  }

  private buildCryoGeysers(): void {
    const count = 360;
    const vents: Array<[number, number]> = [
      [-180, -480],
      [210, -760],
      [-520, -1100],
      [480, -1350],
      [40, -1620]
    ];
    const pos = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 5); // ventX, ventZ, phase, speed, spread
    for (let i = 0; i < count; i++) {
      const v = vents[i % vents.length];
      seeds[i * 5 + 0] = v[0] + (Math.random() - 0.5) * 48;
      seeds[i * 5 + 1] = v[1] + (Math.random() - 0.5) * 48;
      seeds[i * 5 + 2] = Math.random();
      seeds[i * 5 + 3] = 0.14 + Math.random() * 0.16;
      seeds[i * 5 + 4] = (Math.random() - 0.5) * 0.16;
      pos[i * 3 + 0] = seeds[i * 5 + 0];
      pos[i * 3 + 1] = seeds[i * 5 + 2] * 1100;
      pos[i * 3 + 2] = seeds[i * 5 + 1];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      map: getCloudPuffTexture(),
      size: 46,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      fog: false
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    this.cryoPos = pos;
    this.cryoSeeds = seeds;
    this.cryoGeysers = pts;
    this.scene.add(pts);
  }

  public setOnLightning(cb: () => void): void {
    this.onLightningCallback = cb;
  }

  public getNightFactor(): number {
    return this.currentNightFactor;
  }

  public getCurrentWeather(): LiveWeatherState {
    return this.currentWeather;
  }

  public resetGroundSample(): void {
    this.lastGroundSample = 0;
    this.groundSampleAccum = 1;
  }

  private buildSkyAndLighting(): void {
    const sunDir = new THREE.Vector3(0.45, 0.48, -0.75).normalize();
    const moonDir = new THREE.Vector3(-0.45, 0.45, 0.75).normalize();

    this.skyUniforms = {
      zenithColor: { value: new THREE.Color(0x0b4384) },
      midSkyColor: { value: new THREE.Color(0x2f82cb) },
      horizonColor: { value: new THREE.Color(0xbfe4ff) },
      groundHazeColor: { value: new THREE.Color(0x4a769c) },
      sunColor: { value: new THREE.Color(0xfff4d6) },
      sunDir: { value: sunDir.clone() },
      moonDir: { value: moonDir.clone() },
      nightFactor: { value: 0 },
      overcastFactor: { value: 0 },
      lightningFlash: { value: 0 },
      uHorizonDip: { value: 0 },
      uSpaceFactor: { value: 0 }
    };

    // Dynamic atmospheric Rayleigh + Mie scatter sky dome with sunrise/sunset, twilight, moon, cirrus & storm flashes
    const skyGeo = new THREE.SphereGeometry(80000, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 zenithColor;
        uniform vec3 midSkyColor;
        uniform vec3 horizonColor;
        uniform vec3 groundHazeColor;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        uniform vec3 moonDir;
        uniform float nightFactor;
        uniform float overcastFactor;
        uniform float lightningFlash;
        uniform float uHorizonDip;
        uniform float uSpaceFactor;
        varying vec3 vWorldDir;
        void main() {
          vec3 d = normalize(vWorldDir);
          float h = d.y - uHorizonDip;
          vec3 skyCol;
          if (h >= 0.0) {
            vec3 deepZenith = mix(zenithColor, vec3(0.01, 0.02, 0.06), uSpaceFactor);
            vec3 lowMix = mix(horizonColor, midSkyColor, smoothstep(0.0, 0.24, h));
            skyCol = mix(lowMix, deepZenith, pow(clamp(h, 0.0, 1.0), 0.58));
            // Subtle high-altitude cirrus veil (fades out at night & in heavy overcast)
            float cirrus = sin(d.x * 16.0 + d.z * 9.0) * cos(d.z * 14.0 - d.x * 7.0);
            float cirrusMask = smoothstep(0.35, 0.9, cirrus) * smoothstep(0.08, 0.45, h) * (1.0 - smoothstep(0.55, 0.95, h));
            skyCol += sunColor * cirrusMask * 0.11 * (1.0 - nightFactor * 0.85) * (1.0 - overcastFactor * 0.6);
            // Smooth Rayleigh atmospheric limb band right along the curved Earth horizon
            skyCol = mix(skyCol, horizonColor, (1.0 - smoothstep(0.0, 0.045, h)) * 0.45);
          } else {
            skyCol = mix(horizonColor, groundHazeColor, smoothstep(0.0, -0.22, h));
          }

          vec3 sDir = normalize(sunDir);
          float sunAmt = max(dot(d, sDir), 0.0);
          float sunVis = (1.0 - overcastFactor * 0.82) * smoothstep(-0.10, 0.05, sDir.y);
          // Warm Mie horizon scattering + crisp solar disc
          skyCol += sunColor * pow(sunAmt, 6.0) * 0.28 * sunVis;
          skyCol += sunColor * pow(sunAmt, 160.0) * 1.45 * sunVis * smoothstep(-0.02, 0.04, h);

          // Glowing moon & lunar halo at night / twilight
          if (nightFactor > 0.08) {
            float moonAmt = max(dot(d, normalize(moonDir)), 0.0);
            float moonVis = nightFactor * (1.0 - overcastFactor * 0.85) * smoothstep(-0.01, 0.05, h);
            skyCol += vec3(0.68, 0.78, 0.95) * pow(moonAmt, 18.0) * 0.18 * moonVis;
            skyCol += vec3(0.95, 0.97, 1.0) * smoothstep(0.99945, 0.99985, moonAmt) * 1.35 * moonVis;
          }

          // Storm lightning sky illumination
          skyCol += vec3(0.68, 0.78, 0.96) * lightningFlash * 0.55 * smoothstep(-0.05, 0.4, h);

          gl_FragColor = vec4(skyCol, 1.0);
        }
      `
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.renderOrder = -100;
    this.scene.add(this.skyMesh);

    // Astronomically accurate J2000 star catalog, constellations & Milky Way dome
    this.celestialSky = buildRealCelestialSky(74000);
    this.scene.add(this.celestialSky.group);

    this.hemiLight = new THREE.HemisphereLight(0xd6eeff, 0x3b4f62, 1.2);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.9);
    this.sunLight.position.copy(sunDir).multiplyScalar(900);
    this.scene.add(this.sunLight);

    this.sceneFog = new THREE.FogExp2(0xadd6f6, 0.0000045);
    this.scene.fog = this.sceneFog;
  }

  /**
   * 128-segment Curved WGS84 Planetary Horizon Skirt:
   * Seamlessly extends distant Earth curvature out to the true spherical limb so jagged
   * rectangular 3D Tile boundaries dissolve into a mathematically smooth curved horizon.
   */
  private buildHorizonSkirt(): void {
    const segTheta = 128;
    const segR = 28;
    const positions = new Float32Array((segR + 1) * (segTheta + 1) * 3);
    const indices: number[] = [];

    let p = 0;
    for (let ri = 0; ri <= segR; ri++) {
      const t = ri / segR;
      for (let ti = 0; ti <= segTheta; ti++) {
        const theta = (ti / segTheta) * Math.PI * 2;
        positions[p++] = Math.cos(theta);
        positions[p++] = t;
        positions[p++] = Math.sin(theta);
      }
    }
    const stride = segTheta + 1;
    for (let ri = 0; ri < segR; ri++) {
      for (let ti = 0; ti < segTheta; ti++) {
        const a = ri * stride + ti;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);

    this.horizonSkirtUniforms = {
      uCenterXZ: { value: new THREE.Vector2(0, 0) },
      uMaxRadius: { value: 260000 },
      uSeaColor: { value: new THREE.Color(0x2a567a) },
      uFogColor: { value: new THREE.Color(0xadd6f6) },
      uFogDensity: { value: 0.0000045 },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.48, -0.75).normalize() },
      uSunColor: { value: new THREE.Color(0xfff5de) },
      uWaterEnabled: { value: 1.0 }
    };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
      side: THREE.FrontSide,
      uniforms: this.horizonSkirtUniforms,
      vertexShader: `
        uniform vec2 uCenterXZ;
        uniform float uMaxRadius;
        varying float vDist;
        varying float vRadialFrac;
        varying vec3 vWorldPos;
        void main() {
          float t = position.y;
          float r = mix(14000.0, uMaxRadius, t * t);
          float wx = uCenterXZ.x + position.x * r;
          float wz = uCenterXZ.y + position.z * r;
          const float R = 6371000.0;
          float d2 = min(wx * wx + wz * wz, R * R * 0.995);
          float sphereY = sqrt(max(0.0, R * R - d2)) - R;
          float drop = mix(380.0, 40.0, smoothstep(14000.0, 140000.0, r));
          vec4 worldPos = vec4(wx, sphereY - drop, wz, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mvPos = modelViewMatrix * worldPos;
          vDist = length(mvPos.xyz);
          vRadialFrac = t;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uSeaColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uWaterEnabled;
        varying float vDist;
        varying float vRadialFrac;
        varying vec3 vWorldPos;
        void main() {
          vec3 sea = uSeaColor;
          if (uWaterEnabled > 0.5) {
            float swell = sin((vWorldPos.x * 0.7 + vWorldPos.z * 0.7) * 0.0022 - uTime * 0.48);
            sea *= (1.0 + swell * 0.02 * (1.0 - vRadialFrac));
            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            vec3 refl = reflect(-normalize(uSunDir), vec3(0.0, 1.0, 0.0));
            float glint = pow(max(dot(refl, viewDir), 0.0), 18.0);
            sea += uSunColor * glint * 0.22 * (1.0 - vRadialFrac * 0.85);
          }
          float fogFactor = 1.0 - exp(-pow(vDist * uFogDensity, 2.0));
          float limbBlend = smoothstep(0.84, 0.98, vRadialFrac);
          vec3 col = mix(sea, uFogColor, clamp(max(fogFactor, limbBlend), 0.0, 1.0));
          float innerAlpha = smoothstep(0.0, 0.14, vRadialFrac);
          float outerFade = 1.0 - smoothstep(0.95, 1.0, vRadialFrac);
          gl_FragColor = vec4(col, innerAlpha * outerFade);
        }
      `
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -40;
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.horizonSkirtMesh = mesh;
    this.scene.add(mesh);
  }

  /**
   * High-efficiency Volumetric-Style Cumulus Cloud Field:
   * Renders 420–620 stereo-correct camera-facing FBM billowing cloud puffs in ONE single GPU draw call!
   * Features Beer-Lambert top/base self-shadowing, sunlit silver-lining forward scattering,
   * smooth fly-through fade, dynamic weather coverage, and storm lightning internal glow.
   */
  private buildVolumetricClouds(): void {
    const clusterCount = this.isMobileVr ? 46 : 64;
    const puffsPerCluster = this.isMobileVr ? 9 : 10;
    const totalPuffs = clusterCount * puffsPerCluster;

    const planeGeo = new THREE.PlaneGeometry(1, 1);
    const puffMeta = new Float32Array(totalPuffs * 4); // [size, heightInCloud(0..1), spinRad, coverageThreshold(0..1)]

    this.cloudUniforms = {
      uCloudTex: { value: getCloudPuffTexture() },
      uTopColor: { value: new THREE.Color(0xfffdf8) },
      uBottomColor: { value: new THREE.Color(0x88a4c2) },
      uSunGlowColor: { value: new THREE.Color(0xffe8c2) },
      uFogColor: { value: new THREE.Color(0xadd6f6) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.48, -0.75).normalize() },
      uCloudCover: { value: 0.48 },
      uOvercast: { value: 0.0 },
      uFogDensity: { value: 0.0000045 },
      uLightning: { value: 0.0 },
      uCloudScroll: { value: new THREE.Vector2(0, 0) },
      uCloudCenter: { value: new THREE.Vector2(0, 0) }
    };

    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.cloudUniforms,
      vertexShader: `
        attribute vec4 aPuffMeta;
        uniform vec3 uSunDir;
        uniform float uCloudCover;
        uniform float uOvercast;
        uniform vec2 uCloudScroll;
        uniform vec2 uCloudCenter;
        varying vec2 vUv;
        varying float vHeightNorm;
        varying float vDist;
        varying float vHorizDist;
        varying float vPuffVis;
        varying float vSunForward;

        void main() {
          vUv = uv;
          vHeightNorm = aPuffMeta.y;

          // Smoothly reveal more cloud banks as weather transitions from Clear -> Overcast -> Storm
          float vis = smoothstep(aPuffMeta.w - 0.14, aPuffMeta.w + 0.08, uCloudCover);
          vPuffVis = vis;

          vec4 basePos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          const float CLOUD_SPAN = 19000.0;
          const float CLOUD_HALF = 9500.0;
          vec2 relXZ = basePos.xz + uCloudScroll - uCloudCenter;
          relXZ = mod(relXZ + CLOUD_HALF, CLOUD_SPAN) - CLOUD_HALF;
          vHorizDist = length(relXZ);
          vec4 worldCenter = vec4(uCloudCenter.x + relXZ.x, basePos.y, uCloudCenter.y + relXZ.y, 1.0);
          vec4 mvCenter = viewMatrix * worldCenter;
          vDist = max(1.0, -mvCenter.z);

          vec3 toPuff = normalize(worldCenter.xyz - cameraPosition);
          vSunForward = dot(toPuff, normalize(uSunDir));

          // Stereo-correct view-space billboarding with per-puff spin and thicker overcast/rain swell
          float puffSize = aPuffMeta.x * (1.0 + uOvercast * 0.72) * step(0.01, vis);
          float c = cos(aPuffMeta.z);
          float s = sin(aPuffMeta.z);
          vec2 rotated = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          mvCenter.xy += rotated * puffSize;

          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: `
        uniform sampler2D uCloudTex;
        uniform vec3 uTopColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uFogColor;
        uniform float uOvercast;
        uniform float uFogDensity;
        uniform float uLightning;
        varying vec2 vUv;
        varying float vHeightNorm;
        varying float vDist;
        varying float vHorizDist;
        varying float vPuffVis;
        varying float vSunForward;

        void main() {
          if (vPuffVis < 0.01) discard;
          vec4 tex = texture2D(uCloudTex, vUv);
          float nearFade = smoothstep(32.0, 190.0, vDist);
          float farFade = 1.0 - smoothstep(6600.0, 9100.0, vHorizDist);
          float alpha = tex.a * vPuffVis * nearFade * farFade * (0.78 + uOvercast * 0.18);
          if (alpha < 0.015) discard;

          // Volumetric top-to-base shading + billowing FBM micro-relief
          float lightMix = clamp(
            vHeightNorm * 0.48 + tex.r * 0.44 + (tex.g - 0.5) * 0.24 - tex.b * uOvercast * 0.22,
            0.0,
            1.0
          );
          vec3 col = mix(uBottomColor, uTopColor, lightMix);

          // Henyey-Greenstein silver-lining edge glow when looking toward the sun
          float silverLining = pow(max(vSunForward, 0.0), 5.0) * (1.0 - tex.b * 0.62) * (1.0 - uOvercast * 0.55);
          col += uSunGlowColor * silverLining * 0.55;

          // Internal thundercloud lightning glow
          col += vec3(0.75, 0.86, 1.0) * uLightning * (0.35 + tex.r * 0.55);

          float fogFactor = 1.0 - exp(-pow(vDist * (uFogDensity * 1.15), 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.88));

          gl_FragColor = vec4(col, alpha);
        }
      `
    });

    const dummy = new THREE.Object3D();
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const inst = new THREE.InstancedMesh(planeGeo, cloudMat, totalPuffs);
    inst.frustumCulled = false;

    let idx = 0;
    for (let i = 0; i < clusterCount; i++) {
      // Distribute clusters from clear-day hero cumulus (threshold ~0.05) to dense overcast deck (~0.95)
      const clusterThreshold = i / clusterCount;
      const angle = rand() * Math.PI * 2;
      const dist = 620 + Math.pow(rand(), 0.78) * 9200;
      const cx = Math.cos(angle) * dist;
      const cy = 520 + rand() * 720;
      const cz = Math.sin(angle) * dist;
      const spreadXZ = 210 + rand() * 340;
      const towerH = 95 + rand() * 175;

      for (let p = 0; p < puffsPerCluster; p++) {
        const tierFrac = p / (puffsPerCluster - 1); // 0 = flat base layer, 1 = billowing cauliflower top
        const radial = (1.0 - tierFrac * 0.58) * spreadXZ;
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * radial;
        const px = cx + Math.cos(a) * r;
        const py = cy + tierFrac * towerH + (rand() - 0.5) * 28;
        const pz = cz + Math.sin(a) * r;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);

        const baseSize = (185 + rand() * 215) * (1.12 - tierFrac * 0.25);
        puffMeta[idx * 4 + 0] = baseSize;
        puffMeta[idx * 4 + 1] = tierFrac;
        puffMeta[idx * 4 + 2] = (rand() - 0.5) * 0.9; // Subtle tilt keeps flat bases authentic
        puffMeta[idx * 4 + 3] = THREE.MathUtils.clamp(clusterThreshold + (rand() - 0.5) * 0.08, 0.02, 0.98);
        idx++;
      }
    }
    planeGeo.setAttribute('aPuffMeta', new THREE.InstancedBufferAttribute(puffMeta, 4));
    inst.instanceMatrix.needsUpdate = true;

    this.cloudsMesh = inst;
    this.group.add(inst);
  }

  /**
   * Lightweight 3D Rain Streak System (1 LineSegments draw call wrapping seamlessly around cockpit).
   */
  private buildRainSystem(): void {
    const count = this.isMobileVr ? 420 : 720;
    const positions = new Float32Array(count * 6);
    this.rainSeeds = new Float32Array(count * 4); // [x, y, z, fallSpeed]

    let rs = 8821;
    const rand = () => {
      rs = (rs * 16807) % 2147483647;
      return (rs - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      this.rainSeeds[i * 4 + 0] = (rand() - 0.5) * 32;
      this.rainSeeds[i * 4 + 1] = (rand() - 0.5) * 20;
      this.rainSeeds[i * 4 + 2] = (rand() - 0.5) * 32;
      this.rainSeeds[i * 4 + 3] = 22 + rand() * 14;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe3ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    this.rainLines = new THREE.LineSegments(geo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);
  }

  /**
   * Applies live or preset solar lighting + weather conditions seamlessly across sky,
   * clouds, ocean, fog, stars, Google 3D Tiles tint, and runway lights.
   */
  public applyEnvironment(solar: SolarState, weather: LiveWeatherState): void {
    this.currentWeather = weather;
    this.currentNightFactor = solar.nightFactor;

    if (this.currentBody !== 'earth') {
      const cfg = PLANET_CONFIGS[this.currentBody];
      const isVacuum = !cfg.hasAtmosphere; // moon, enceladus, europa
      const isMars = this.currentBody === 'mars';
      const isTitan = this.currentBody === 'titan';
      const sunDir = solar.sunDir.clone();
      if (sunDir.y < 0.24) sunDir.y = 0.28;
      sunDir.normalize();

      const sunset = solar.sunsetFactor;
      const zenith = isVacuum
        ? new THREE.Color(0x010205)
        : isTitan
        ? new THREE.Color(0x5e3610)
        : new THREE.Color(0x52311f).lerp(new THREE.Color(0x1b273a), sunset * 0.65);
      const mid = isVacuum
        ? new THREE.Color(0x020308)
        : isTitan
        ? new THREE.Color(0xb87628)
        : new THREE.Color(0xa6633c).lerp(new THREE.Color(0x3a6a9c), sunset * 0.72);
      const horizon = isVacuum
        ? new THREE.Color(0x03050c)
        : isTitan
        ? new THREE.Color(0xdca244)
        : new THREE.Color(0xdca06f).lerp(new THREE.Color(0x7cb0e0), sunset * 0.85);
      const groundHaze = isVacuum
        ? new THREE.Color(0x020306)
        : isTitan
        ? new THREE.Color(0x9a6520)
        : new THREE.Color(0x8e5735);
      const sunCol = isVacuum
        ? new THREE.Color(cfg.sunHex)
        : isTitan
        ? new THREE.Color(0xffd58a)
        : new THREE.Color(0xffe8cc).lerp(new THREE.Color(0xa5d8ff), sunset * 0.75);

      if (this.skyUniforms) {
        this.skyUniforms.zenithColor.value.copy(zenith);
        this.skyUniforms.midSkyColor.value.copy(mid);
        this.skyUniforms.horizonColor.value.copy(horizon);
        this.skyUniforms.groundHazeColor.value.copy(groundHaze);
        this.skyUniforms.sunColor.value.copy(sunCol);
        this.skyUniforms.sunDir.value.copy(sunDir);
        this.skyUniforms.moonDir.value.copy(solar.moonDir);
        this.skyUniforms.nightFactor.value = isVacuum ? 1.0 : sunset * 0.4;
        this.skyUniforms.overcastFactor.value = 0;
        this.skyUniforms.uSpaceFactor.value = isVacuum ? 1.0 : isTitan ? 0.08 : 0.15;
      }

      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.copy(horizon);
      }
      if (this.sceneFog) {
        this.sceneFog.color.copy(horizon);
        this.baseFogDensity = isVacuum ? 0.0 : isTitan ? 0.000042 : 0.000009;
        this.sceneFog.density = this.baseFogDensity;
      }
      this.celestialSky?.updateOrientation(
        solar.observerLatDeg,
        solar.observerLonDeg,
        solar.gmstRad
      );
      if (isVacuum) {
        this.baseStarVis = 1.0;
        this.baseMilkyWayVis = 0.52;
      } else if (isMars) {
        this.baseStarVis = Math.max(0, (sunset - 0.35) * 1.15);
        this.baseMilkyWayVis = this.baseStarVis * 0.45;
      } else {
        // Thick Titan haze hides stars at low altitude (high-altitude boost still reveals them!)
        this.baseStarVis = 0;
        this.baseMilkyWayVis = 0;
      }
      if (this.celestialSky) {
        this.celestialSky.group.visible = this.baseStarVis > 0.015;
        this.celestialSky.starUniforms.uOpacity.value = this.baseStarVis;
        this.celestialSky.milkyWayUniforms.uMilkyWayOpacity.value = this.baseMilkyWayVis;
      }
      if (this.earthriseGroup) this.earthriseGroup.visible = this.currentBody === 'moon';
      if (this.saturnGroup) {
        this.saturnGroup.visible = this.currentBody === 'enceladus' || this.currentBody === 'titan';
      }
      if (this.jupiterGroup) this.jupiterGroup.visible = this.currentBody === 'europa';
      if (this.cryoGeysers) this.cryoGeysers.visible = this.currentBody === 'enceladus';
      if (this.sunLight) {
        this.sunLight.position.copy(sunDir).multiplyScalar(1200);
        this.sunLight.intensity = cfg.sunIntensity;
        this.sunLight.color.copy(sunCol);
      }
      if (this.hemiLight) {
        this.hemiLight.color.setHex(cfg.ambientHex);
        this.hemiLight.groundColor.setHex(
          this.currentBody === 'enceladus' ? 0x3b4e63 : isTitan ? 0x6b4518 : isVacuum ? 0x22252b : 0x5c341f
        );
        this.hemiLight.intensity = cfg.ambientIntensity;
      }
      if (this.cloudsMesh) this.cloudsMesh.visible = false;
      if (this.rainLines) this.rainLines.visible = false;
      if (this.horizonSkirtMesh) this.horizonSkirtMesh.visible = false;

      this.updateSkyEnvironmentMap(zenith, mid, horizon, groundHaze, sunCol, sunDir, 0, isVacuum ? 0.8 : 0.1);
      return;
    }

    if (this.earthriseGroup) this.earthriseGroup.visible = false;
    if (this.saturnGroup) this.saturnGroup.visible = false;
    if (this.jupiterGroup) this.jupiterGroup.visible = false;
    if (this.cryoGeysers) this.cryoGeysers.visible = false;
    if (this.cloudsMesh) this.cloudsMesh.visible = true;

    const night = solar.nightFactor;
    const sunset = solar.sunsetFactor;
    const overcast = THREE.MathUtils.clamp(
      Math.max(
        THREE.MathUtils.smoothstep(weather.cloudCover, 0.42, 0.92),
        weather.rainIntensity > 0 ? 0.78 + weather.rainIntensity * 0.22 : 0,
        weather.condition === 'overcast' ? 0.84 : 0
      ),
      0,
      1
    );
    const storm = weather.hasLightning ? 1 : weather.rainIntensity * 0.75;

    // Sky palette blending: Day -> Golden Hour/Sunset -> Night -> Overcast/Storm desaturation
    const dayZenith = new THREE.Color(0x0b4384);
    const sunsetZenith = new THREE.Color(0x1f3666);
    const nightZenith = new THREE.Color(0x020612);
    const zenith = dayZenith.clone().lerp(sunsetZenith, sunset).lerp(nightZenith, night);

    const dayMid = new THREE.Color(0x2f82cb);
    const sunsetMid = new THREE.Color(0xc46862);
    const nightMid = new THREE.Color(0x081326);
    const mid = dayMid.clone().lerp(sunsetMid, sunset).lerp(nightMid, night);

    const dayHoriz = new THREE.Color(0xbfe4ff);
    const sunsetHoriz = new THREE.Color(0xff9f59);
    const nightHoriz = new THREE.Color(0x122238);
    const horizon = dayHoriz.clone().lerp(sunsetHoriz, sunset).lerp(nightHoriz, night);

    const overcastSky = new THREE.Color(0x647587).lerp(new THREE.Color(0x0b121e), night);
    const stormSky = new THREE.Color(0x3a4654).lerp(new THREE.Color(0x060a12), night);
    const gloomySky = overcastSky.clone().lerp(stormSky, storm);

    zenith.lerp(gloomySky, overcast * 0.94);
    mid.lerp(gloomySky, overcast * 0.95);
    horizon.lerp(gloomySky.clone().multiplyScalar(1.12), overcast * 0.90);

    const sunCol = new THREE.Color(0xfff5de).lerp(new THREE.Color(0xff9944), sunset);
    const groundHaze = horizon.clone().multiplyScalar(0.55);

    if (this.skyUniforms) {
      this.skyUniforms.zenithColor.value.copy(zenith);
      this.skyUniforms.midSkyColor.value.copy(mid);
      this.skyUniforms.horizonColor.value.copy(horizon);
      this.skyUniforms.groundHazeColor.value.copy(groundHaze);
      this.skyUniforms.sunColor.value.copy(sunCol);
      this.skyUniforms.sunDir.value.copy(solar.sunDir);
      this.skyUniforms.moonDir.value.copy(solar.moonDir);
      this.skyUniforms.nightFactor.value = night;
      this.skyUniforms.overcastFactor.value = overcast;
    }

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(horizon);
    }

    if (this.sceneFog) {
      this.sceneFog.color.copy(horizon);
      this.baseFogDensity = weather.fogDensity;
      this.sceneFog.density = weather.fogDensity;
    }

    // Real stars & Milky Way oriented by observer lat/lon & sidereal time
    this.celestialSky?.updateOrientation(
      solar.observerLatDeg,
      solar.observerLonDeg,
      solar.gmstRad
    );
    this.baseStarVis = THREE.MathUtils.clamp((night - 0.14) * 1.25 * (1 - overcast * 0.88), 0, 1);
    this.baseMilkyWayVis = THREE.MathUtils.clamp((night - 0.42) * 1.55 * (1 - overcast * 0.94), 0, 0.65);
    if (this.celestialSky) {
      this.celestialSky.group.visible = this.baseStarVis > 0.015;
      this.celestialSky.starUniforms.uOpacity.value = this.baseStarVis;
      this.celestialSky.milkyWayUniforms.uMilkyWayOpacity.value = this.baseMilkyWayVis;
    }

    // Active primary light (Sun by day, soft cool Moon at night)
    const activeDir = night > 0.65 ? solar.moonDir : solar.sunDir;
    if (this.sunLight) {
      this.sunLight.position.copy(activeDir).multiplyScalar(900);
      const dayInt = THREE.MathUtils.lerp(2.0, 0.75, overcast) * (1 - night * 0.82);
      const moonInt = night * THREE.MathUtils.lerp(0.45, 0.16, overcast);
      this.sunLight.intensity = Math.max(0.18, dayInt + moonInt);
      this.sunLight.color
        .copy(sunCol)
        .lerp(new THREE.Color(0x9ab8e8), night);
    }
    if (this.hemiLight) {
      this.hemiLight.color.copy(mid).lerp(new THREE.Color(0x3a527a), night * 0.65);
      this.hemiLight.groundColor
        .setHex(0x3b4f62)
        .lerp(new THREE.Color(0x0c1422), night);
      this.hemiLight.intensity = THREE.MathUtils.lerp(1.25, 0.42, night) * (1 - storm * 0.25);
    }

    // Volumetric cloud colors & coverage
    if (this.cloudUniforms) {
      const topDay = new THREE.Color(0xfffdf8).lerp(new THREE.Color(0xffcfa0), sunset * 0.85);
      const topStorm = new THREE.Color(0x6f7f91).lerp(new THREE.Color(0x3e4b59), storm);
      const topNight = new THREE.Color(0x283a54);
      const topCol = topDay.lerp(topStorm, overcast * 0.90).lerp(topNight, night * 0.9);

      const botDay = new THREE.Color(0x8da8c6).lerp(new THREE.Color(0x7c5c72), sunset * 0.75);
      const botStorm = new THREE.Color(0x364352).lerp(new THREE.Color(0x1d2631), storm);
      const botNight = new THREE.Color(0x0d1726);
      const botCol = botDay.lerp(botStorm, overcast * 0.92).lerp(botNight, night * 0.92);

      this.cloudUniforms.uTopColor.value.copy(topCol);
      this.cloudUniforms.uBottomColor.value.copy(botCol);
      this.cloudUniforms.uSunGlowColor.value
        .copy(sunCol)
        .lerp(new THREE.Color(0x567096), night);
      this.cloudUniforms.uFogColor.value.copy(horizon);
      this.cloudUniforms.uSunDir.value.copy(activeDir);
      this.cloudUniforms.uCloudCover.value = weather.cloudCover;
      this.cloudUniforms.uOvercast.value = overcast;
      this.cloudUniforms.uFogDensity.value = weather.fogDensity;
    }

    // Regenerate lightweight live sky PMREM environment map for aircraft PBR reflections ONLY
    // (never sets scene.environment so Google Maps 3D Tiles remain untouched & fast!)
    this.updateSkyEnvironmentMap(zenith, mid, horizon, groundHaze, sunCol, activeDir, overcast, night);

    // Ocean reflection & sun glint colors
    if (this.oceanUniforms) {
      this.oceanUniforms.uSunDir.value.copy(activeDir);
      this.oceanUniforms.uDeepColor.value
        .setHex(0x073b66)
        .lerp(new THREE.Color(0x162b3d), overcast * 0.55)
        .lerp(new THREE.Color(0x031124), night * 0.88);
      this.oceanUniforms.uShallowColor.value
        .setHex(0x0f6a96)
        .lerp(new THREE.Color(0x28475e), overcast * 0.55)
        .lerp(new THREE.Color(0x081f38), night * 0.88);
      this.oceanUniforms.uSkyReflectColor.value.copy(horizon);
      this.oceanUniforms.uSunSpecColor.value
        .copy(sunCol)
        .lerp(new THREE.Color(0x8fb0de), night)
        .multiplyScalar(1 - overcast * 0.65);
      this.oceanUniforms.uFogColor.value.copy(horizon);
      this.oceanUniforms.uFogDensity.value = weather.fogDensity;
    }

    if (this.horizonSkirtUniforms) {
      this.horizonSkirtUniforms.uFogColor.value.copy(horizon);
      this.horizonSkirtUniforms.uSunDir.value.copy(activeDir);
      this.horizonSkirtUniforms.uSunColor.value
        .copy(sunCol)
        .lerp(new THREE.Color(0x8fb0de), night)
        .multiplyScalar(1 - overcast * 0.65);
      this.horizonSkirtUniforms.uSeaColor.value
        .setHex(0x234c70)
        .lerp(new THREE.Color(0x2c3c4c), overcast * 0.58)
        .lerp(new THREE.Color(0x071324), night * 0.88);
    }

    const windRad = THREE.MathUtils.degToRad(weather.windDirDeg);
    this.waterTileUniforms.uWaterSunDir.value.copy(activeDir).normalize();
    this.waterTileUniforms.uWaterSunColor.value
      .copy(sunCol)
      .lerp(new THREE.Color(0x9ab8e8), night)
      .multiplyScalar(1 - overcast * 0.58);
    this.waterTileUniforms.uWaterSkyColor.value.copy(horizon);
    this.waterTileUniforms.uWaterWindDir.value.set(-Math.sin(windRad), Math.cos(windRad)).normalize();
    this.waterTileUniforms.uWaterWindSpeed.value = Math.max(2.0, weather.windSpeedMps);
    this.waterTileUniforms.uWaterNight.value = night;

    // Google Maps 3D Tiles atmospheric tinting (makes satellite photogrammetry look right at sunset, storm & night!)
    this.tileTintColor
      .setHex(0xffffff)
      .lerp(new THREE.Color(0xffd7b0), sunset * 0.58)
      .lerp(new THREE.Color(0xb6c2cf), overcast * 0.52)
      .lerp(new THREE.Color(0x3a4d6b), night * 0.88);
    this.syncGoogleTileTint(0);

    // Brighten runway edge lights at night/dusk/rain
    if (this.runwayEdgeLightsMat) {
      const lit = night > 0.25 || overcast > 0.65;
      this.runwayEdgeLightsMat.color.setHex(lit ? 0xfff3b0 : 0x94a3b8);
    }

    // Rain visibility
    if (this.rainLines && this.rainMat) {
      this.rainLines.visible = weather.rainIntensity > 0.05;
      this.rainMat.opacity = THREE.MathUtils.clamp(0.18 + weather.rainIntensity * 0.42, 0.18, 0.62);
      this.rainMat.color
        .setHex(0xdbeafe)
        .lerp(new THREE.Color(0x64748b), night * 0.65);
    }
  }

  private syncGoogleTileTint(lightningBoost: number): void {
    if (this.tileBasicMaterials.size === 0) return;
    const r = Math.min(1, this.tileTintColor.r + lightningBoost * 0.35);
    const g = Math.min(1, this.tileTintColor.g + lightningBoost * 0.38);
    const b = Math.min(1, this.tileTintColor.b + lightningBoost * 0.45);
    for (const mat of this.tileBasicMaterials) {
      mat.color.setRGB(r, g, b);
    }
  }

  public loadWorld(options: WorldLoadOptions): void {
    this.exitMagratheaWorld();
    this.debugLog = options.onDebugLog;
    const apiKey = options.googleMapsApiKey.trim();
    const targetBody: CelestialBody = options.celestialBody ?? 'earth';
    this.currentBody = targetBody;
    this.currentApiKey = apiKey;
    this.currentOriginLat = options.lat;
    this.currentOriginLon = options.lon;
    this.currentBaseElevM = options.baseElevationM;

    if (targetBody !== 'earth') {
      const pCfg = PLANET_CONFIGS[targetBody];
      const ionTok = (options.cesiumIonToken ?? '').trim();
      const pSig = `body:${targetBody}|${ionTok}|${options.lat.toFixed(4)}|${options.lon.toFixed(4)}|${options.baseElevationM}`;
      if (pSig === this.lastLoadSignature) return;
      this.lastLoadSignature = pSig;
      this.resetGroundSample();
      this.disposeGoogleTiles();
      this.ensureProceduralWorld(false);
      this.isUsingGoogleTiles = false;
      if (this.horizonSkirtMesh) this.horizonSkirtMesh.visible = false;
      if (this.cloudsMesh) this.cloudsMesh.visible = false;
      if (this.rainLines) this.rainLines.visible = false;
      if (this.earthriseGroup) this.earthriseGroup.visible = targetBody === 'moon';
      if (this.saturnGroup) this.saturnGroup.visible = targetBody === 'enceladus' || targetBody === 'titan';
      if (this.jupiterGroup) this.jupiterGroup.visible = targetBody === 'europa';
      if (this.cryoGeysers) this.cryoGeysers.visible = targetBody === 'enceladus';
      this.setAnimatedWaterEnabled(false);

      this.planetaryTerrain.setBodyAndOrigin(targetBody, options.lat, options.lon, options.baseElevationM);
      options.onStatus?.(`${pCfg.emoji} ${pCfg.label} — ${pCfg.attribution}`, false);

      if (targetBody === 'moon' && ionTok) {
        try {
          const moonTiles = new TilesRenderer();
          moonTiles.registerPlugin(new CesiumIonAuthPlugin({ apiToken: ionTok, assetId: '2684829', autoRefreshToken: false }));
          moonTiles.registerPlugin(new ReorientationPlugin({
            lat: THREE.MathUtils.degToRad(options.lat),
            lon: THREE.MathUtils.degToRad(options.lon),
            height: options.baseElevationM,
            azimuth: Math.PI,
            recenter: true
          }));
          moonTiles.errorTarget = this.getErrorTarget(options.tilesQuality, this.isMobileVr);
          moonTiles.setCamera(this.camera);
          moonTiles.setResolutionFromRenderer(this.camera, this.renderer);
          this.group.add(moonTiles.group);
          this.tilesRenderer = moonTiles;
          this.isUsingGoogleTiles = true;
          options.onStatus?.('🌙 Moon 3D — Cesium ion Photorealistic + NASA LOLA', true);
        } catch (err) {
          console.warn('Cesium ion Moon fallback to NASA Trek:', err);
        }
      }
      return;
    }

    this.planetaryTerrain.setVisible(false);
    if (this.earthriseGroup) this.earthriseGroup.visible = false;
    if (this.cloudsMesh) this.cloudsMesh.visible = true;
    this.waterTileUniforms.uSeaLevelY.value = this.computeSeaLevelY();
    const sig = `${apiKey}|${options.lat.toFixed(5)}|${options.lon.toFixed(5)}|${options.baseElevationM}|${options.tilesQuality}`;

    if (sig === this.lastLoadSignature && (this.tilesRenderer || !apiKey)) {
      this.debugLog?.('world_reuse_cached', {
        isGoogle: this.isUsingGoogleTiles,
        visible: this.tilesRenderer?.visibleTiles.size ?? 0
      });
      return;
    }
    this.lastLoadSignature = sig;
    this.resetGroundSample();
    this.disposeGoogleTiles();

    if (!apiKey) {
      this.isUsingGoogleTiles = false;
      this.ensureProceduralWorld(true);
      options.onStatus?.('Procedural Coastal Bay (Enter Google Maps API key for real 3D cities)', false);
      return;
    }

    // Short in-memory cooldown ONLY if root.json itself recently returned HTTP 429
    if (isRootQuotaCoolingDown(apiKey)) {
      this.isUsingGoogleTiles = false;
      this.ensureProceduralWorld(true);
      const msg = 'Google 3D Maps temporarily rate-limited (retrying in ~60s) — flying in Built-in Coastal Bay';
      options.onStatus?.(msg, false);
      options.onFallbackToProcedural?.(msg, true);
      return;
    }

    this.ensureProceduralWorld(false);
    this.isUsingGoogleTiles = true;
    this.currentQuality = options.tilesQuality;
    options.onStatus?.('Streaming Google Maps Photorealistic 3D Tiles...', true);

    let fallbackTriggered = false;
    const triggerGracefulFallback = (reason: string, isQuota429: boolean) => {
      if (fallbackTriggered) return;
      fallbackTriggered = true;
      if (isQuota429) {
        markRootQuotaCooldown(apiKey);
      }
      this.isUsingGoogleTiles = false;
      this.lastLoadSignature = '';
      // Immediately dispose TilesRenderer so ZERO retry storms or hanging requests continue!
      this.disposeGoogleTiles();
      this.ensureProceduralWorld(true);
      options.onStatus?.(reason, false);
      options.onFallbackToProcedural?.(reason, isQuota429);
    };

    try {
      const tiles = new TilesRenderer();
      tiles.maxDepth = Infinity;
      // Device-tiered cache, queue & worker limits (throttled download jobs to prevent transient child-tile 429 bursts!)
      if (this.isQuest1) {
        tiles.lruCache.minSize = 2600;
        tiles.lruCache.maxSize = 4200;
        tiles.lruCache.minBytesSize = 420 * 1024 * 1024;
        tiles.lruCache.maxBytesSize = 580 * 1024 * 1024;
        tiles.downloadQueue.maxJobs = 10;
        tiles.parseQueue.maxJobs = 8;
      } else if (this.isMobileVr) {
        // Quest 2 / Quest 3 / Pro (6–8+ GB RAM): keep 360° dense city panoramas hot in cache!
        tiles.lruCache.minSize = 4000;
        tiles.lruCache.maxSize = 6500;
        tiles.lruCache.minBytesSize = 620 * 1024 * 1024;
        tiles.lruCache.maxBytesSize = 880 * 1024 * 1024;
        tiles.downloadQueue.maxJobs = 14;
        tiles.parseQueue.maxJobs = 12;
      } else {
        // Desktop / Mac: deep metro-area cache for instant zero-pop 360° sightseeing & Super-Sight zoom!
        tiles.lruCache.minSize = 6500;
        tiles.lruCache.maxSize = 10000;
        tiles.lruCache.minBytesSize = 1024 * 1024 * 1024;
        tiles.lruCache.maxBytesSize = 1450 * 1024 * 1024;
        tiles.downloadQueue.maxJobs = 16;
        tiles.parseQueue.maxJobs = 16;
      }
      tiles.loadSiblings = true;

      const draco = new DRACOLoader();
      draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
      draco.setWorkerLimit(this.isQuest1 ? 2 : this.isMobileVr ? 4 : 6);
      this.dracoLoader = draco;

      // autoRefreshToken: false prevents GoogleCloudAuth from hammering root.json 3x on a 429/403!
      const authPlugin = new GoogleCloudAuthPlugin({
        apiToken: apiKey,
        autoRefreshToken: false,
        useRecommendedSettings: false
      });

      // Intercept root / tile HTTP 429 (Quota) and 403 (Key/Referrer) cleanly on the very first error!
      const authInternal = (
        authPlugin as unknown as {
          auth: {
            fetch: (url: string, opts?: RequestInit) => Promise<unknown>;
            sessionToken: string | null;
          };
        }
      ).auth;
      const origAuthFetch = authInternal.fetch.bind(authInternal);
      authInternal.fetch = async (url: string, fetchOpts?: RequestInit) => {
        if (fallbackTriggered) {
          throw new Error('Google 3D Tiles fallback active');
        }
        const isRoot = String(url).includes('root.json');
        if (isRoot) {
          const checkUrl = new URL(url);
          checkUrl.searchParams.set('key', apiKey);
          const probe = await fetch(checkUrl, fetchOpts);
          if (probe.status === 429) {
            triggerGracefulFallback(
              'Google 3D Maps daily quota reached (resets midnight PT) — using Built-in 3D Coastal Bay',
              true
            );
            throw new Error('HTTP 429 Too Many Requests (Daily Quota Reached)');
          }
          if (probe.status === 403 || probe.status === 400) {
            triggerGracefulFallback(
              `Google 3D Maps key restricted/invalid (HTTP ${probe.status}) — using Built-in 3D Coastal Bay`,
              false
            );
            throw new Error(`HTTP ${probe.status} Google Maps API key rejected`);
          }
          if (!probe.ok) {
            triggerGracefulFallback(
              `Google 3D Maps unavailable (HTTP ${probe.status}) — using Built-in 3D Coastal Bay`,
              false
            );
            throw new Error(`HTTP ${probe.status} root tileset error`);
          }
          // Parse root JSON once (avoids a duplicate root.json network fetch!) and seed session token cleanly
          const json = await probe.json();
          const rootStr = JSON.stringify(json);
          const sessionMatch = rootStr.match(/[?&]session=([^"&\\]+)/);
          if (sessionMatch && sessionMatch[1]) {
            authInternal.sessionToken = decodeURIComponent(sessionMatch[1]);
          }
          return json;
        }

        const res = await origAuthFetch(url, fetchOpts);
        if (res instanceof Response && res.status === 429) {
          // Transient child-tile burst 429: fail ONLY this single tile, never kill the whole live session!
          console.warn('Google 3D tile transient HTTP 429 — skipping single tile');
          throw new Error('HTTP 429 transient child tile rate limit');
        }
        return res;
      };

      tiles.registerPlugin(authPlugin);
      tiles.registerPlugin(
        new GLTFExtensionsPlugin({
          dracoLoader: draco
        })
      );
      const reorient = new ReorientationPlugin({
        lat: THREE.MathUtils.degToRad(options.lat),
        lon: THREE.MathUtils.degToRad(options.lon),
        height: options.baseElevationM,
        azimuth: Math.PI,
        recenter: true
      });
      this.reorientationPlugin = reorient;
      tiles.registerPlugin(reorient);

      tiles.errorTarget = this.getErrorTarget(options.tilesQuality, false);
      tiles.setCamera(this.camera);
      tiles.setResolutionFromRenderer(this.camera, this.renderer);

      const maxAnisotropy = Math.min(
        this.isQuest1 ? 4 : this.isMobileVr ? 8 : 16,
        this.renderer.capabilities.getMaxAnisotropy()
      );
      let tileCount = 0;
      let errorCount = 0;

      tiles.addEventListener('load-root-tileset', () => {
        this.debugLog?.('tiles_root_loaded', {
          groupPos: tiles.group.position.toArray().map((n) => Math.round(n)),
          lat: options.lat,
          lon: options.lon
        });
      });

      tiles.addEventListener('load-model', (ev: unknown) => {
        if (fallbackTriggered) return;
        const sceneObj = (ev as { scene?: THREE.Object3D })?.scene;
        if (sceneObj) {
          sceneObj.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh || !mesh.material) return;
            const convertMat = (m: THREE.Material): THREE.Material => {
              const std = m as THREE.MeshStandardMaterial;
              if (!std.map) return m;
              std.map.anisotropy = maxAnisotropy;
              std.map.needsUpdate = true;
              const basic = new THREE.MeshBasicMaterial({
                map: std.map,
                color: this.tileTintColor.clone(),
                vertexColors: Boolean(mesh.geometry?.attributes?.color),
                side: std.side,
                fog: true
              });
              basic.customProgramCacheKey = () => 'fszoom_tile_water_v5';
              basic.onBeforeCompile = (shader) => {
                Object.assign(shader.uniforms, this.waterTileUniforms);
                shader.vertexShader = shader.vertexShader
                  .replace(
                    '#include <common>',
                    `#include <common>\nvarying vec3 vTileWorldPos;`
                  )
                  .replace(
                    '#include <project_vertex>',
                    `vec4 fszTileWp = modelMatrix * vec4(transformed, 1.0);\nvTileWorldPos = fszTileWp.xyz;\n#include <project_vertex>`
                  );
                shader.fragmentShader = shader.fragmentShader
                  .replace(
                    '#include <common>',
                    `#include <common>
varying vec3 vTileWorldPos;
uniform float uWaterTime;
uniform float uWaterEnabled;
uniform vec3 uWaterSunDir;
uniform vec3 uWaterSunColor;
uniform vec3 uWaterSkyColor;
uniform vec2 uWaterWindDir;
uniform float uWaterWindSpeed;
uniform float uSeaLevelY;
uniform vec3 uWaterCamPos;
uniform vec2 uWaterScrollXZ;
uniform float uWaterNight;
uniform float uWaterAltFade;`
                  )
                  .replace(
                    'vec3 outgoingLight = reflectedLight.indirectDiffuse;',
                    `vec3 outgoingLight = reflectedLight.indirectDiffuse;
if (uWaterEnabled > 0.5 && uWaterAltFade > 0.01) {
  vec3 fN = normalize(cross(dFdx(vTileWorldPos), dFdy(vTileWorldPos)));
  vec3 localUp = normalize(vec3(vTileWorldPos.x, 6371000.0 + vTileWorldPos.y, vTileWorldPos.z));
  float flatMask = smoothstep(0.70, 0.90, abs(dot(fN, localUp)));
  if (flatMask > 0.01) {
    vec3 rawCol = clamp(diffuseColor.rgb / max(diffuse, vec3(0.08)), 0.0, 1.0);
    float horizD2 = dot(vTileWorldPos.xz, vTileWorldPos.xz);
    float curvedSeaY = uSeaLevelY - horizD2 / 12742000.0;
    float dy = vTileWorldPos.y - curvedSeaY;
    float aboveSeaMask = 1.0 - smoothstep(10.0, 22.0, max(0.0, dy));
    float belowSeaMask = 1.0 - smoothstep(45.0, 95.0, max(0.0, -dy));
    float seaLevelMask = aboveSeaMask * belowSeaMask;
    float blueDom = rawCol.b - rawCol.r;
    float cyanDom = min(rawCol.g, rawCol.b) - rawCol.r;
    float notFoliage = 1.0 - smoothstep(0.012, 0.045, rawCol.g - rawCol.b);
    float notTooBright = 1.0 - smoothstep(0.45, 0.72, rawCol.r);
    float oceanMask = seaLevelMask * notFoliage * notTooBright * smoothstep(0.008, 0.042, max(blueDom, cyanDom * 1.15));
    float waterMask = uWaterAltFade * flatMask * oceanMask;
    if (waterMask > 0.01) {
      float camDist = length(uWaterCamPos - vTileWorldPos);
      float rippleFade = 1.0 - smoothstep(1400.0, 7500.0, camDist);
      float swellFade = 1.0 - smoothstep(4500.0, 26000.0, camDist);
      float wSpeed = 0.42 + min(uWaterWindSpeed, 16.0) * 0.035;
      vec2 wp = vTileWorldPos.xz + uWaterScrollXZ;
      vec2 wd = normalize(uWaterWindDir + vec2(0.0001));
      vec2 wo = vec2(-wd.y, wd.x);
      vec2 d1 = wd;
      vec2 d2 = normalize(wd + wo * 0.13);
      vec2 d3 = normalize(wd - wo * 0.16);
      vec2 d4 = normalize(wd + wo * 0.32);
      float alongO = dot(wp, wo);
      float alongD = dot(wp, wd);
      float bend = sin(alongO * 0.022 + alongD * 0.008) * 1.15 + sin(alongO * 0.051 - 1.3) * 0.45;
      float p1 = dot(wp, d1) * 0.26 + bend - uWaterTime * 1.26 * wSpeed;
      float p2 = dot(wp, d2) * 0.43 + bend * 0.7 - uWaterTime * 1.68 * wSpeed;
      float p3 = dot(wp, d3) * 0.78 - uWaterTime * 2.34 * wSpeed;
      float p4 = dot(wp, d4) * 1.55 - uWaterTime * 3.15 * wSpeed;
      float h = ((sin(p1) + 0.24 * sin(2.0 * p1)) * 0.44 + sin(p2) * 0.28) * swellFade + (sin(p3) * 0.18 + sin(p4) * 0.10) * rippleFade;
      float dH1 = (cos(p1) + 0.48 * cos(2.0 * p1)) * 0.26 * 0.44 * swellFade;
      float dH2 = cos(p2) * 0.43 * 0.28 * swellFade;
      float dH3 = cos(p3) * 0.78 * 0.18 * rippleFade;
      float dH4 = cos(p4) * 1.55 * 0.10 * rippleFade;
      vec2 grad = d1 * dH1 + d2 * dH2 + d3 * dH3 + d4 * dH4;
      vec3 waveN = normalize(vec3(-grad.x * 0.42, 1.0, -grad.y * 0.42));
      vec3 viewDir = normalize(uWaterCamPos - vTileWorldPos);
      float fresnel = pow(1.0 - max(dot(viewDir, waveN), 0.0), 3.6);
      vec3 sunD = normalize(uWaterSunDir);
      vec3 refl = reflect(-sunD, waveN);
      float specTight = pow(max(dot(refl, viewDir), 0.0), 72.0);
      float specSoft = pow(max(dot(refl, viewDir), 0.0), 14.0);
      vec3 waterCol = outgoingLight * (1.0 + h * 0.045);
      waterCol = mix(waterCol, uWaterSkyColor * mix(0.65, 0.28, uWaterNight), fresnel * 0.14);
      waterCol += uWaterSunColor * (specTight * 0.42 + specSoft * 0.05) * mix(1.0, 0.42, uWaterNight);
      float windFoam = smoothstep(8.5, 16.0, uWaterWindSpeed) * smoothstep(0.62, 0.96, h) * rippleFade;
      waterCol = mix(waterCol, vec3(0.85, 0.92, 0.98) * mix(0.95, 0.25, uWaterNight), windFoam * 0.14);
      outgoingLight = mix(outgoingLight, waterCol, waterMask);
    }
  }
}`
                  );
              };
              this.tileBasicMaterials.add(basic);
              m.dispose();
              return basic;
            };
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map(convertMat);
            } else {
              mesh.material = convertMat(mesh.material);
            }
          });
        }

        tileCount++;
        if (tileCount === 1 || tileCount === 15 || tileCount === 50) {
          const tStats = (tiles as unknown as { stats?: { inFrustum?: number } }).stats;
          this.debugLog?.('tiles_model_loaded', {
            tileCount,
            visible: tiles.visibleTiles.size,
            inFrustum: tStats?.inFrustum ?? -1
          });
        }
        if (tileCount === 1) {
          options.onStatus?.('Google Maps 3D Tiles Active', true);
        }
      });

      // Prevent slow material leak when LRUCache evicts distant 3D tiles
      tiles.addEventListener('dispose-model', (ev: unknown) => {
        const sceneObj = (ev as { scene?: THREE.Object3D })?.scene;
        if (!sceneObj) return;
        sceneObj.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material) return;
          const cleanupMat = (m: THREE.Material) => {
            if (m instanceof THREE.MeshBasicMaterial && this.tileBasicMaterials.delete(m)) {
              m.dispose();
            }
          };
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach(cleanupMat);
          } else {
            cleanupMat(mesh.material);
          }
        });
      });

      tiles.addEventListener('load-error', (ev: unknown) => {
        if (fallbackTriggered) return;
        errorCount++;
        const errObj = ev as { error?: Error; url?: string | URL };
        const errMsg = errObj?.error?.message || String(errObj?.error || 'unknown');
        const errUrl = String(errObj?.url || '').replace(/key=[^&]+/, 'key=REDACTED');
        if (errorCount <= 3) {
          this.debugLog?.('tiles_load_error', { errorCount, tileCount, errMsg, errUrl });
        }
        const is429 = errMsg.includes('429') || errMsg.toLowerCase().includes('quota');
        const isRootErr = errUrl.includes('root.json') || tileCount === 0;
        if (isRootErr) {
          triggerGracefulFallback(
            is429
              ? 'Google 3D Maps temporarily rate-limited (retrying in ~60s) — using Built-in 3D Coastal Bay'
              : `Google 3D Maps unavailable (${errMsg.slice(0, 38)}) — using Built-in 3D Coastal Bay`,
            is429
          );
        }
      });

      tiles.addEventListener('dispose-model', (ev: unknown) => {
        const sceneObj = (ev as { scene?: THREE.Object3D })?.scene;
        if (!sceneObj) return;
        sceneObj.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            this.tileBasicMaterials.delete(m as THREE.MeshBasicMaterial);
          }
        });
      });

      this.tilesRenderer = tiles;
      this.group.add(tiles.group);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.debugLog?.('tiles_init_error', { msg });
      console.error('Failed to initialize Google 3D Tiles:', err);
      this.isUsingGoogleTiles = false;
      this.ensureProceduralWorld(true);
      options.onStatus?.('Google 3D Tiles init error — using Procedural Bay', false);
    }
  }

  public getDebugStats(): Record<string, unknown> {
    if (!this.tilesRenderer) {
      return {
        isGoogle: this.isUsingGoogleTiles,
        proceduralVisible: Boolean(this.proceduralGroup?.visible)
      };
    }
    const s = (this.tilesRenderer as unknown as { stats?: Record<string, number> }).stats || {};
    const p = this.camera.projectionMatrix.elements;
    return {
      isGoogle: this.isUsingGoogleTiles,
      hasRoot: Boolean(this.tilesRenderer.root),
      inFrustum: s.inFrustum ?? -1,
      used: s.used ?? -1,
      active: s.active ?? -1,
      visible: this.tilesRenderer.visibleTiles.size,
      downloading: s.downloading ?? -1,
      parsing: s.parsing ?? -1,
      loaded: s.loaded ?? -1,
      failed: s.failed ?? -1,
      errTarget: this.tilesRenderer.errorTarget,
      proj5: Number(p[5].toFixed(3)),
      proj15: p[15],
      camWorldY: Math.round(this.camera.matrixWorld.elements[13])
    };
  }

  private getErrorTarget(quality: TilesQuality, inVr: boolean): number {
    // Calibrated for Quest 2's 1920px height so the whole skyline fits cleanly in LRU cache with zero starvation
    if (quality === 'ultra') return inVr ? 4.0 : 2.5;
    if (quality === 'high') return inVr ? 6.0 : 4.2;
    return inVr ? 9.0 : 7.0;
  }

  public getTilesLoadProgress(): {
    active: boolean;
    progress: number;
    visibleCount: number;
    cachedMb: number;
    downloading: number;
  } {
    if (this.currentBody !== 'earth') {
      const pProg = this.planetaryTerrain.getLoadingProgress();
      return {
        active: true,
        progress: Math.max(this.planetaryLoadProgress, pProg.loaded / Math.max(1, pProg.total)),
        visibleCount: pProg.loaded,
        cachedMb: 0,
        downloading: pProg.pending
      };
    }
    if (!this.isUsingGoogleTiles || !this.tilesRenderer) {
      return { active: false, progress: 1, visibleCount: 0, cachedMb: 0, downloading: 0 };
    }
    const stats = (this.tilesRenderer as unknown as { stats?: { downloading?: number } }).stats;
    const lruBytes = (this.tilesRenderer.lruCache as unknown as { cachedBytes?: number }).cachedBytes ?? 0;
    return {
      active: true,
      progress: this.tilesRenderer.loadProgress,
      visibleCount: this.tilesRenderer.visibleTiles.size,
      cachedMb: Math.round(lruBytes / (1024 * 1024)),
      downloading: stats?.downloading ?? 0
    };
  }

  private disposeGoogleTiles(): void {
    this.tileBasicMaterials.clear();
    this.reorientationPlugin = null;
    if (this.tilesRenderer) {
      this.group.remove(this.tilesRenderer.group);
      this.tilesRenderer.dispose();
      this.tilesRenderer = null;
    }
    if (this.dracoLoader) {
      this.dracoLoader.dispose();
      this.dracoLoader = null;
    }
  }

  private ensureProceduralWorld(visible: boolean): void {
    if (!this.proceduralGroup) {
      this.proceduralGroup = this.buildProceduralBay();
      this.group.add(this.proceduralGroup);
    }
    this.proceduralGroup.visible = visible;
    if (this.horizonSkirtMesh) {
      this.horizonSkirtMesh.visible = !visible && this.isUsingGoogleTiles;
    }
  }

  private buildProceduralBay(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'procedural_bay';

    // 1. Shimmering Animated Ocean Shader (1 lightweight draw call, dynamically lit by Sun/Moon & Weather!)
    const oceanGeo = new THREE.PlaneGeometry(36000, 36000);
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.48, -0.75).normalize() },
      uDeepColor: { value: new THREE.Color(0x073b66) },
      uShallowColor: { value: new THREE.Color(0x0f6a96) },
      uSkyReflectColor: { value: new THREE.Color(0x8ec5f0) },
      uSunSpecColor: { value: new THREE.Color(0xfff0cc) },
      uFogColor: { value: new THREE.Color(0xadd6f6) },
      uFogDensity: { value: 0.0000045 }
    };
    const oceanMat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        varying float vDist;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyReflectColor;
        uniform vec3 uSunSpecColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vWorldPos;
        varying float vDist;
        void main() {
          vec2 p = vWorldPos.xz;
          // 3 non-orthogonal wave trains with smooth distance attenuation (zero checkerboard aliasing!)
          float d1 = dot(p, vec2(0.86, 0.51)) * 0.032 + uTime * 1.15;
          float d2 = dot(p, vec2(-0.42, 0.91)) * 0.058 - uTime * 1.55;
          float d3 = dot(p, vec2(0.24, -0.97)) * 0.115 + uTime * 2.05;
          float fadeFar = exp(-vDist * 0.00042);
          float fadeFine = exp(-vDist * 0.0012);
          vec2 slope = vec2(0.86, 0.51) * cos(d1) * 0.036 * fadeFar
                     + vec2(-0.42, 0.91) * cos(d2) * 0.026 * fadeFar
                     + vec2(0.24, -0.97) * cos(d3) * 0.018 * fadeFine;
          vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
          float spec = pow(max(dot(n, halfVec), 0.0), 96.0);
          float broadGlint = pow(max(dot(n, halfVec), 0.0), 18.0) * 0.16;
          float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.4);
          vec3 base = mix(uDeepColor, uShallowColor, 0.36 + 0.24 * sin(p.x * 0.00055 + p.y * 0.00035));
          vec3 col = mix(base, uSkyReflectColor, fresnel * 0.46);
          col += uSunSpecColor * (spec * 0.92 + broadGlint);
          float fogFactor = 1.0 - exp(-pow(vDist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.y = 0;
    this.proceduralOceanMesh = ocean;
    g.add(ocean);

    // 2. Sculpted Coastal Terrain & Mountains
    const size = 16000;
    const segs = 130;
    const terrainGeo = new THREE.PlaneGeometry(size, size, segs, segs);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.proceduralTerrainHeight(x, z, false);
      pos.setY(i, y);

      if (y < 2.2) {
        col.setHex(0xd6c79c);
      } else if (y < 42) {
        col.setHex(0x3f7a47);
      } else if (y < 145) {
        col.setHex(0x2f5e39);
      } else if (y < 290) {
        col.setHex(0x6b6f75);
      } else {
        col.setHex(0xeaf2f8);
      }
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrain = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.04 })
    );
    g.add(terrain);

    // 3. Standalone Airport Runway 36 lives directly on this.group via ensureRunway36()
    // so it works solidly in BOTH Google 3D Maps AND Procedural Coastal Bay!
    const dummy = new THREE.Object3D();

    // 4. Iconic Red Suspension Bridge across the Bay
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-1450, 0, -2400);
    bridgeGroup.rotation.y = 0.25;
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.55 });
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(28, 8, 2200),
      new THREE.MeshStandardMaterial({ color: 0x334155 })
    );
    deck.position.y = 68;
    bridgeGroup.add(deck);
    for (const tz of [-520, 520]) {
      for (const tx of [-16, 16]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(9, 225, 11), redMat);
        leg.position.set(tx, 112, tz);
        bridgeGroup.add(leg);
      }
      for (const ty of [115, 165, 215]) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(38, 8, 9), redMat);
        cross.position.set(0, ty, tz);
        bridgeGroup.add(cross);
      }
    }
    g.add(bridgeGroup);

    // 5. Instanced Downtown Skyline (2 draw calls instead of 42!)
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const bldgMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.35 });
    const bldgGlassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.22, metalness: 0.58 });
    const concreteInst = new THREE.InstancedMesh(unitBox, bldgMat, 32);
    const glassInst = new THREE.InstancedMesh(unitBox, bldgGlassMat, 12);

    let s = 42;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    let ci = 0;
    let gi = 0;
    for (let i = 0; i < 44; i++) {
      const bx = 1350 + (rnd() - 0.5) * 1400;
      const bz = -1800 + (rnd() - 0.5) * 1800;
      const bw = 28 + rnd() * 55;
      const bd = 28 + rnd() * 55;
      const bh = 45 + rnd() * 235;
      const groundY = Math.max(2, this.proceduralTerrainHeight(bx, bz));
      // Extend building foundations cleanly down into the hillside / shoreline so ZERO buildings ever float!
      const totalH = groundY + bh + 12;
      dummy.position.set(bx, totalH / 2 - 12, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(bw, totalH, bd);
      dummy.updateMatrix();
      if (i % 4 === 0 && gi < 12) {
        glassInst.setMatrixAt(gi++, dummy.matrix);
      } else if (ci < 32) {
        concreteInst.setMatrixAt(ci++, dummy.matrix);
      }
    }
    concreteInst.instanceMatrix.needsUpdate = true;
    glassInst.instanceMatrix.needsUpdate = true;
    g.add(concreteInst, glassInst);

    return g;
  }

  private ensureRunway36(): THREE.Group {
    if (this.proceduralRunwayGroup) return this.proceduralRunwayGroup;

    const rwyGroup = new THREE.Group();
    rwyGroup.name = 'airport_runway_36';

    const rwyLen = 1800;
    const rwyW = 54;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(240, 8.2, rwyLen + 260),
      new THREE.MeshStandardMaterial({ color: 0x3b6e41, roughness: 0.95 })
    );
    pad.position.set(0, 0, -600);
    rwyGroup.add(pad);

    const runwayMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(rwyW, rwyLen),
      new THREE.MeshStandardMaterial({
        map: getRunwayTexture(),
        roughness: 0.82,
        metalness: 0.05
      })
    );
    runwayMesh.rotation.x = -Math.PI / 2;
    runwayMesh.position.set(0, 4.21, -600);
    rwyGroup.add(runwayMesh);

    // Live 4-Light PAPI Precision Approach Path Indicator beside Runway 36 touchdown zone!
    this.papiLights = [];
    const papiHoodMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    for (let i = 0; i < 4; i++) {
      const papiUnit = new THREE.Group();
      papiUnit.position.set(-38 - i * 6.5, 4.55, 70);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.65, 1.0), papiHoodMat);
      const pMat = new THREE.MeshBasicMaterial({ color: i < 2 ? 0xffffff : 0xef4444 });
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.44), pMat);
      lens.position.set(0, 0, 0.51);
      papiUnit.add(hood, lens);
      rwyGroup.add(papiUnit);
      this.papiLights.push(pMat);
    }

    // Instanced Approach Light Bars (1 draw call!)
    const approachInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(16, 1.5, 1.5),
      new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      6
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 6; i++) {
      dummy.position.set(0, 5.2, 345 + i * 45);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      approachInst.setMatrixAt(i, dummy.matrix);
    }
    approachInst.instanceMatrix.needsUpdate = true;
    rwyGroup.add(approachInst);

    // Instanced Runway Edge Lights (1 draw call — illuminates Runway 36 cleanly for dusk/night/storm landings!)
    this.runwayEdgeLightsMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
    const edgeLights = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.65, 6, 6),
      this.runwayEdgeLightsMat,
      38
    );
    let eIdx = 0;
    for (let i = 0; i < 19; i++) {
      const rz = 260 - i * 95;
      for (const side of [-1, 1]) {
        dummy.position.set(side * 28.5, 4.75, rz);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        edgeLights.setMatrixAt(eIdx++, dummy.matrix);
      }
    }
    edgeLights.instanceMatrix.needsUpdate = true;
    rwyGroup.add(edgeLights);

    // Control Tower & Instanced Hangars
    const tower = new THREE.Mesh(
      new THREE.BoxGeometry(18, 42, 18),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 })
    );
    tower.position.set(82, 25, -420);
    const towerCab = new THREE.Mesh(
      new THREE.CylinderGeometry(14, 11, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.2, metalness: 0.5 })
    );
    towerCab.position.set(82, 50, -420);
    rwyGroup.add(tower, towerCab);

    const hangarInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(36, 16, 48),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 }),
      3
    );
    for (let h = 0; h < 3; h++) {
      dummy.position.set(84, 12, -520 - h * 75);
      dummy.updateMatrix();
      hangarInst.setMatrixAt(h, dummy.matrix);
    }
    hangarInst.instanceMatrix.needsUpdate = true;
    rwyGroup.add(hangarInst);

    this.proceduralRunwayGroup = rwyGroup;
    this.group.add(rwyGroup);
    return rwyGroup;
  }

  public getRunwaySurfaceY(): number {
    return (this.isUsingGoogleTiles ? 36 : 0) + 4.2;
  }

  public setProceduralRunwayVisible(visible: boolean): void {
    this.showProceduralRunway = visible;
    if (visible) {
      const rwy = this.ensureRunway36();
      rwy.position.y = this.isUsingGoogleTiles ? 36 : 0;
      rwy.visible = true;
    } else if (this.proceduralRunwayGroup) {
      this.proceduralRunwayGroup.visible = false;
    }
  }

  public proceduralTerrainHeight(x: number, z: number, includeRunway = this.showProceduralRunway): number {
    if (includeRunway) {
      const inRunwayPad = Math.abs(x) < 135 && z > -1660 && z < 440;
      if (inRunwayPad) return 4.2;
    }

    const bayDist = Math.abs(x + Math.sin(z * 0.00045) * 420);
    if (bayDist < 950 && Math.abs(z + 1200) < 3800) {
      return -12;
    }

    const n1 = Math.sin(x * 0.00055) * Math.cos(z * 0.00048);
    const n2 = Math.sin(x * 0.0014 + 1.2) * Math.sin(z * 0.0013 - 0.7) * 0.45;
    const n3 = Math.cos((x + z) * 0.0028) * 0.16;
    const raw = (n1 + n2 + n3 + 0.35) * 260;

    const blend = THREE.MathUtils.smoothstep(bayDist, 800, 1650);
    return Math.max(-14, raw * blend);
  }

  public isMagratheaActive(): boolean {
    return this.magratheaActive;
  }

  public getCustomSceneLabels(): Array<{ name: string; x: number; y: number; z: number }> | null {
    if (this.magratheaActive) {
      return this.magratheaLabels;
    }
    if (this.currentBody === 'earth' && !this.isUsingGoogleTiles) {
      return [
        { name: 'Bay Suspension Bridge', x: -1450, y: 260, z: -2400 },
        { name: 'Coastal Skyline', x: 1350, y: 300, z: -1800 },
        { name: 'Runway 36', x: 0, y: 55, z: -500 },
        { name: 'Coastal Highlands', x: -3200, y: 340, z: -5200 }
      ];
    }
    return null;
  }

  private magratheaHeightAt(x: number, z: number): number {
    const s = this.magratheaSeed;
    const p1 = (s * 0.173) % 6.283;
    const p2 = (s * 0.317) % 6.283;
    const dist = Math.hypot(x, z);
    const bayMask = THREE.MathUtils.smoothstep(dist, 420, 1850);
    const n1 = Math.sin(x * 0.00048 + p1) * Math.cos(z * 0.00042 - p2);
    const n2 = Math.sin((x * 0.7 - z * 0.7) * 0.00125 + p2) * 0.55;
    const ridge = Math.abs(Math.sin((x * 0.4 + z * 0.9) * 0.00085 - p1));
    const mesa = Math.pow(Math.max(0, n1 + n2 * 0.7 + 0.35), 1.45) * 420;
    const spire = Math.pow(Math.max(0, 1 - ridge), 3.0) * 310;
    return Math.max(0, (mesa + spire) * bayMask);
  }

  public enterRandomMagratheaWorld(): { biomeName: string; startPos: THREE.Vector3 } {
    this.magratheaSeed = Math.floor(Math.random() * 100000) + 1;
    this.magratheaActive = true;
    this.lastLoadSignature = `magrathea:${this.magratheaSeed}`;
    this.disposeGoogleTiles();
    this.isUsingGoogleTiles = false;
    this.ensureProceduralWorld(false);
    this.planetaryTerrain.setVisible(false);
    if (this.horizonSkirtMesh) this.horizonSkirtMesh.visible = false;
    if (this.earthriseGroup) this.earthriseGroup.visible = false;
    if (this.saturnGroup) this.saturnGroup.visible = false;
    if (this.jupiterGroup) this.jupiterGroup.visible = false;
    if (this.cryoGeysers) this.cryoGeysers.visible = false;
    if (this.cloudsMesh) this.cloudsMesh.visible = true;

    this.disposeMagratheaGroup();
    const built = this.buildMagratheaWorld(this.magratheaSeed);
    this.magratheaGroup = built.group;
    this.magratheaBiomeName = built.biomeName;
    this.group.add(built.group);

    const startY = Math.max(260, this.magratheaHeightAt(0, 0) + 240);
    return { biomeName: this.magratheaBiomeName, startPos: new THREE.Vector3(0, startY, 0) };
  }

  public exitMagratheaWorld(): void {
    if (!this.magratheaActive && !this.magratheaGroup) return;
    this.magratheaActive = false;
    this.magratheaLabels = [];
    this.disposeMagratheaGroup();
  }

  private disposeMagratheaGroup(): void {
    if (!this.magratheaGroup) return;
    this.group.remove(this.magratheaGroup);
    this.magratheaGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => mat?.dispose());
      }
    });
    this.magratheaGroup = null;
    this.magratheaOcean = null;
  }

  private buildMagratheaWorld(seed: number): { group: THREE.Group; biomeName: string } {
    const palettes = [
      { name: 'Magrathea Violet & Gold', low: 0x3b0764, mid: 0x6d28d9, high: 0xf59e0b, peak: 0xfef08a, sea: 0x1e1b4b, spire: 0xf0abfc },
      { name: 'Betelgeuse Five Crimson Canyons', low: 0x450a0a, mid: 0xb91c1c, high: 0xf97316, peak: 0xfde68a, sea: 0x1f2937, spire: 0xfca5a5 },
      { name: 'Frogstar Teal Crystal Fjords', low: 0x042f2e, mid: 0x0f766e, high: 0x22d3ee, peak: 0xe0f2fe, sea: 0x083344, spire: 0x67e8f9 },
      { name: 'Milliways Obsidian Sunset', low: 0x090d16, mid: 0x312e81, high: 0xd946ef, peak: 0xfef08a, sea: 0x1e1b4b, spire: 0xe879f9 },
      { name: 'Damogran Twin-Sun Emerald', low: 0x064e3b, mid: 0x059669, high: 0xa3e635, peak: 0xfef9c3, sea: 0x065f46, spire: 0x6ee7b7 }
    ];
    const pal = palettes[seed % palettes.length];

    const g = new THREE.Group();
    g.name = 'magrathea_world';

    // Glowing alien sea plane (tracks aircraft horizontally in update())
    const seaGeo = new THREE.PlaneGeometry(48000, 48000);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = new THREE.MeshStandardMaterial({
      color: pal.sea,
      roughness: 0.18,
      metalness: 0.65,
      emissive: pal.sea,
      emissiveIntensity: 0.25
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.position.y = 1.0;
    this.magratheaOcean = sea;
    g.add(sea);

    // 24 km vertex-colored alien fjord/mesa terrain
    const size = 24000;
    const segs = 140;
    const terrainGeo = new THREE.PlaneGeometry(size, size, segs, segs);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cLow = new THREE.Color(pal.low);
    const cMid = new THREE.Color(pal.mid);
    const cHigh = new THREE.Color(pal.high);
    const cPeak = new THREE.Color(pal.peak);
    const tmpC = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.magratheaHeightAt(x, z);
      pos.setY(i, y);
      if (y < 60) tmpC.lerpColors(cLow, cMid, y / 60);
      else if (y < 240) tmpC.lerpColors(cMid, cHigh, (y - 60) / 180);
      else tmpC.lerpColors(cHigh, cPeak, THREE.MathUtils.clamp((y - 240) / 280, 0, 1));
      colors[i * 3] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    g.add(new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 })));

    // Deterministic RNG for crystal spires & colossal golden Magrathean Orbital Arches
    let rs = seed;
    const rnd = () => {
      rs = (rs * 16807) % 2147483647;
      return (rs - 1) / 2147483646;
    };

    const spireGeo = new THREE.ConeGeometry(38, 340, 6);
    const spireMat = new THREE.MeshStandardMaterial({
      color: pal.spire,
      emissive: pal.spire,
      emissiveIntensity: 0.28,
      roughness: 0.16,
      metalness: 0.52
    });
    const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, 30);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 30; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = 750 + rnd() * 6800;
      const sx = Math.cos(ang) * dist;
      const sz = Math.sin(ang) * dist;
      const sy = this.magratheaHeightAt(sx, sz);
      const scH = 0.65 + rnd() * 1.45;
      dummy.position.set(sx, sy + 140 * scH, sz);
      dummy.rotation.set((rnd() - 0.5) * 0.18, rnd() * Math.PI, (rnd() - 0.5) * 0.18);
      dummy.scale.set(0.6 + rnd() * 0.9, scH, 0.6 + rnd() * 0.9);
      dummy.updateMatrix();
      spireInst.setMatrixAt(i, dummy.matrix);
    }
    spireInst.instanceMatrix.needsUpdate = true;
    g.add(spireInst);

    // 4 colossal golden Magrathean Orbital Arches to swoop through!
    const archMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0x92400e,
      emissiveIntensity: 0.35,
      roughness: 0.22,
      metalness: 0.85
    });
    const archSpots: Array<[number, number, number]> = [
      [0, -1400, 0],
      [1800, -2800, 0.7],
      [-2100, -2600, -0.6],
      [400, -4800, 0.3]
    ];
    for (const [ax, az, rotY] of archSpots) {
      const ay = this.magratheaHeightAt(ax, az);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(320, 26, 12, 42, Math.PI), archMat);
      arch.position.set(ax, ay + 20, az);
      arch.rotation.y = rotY;
      g.add(arch);
    }

    // Matching Douglas Adams local landmark labels
    const rawPts: Array<{ name: string; x: number; z: number; lift: number }> = [
      { name: "Slartibartfast's Fjords", x: -1200, z: -2000, lift: 140 },
      { name: 'Deep Thought Monolith', x: 1650, z: -1800, lift: 220 },
      { name: 'Milliways Cove', x: 350, z: -3600, lift: 140 },
      { name: 'Bambleweeny Spire', x: -2400, z: -3200, lift: 260 },
      { name: 'Magrathea Orbital Arch', x: 0, z: -1400, lift: 390 },
      { name: 'Pan Galactic Sea', x: 0, z: -450, lift: 90 }
    ];
    this.magratheaLabels = rawPts.map((pt) => ({
      name: pt.name,
      x: pt.x,
      y: this.magratheaHeightAt(pt.x, pt.z) + pt.lift,
      z: pt.z
    }));

    return { group: g, biomeName: pal.name };
  }

  public getGroundHeight(
    x: number,
    z: number,
    currentAltM: number,
    dt: number,
    surfaceOverrideY?: number | null
  ): number {
    if (surfaceOverrideY !== undefined && surfaceOverrideY !== null) {
      return surfaceOverrideY;
    }
    if (this.magratheaActive) {
      return this.magratheaHeightAt(x, z);
    }
    if (this.currentBody !== 'earth') {
      return this.planetaryTerrain.sampleHeightAt(x, z);
    }
    if (this.showProceduralRunway) {
      const rwyY = this.getRunwaySurfaceY();
      if (Math.abs(x) < 135 && z > -1660 && z < 440 && currentAltM >= rwyY - 6) {
        return rwyY;
      }
    }
    if (!this.isUsingGoogleTiles || !this.tilesRenderer) {
      return Math.max(0, this.proceduralTerrainHeight(x, z));
    }

    // Fast AABB-filtered ground elevation raycast against visible tiles beneath (x, z)
    // Checks BOTH normal below-ship hits (flying under bridges safe!) AND above-ship hits (never trapped underground!).
    this.groundSampleAccum += dt;
    if (this.groundSampleAccum >= 0.07) {
      this.groundSampleAccum = 0;
      this.candidateScenes.length = 0;

      for (const tile of this.tilesRenderer.visibleTiles) {
        const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene;
        if (!scene) continue;
        this.tmpBox.setFromObject(scene);
        if (x >= this.tmpBox.min.x && x <= this.tmpBox.max.x && z >= this.tmpBox.min.z && z <= this.tmpBox.max.z) {
          this.candidateScenes.push(scene);
        }
      }

      if (this.candidateScenes.length > 0) {
        this.rayOrigin.set(x, Math.max(currentAltM + 60, 4500), z);
        this.raycaster.set(this.rayOrigin, this.downVec);
        this.raycaster.far = 9500;
        const hits = this.raycaster.intersectObjects(this.candidateScenes, true);
        if (hits.length > 0) {
          let belowHit: number | null = null;
          for (let i = 0; i < hits.length; i++) {
            if (hits[i].point.y <= currentAltM + 14) {
              belowHit = hits[i].point.y;
              break;
            }
          }
          // If NO hit is below aircraft, aircraft slipped underneath terrain -> immediately pop up to highest surface!
          this.lastGroundSample = belowHit !== null ? belowHit : hits[0].point.y;
        }
      }
    }
    return this.lastGroundSample;
  }

  public sampleSurfaceAt(x: number, z: number): number | null {
    if (this.magratheaActive) {
      return this.magratheaHeightAt(x, z);
    }
    if (this.currentBody !== 'earth') {
      return this.planetaryTerrain.sampleHeightAt(x, z);
    }
    if (!this.isUsingGoogleTiles || !this.tilesRenderer) {
      return Math.max(0, this.proceduralTerrainHeight(x, z));
    }

    this.candidateScenes.length = 0;
    for (const tile of this.tilesRenderer.visibleTiles) {
      const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene;
      if (!scene) continue;
      this.tmpBox.setFromObject(scene);
      if (x >= this.tmpBox.min.x && x <= this.tmpBox.max.x && z >= this.tmpBox.min.z && z <= this.tmpBox.max.z) {
        this.candidateScenes.push(scene);
      }
    }
    if (this.candidateScenes.length === 0) return null;

    this.rayOrigin.set(x, 3000, z);
    this.raycaster.set(this.rayOrigin, this.downVec);
    this.raycaster.far = 3600;
    const hits = this.raycaster.intersectObjects(this.candidateScenes, true);
    return hits.length > 0 ? hits[0].point.y : null;
  }

  public raycastTerrain(raycaster: THREE.Raycaster, maxDist = 25000): THREE.Vector3 | null {
    if (this.magratheaActive) {
      const orig = raycaster.ray.origin;
      const dir = raycaster.ray.direction;
      const limit = Math.min(maxDist, 12000);
      let prevT = 10;
      for (let t = 40; t <= limit; t += 40) {
        const px = orig.x + dir.x * t;
        const py = orig.y + dir.y * t;
        const pz = orig.z + dir.z * t;
        if (py <= this.magratheaHeightAt(px, pz)) {
          let lo = prevT;
          let hi = t;
          for (let k = 0; k < 6; k++) {
            const mid = (lo + hi) * 0.5;
            if (orig.y + dir.y * mid <= this.magratheaHeightAt(orig.x + dir.x * mid, orig.z + dir.z * mid)) hi = mid;
            else lo = mid;
          }
          const hx = orig.x + dir.x * hi;
          const hz = orig.z + dir.z * hi;
          return new THREE.Vector3(hx, this.magratheaHeightAt(hx, hz), hz);
        }
        prevT = t;
      }
      return null;
    }
    if (this.currentBody !== 'earth') {
      return this.planetaryTerrain.raycastTerrain(raycaster, maxDist);
    }
    raycaster.far = maxDist;
    if (this.isUsingGoogleTiles && this.tilesRenderer) {
      this.candidateScenes.length = 0;
      for (const tile of this.tilesRenderer.visibleTiles) {
        const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene;
        if (!scene) continue;
        this.tmpBox.setFromObject(scene);
        if (raycaster.ray.intersectsBox(this.tmpBox)) {
          this.candidateScenes.push(scene);
        }
      }
      if (this.candidateScenes.length === 0) return null;
      const hits = raycaster.intersectObjects(this.candidateScenes, true);
      for (let i = 0; i < hits.length; i++) {
        if (hits[i].distance >= 8) {
          return hits[i].point.clone();
        }
      }
      return null;
    }

    // Procedural Bay: fast ray-march with binary refinement against proceduralTerrainHeight
    const orig = raycaster.ray.origin;
    const dir = raycaster.ray.direction;
    const limit = Math.min(maxDist, 8000);
    const step = 30;
    let prevT = 10;
    for (let t = step; t <= limit; t += step) {
      const px = orig.x + dir.x * t;
      const py = orig.y + dir.y * t;
      const pz = orig.z + dir.z * t;
      const h = Math.max(0, this.proceduralTerrainHeight(px, pz));
      if (py <= h) {
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = orig.x + dir.x * mid;
          const my = orig.y + dir.y * mid;
          const mz = orig.z + dir.z * mid;
          if (my <= Math.max(0, this.proceduralTerrainHeight(mx, mz))) hi = mid;
          else lo = mid;
        }
        const hx = orig.x + dir.x * hi;
        const hz = orig.z + dir.z * hi;
        return new THREE.Vector3(hx, Math.max(0, this.proceduralTerrainHeight(hx, hz)), hz);
      }
      prevT = t;
    }
    return null;
  }

  public getOriginCoords(): { lat: number; lon: number; baseElevationM: number } {
    return {
      lat: this.currentOriginLat,
      lon: this.currentOriginLon,
      baseElevationM: this.currentBaseElevM
    };
  }

  public getSkyEnvMap(): THREE.Texture | null {
    return this.skyEnvRT?.texture ?? null;
  }

  public setEnvMapListener(fn: (envMap: THREE.Texture | null) => void): void {
    this.onEnvMapUpdated = fn;
    if (this.skyEnvRT) {
      fn(this.skyEnvRT.texture);
    }
  }

  private updateSkyEnvironmentMap(
    zenith: THREE.Color,
    mid: THREE.Color,
    horizon: THREE.Color,
    groundHaze: THREE.Color,
    sunCol: THREE.Color,
    activeDir: THREE.Vector3,
    overcast: number,
    night: number
  ): void {
    const q = (v: number) => Math.round(v * 20);
    const sig = `${zenith.getHexString()}|${horizon.getHexString()}|${q(activeDir.x)}|${q(activeDir.y)}|${q(activeDir.z)}|${q(overcast)}|${q(night)}`;
    if (sig === this.lastEnvSig) return;
    this.lastEnvSig = sig;

    if (!this.skyEnvCanvas) {
      this.skyEnvCanvas = document.createElement('canvas');
      this.skyEnvCanvas.width = 256;
      this.skyEnvCanvas.height = 128;
    }
    const c = this.skyEnvCanvas;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0.0, `#${zenith.getHexString()}`);
    grad.addColorStop(0.32, `#${mid.getHexString()}`);
    grad.addColorStop(0.50, `#${horizon.getHexString()}`);
    grad.addColorStop(0.58, `#${groundHaze.getHexString()}`);
    const earth = groundHaze.clone().multiplyScalar(0.55);
    grad.addColorStop(1.0, `#${earth.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    // Bright specular sun/moon hotspot so clearcoat canopies, spinners & chrome gleam realistically!
    const az = Math.atan2(activeDir.x, -activeDir.z); // -pi..pi
    const el = Math.asin(THREE.MathUtils.clamp(activeDir.y, -1, 1)); // -pi/2..pi/2
    const sx = ((az / (Math.PI * 2)) + 0.5) * c.width;
    const sy = (0.5 - el / Math.PI) * c.height;
    const sunRad = THREE.MathUtils.lerp(28, 52, overcast);
    const sunAlpha = THREE.MathUtils.lerp(0.95, 0.25, overcast) * (1 - night * 0.55);
    const sunHex = `#${sunCol.getHexString()}`;
    const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, sunRad);
    sg.addColorStop(0.0, `rgba(255,255,255,${sunAlpha.toFixed(2)})`);
    sg.addColorStop(0.28, sunHex);
    sg.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, sunRad, 0, Math.PI * 2);
    ctx.fill();

    if (!this.pmremGenerator) {
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.pmremGenerator.compileEquirectangularShader();
    }
    const tempTex = new THREE.CanvasTexture(c);
    tempTex.mapping = THREE.EquirectangularReflectionMapping;
    tempTex.colorSpace = THREE.SRGBColorSpace;
    const nextRT = this.pmremGenerator.fromEquirectangular(tempTex);
    tempTex.dispose();

    const oldRT = this.skyEnvRT;
    this.skyEnvRT = nextRT;
    if (oldRT) oldRT.dispose();

    this.onEnvMapUpdated?.(nextRT.texture);
  }

  /**
   * Re-orients the live Google Maps 3D Tiles globe to any (lat, lon, height) on Earth
   * with ZERO extra root.json API calls!
   */
  public setAnimatedWaterEnabled(enabled: boolean): void {
    const val = enabled ? 1.0 : 0.0;
    this.waterTileUniforms.uWaterEnabled.value = val;
    if (this.horizonSkirtUniforms) {
      this.horizonSkirtUniforms.uWaterEnabled.value = val;
    }
  }

  private computeSeaLevelY(): number {
    return estimateGeoidUndulationM(this.currentOriginLat, this.currentOriginLon) - this.currentBaseElevM;
  }

  public recenterGoogleOrigin(lat: number, lon: number, baseElevationM = 0): void {
    this.currentOriginLat = lat;
    this.currentOriginLon = lon;
    this.currentBaseElevM = baseElevationM;
    if (this.currentBody !== 'earth') {
      this.planetaryTerrain.recenterOrigin(lat, lon, baseElevationM);
      this.lastLoadSignature = `body:${this.currentBody}|${lat.toFixed(4)}|${lon.toFixed(4)}|${baseElevationM}`;
      if (this.reorientationPlugin && this.tilesRenderer && this.tilesRenderer.root) {
        const latRad = THREE.MathUtils.degToRad(lat);
        const lonRad = THREE.MathUtils.degToRad(lon);
        const pInternal = this.reorientationPlugin as unknown as {
          lat: number;
          lon: number;
          height: number;
        };
        pInternal.lat = latRad;
        pInternal.lon = lonRad;
        pInternal.height = baseElevationM;
        this.reorientationPlugin.transformLatLonHeightToOrigin(latRad, lonRad, baseElevationM, Math.PI);
      }
      return;
    }
    this.waterTileUniforms.uSeaLevelY.value = this.computeSeaLevelY();
    this.lastLoadSignature = `${this.currentApiKey}|${lat.toFixed(5)}|${lon.toFixed(5)}|${baseElevationM}|${this.currentQuality}`;
    if (this.reorientationPlugin && this.tilesRenderer && this.tilesRenderer.root) {
      const latRad = THREE.MathUtils.degToRad(lat);
      const lonRad = THREE.MathUtils.degToRad(lon);
      const pInternal = this.reorientationPlugin as unknown as {
        lat: number;
        lon: number;
        height: number;
      };
      pInternal.lat = latRad;
      pInternal.lon = lonRad;
      pInternal.height = baseElevationM;
      this.reorientationPlugin.transformLatLonHeightToOrigin(latRad, lonRad, baseElevationM, Math.PI);
    }
  }

  public shiftCloudScroll(dx: number, dz: number): void {
    this.waterTileUniforms.uWaterScrollXZ.value.x =
      (this.waterTileUniforms.uWaterScrollXZ.value.x + dx) % 60000;
    this.waterTileUniforms.uWaterScrollXZ.value.y =
      (this.waterTileUniforms.uWaterScrollXZ.value.y + dz) % 60000;
    if (!this.cloudUniforms) return;
    const sc = this.cloudUniforms.uCloudScroll.value;
    const wrapSpan = 19000;
    sc.x = (((sc.x - dx) % wrapSpan) + wrapSpan) % wrapSpan;
    sc.y = (((sc.y - dz) % wrapSpan) + wrapSpan) % wrapSpan;
  }

  public update(
    dt: number,
    aircraftPos: THREE.Vector3,
    aircraftVel?: THREE.Vector3,
    superCruiseHighAlt = false,
    superSpeedMps = 0,
    manualFlightSpeedMps = 0
  ): void {
    this.elapsedTime += dt;

    const planetR = getPlanetRadiusM(this.currentBody);
    const altM = Math.max(0, aircraftPos.y);
    const horizonDist = Math.sqrt(altM * altM + 2 * planetR * altM);

    // Update NASA Trek planetary terrain & TRUE tidally-locked sky coordinates
    // so Earthrise (Moon), Saturn (Enceladus/Titan) & Jupiter (Europa) stay pinned when hovering
    // and smoothly rise, cross overhead, and set behind the curved horizon as you orbit!
    const activeCfg = PLANET_CONFIGS[this.currentBody];
    const isVacuum = !activeCfg.hasAtmosphere;
    if (this.currentBody !== 'earth') {
      this.planetaryTerrain.update(aircraftPos);
      const curLL = this.planetaryTerrain.localXZToLatLon(aircraftPos.x, aircraftPos.z);
      const latR = THREE.MathUtils.degToRad(curLL.lat);
      const lonR = THREE.MathUtils.degToRad(curLL.lon);
      // Unit vector in local tangent frame (+X East, +Y Up, -Z North) toward (0° lat, 0° lon)
      const dirX = -Math.sin(lonR);
      const dirY = Math.cos(latR) * Math.cos(lonR);
      const dirZ = Math.sin(latR) * Math.cos(lonR);
      const aboveHorizon = dirY > -0.35;

      if (this.earthriseGroup && this.currentBody === 'moon') {
        this.earthriseGroup.visible = aboveHorizon;
        const dist = 52000;
        this.earthriseGroup.position.set(
          aircraftPos.x + dirX * dist,
          aircraftPos.y + dirY * dist,
          aircraftPos.z + dirZ * dist
        );
        if (this.earthriseMesh) this.earthriseMesh.rotation.y += dt * 0.008;
      }
      if (this.saturnGroup && (this.currentBody === 'enceladus' || this.currentBody === 'titan')) {
        this.saturnGroup.visible = aboveHorizon;
        const dist = this.currentBody === 'titan' ? 56000 : 38000;
        this.saturnGroup.position.set(
          aircraftPos.x + dirX * dist,
          aircraftPos.y + dirY * dist,
          aircraftPos.z + dirZ * dist
        );
        if (this.saturnMesh) this.saturnMesh.rotation.y += dt * 0.012;
      }
      if (this.jupiterGroup && this.currentBody === 'europa') {
        this.jupiterGroup.visible = aboveHorizon;
        const dist = 36000;
        this.jupiterGroup.position.set(
          aircraftPos.x + dirX * dist,
          aircraftPos.y + dirY * dist,
          aircraftPos.z + dirZ * dist
        );
        if (this.jupiterMesh) this.jupiterMesh.rotation.y += dt * 0.018;
      }
      if (this.cryoGeysers && this.cryoPos && this.cryoSeeds && this.currentBody === 'enceladus') {
        this.cryoGeysers.visible = true;
        const pos = this.cryoPos;
        const seeds = this.cryoSeeds;
        const count = seeds.length / 5;
        for (let i = 0; i < count; i++) {
          let ph = seeds[i * 5 + 2] + dt * seeds[i * 5 + 3];
          if (ph > 1) ph -= 1;
          seeds[i * 5 + 2] = ph;
          const h = ph * 1150;
          const drift = seeds[i * 5 + 4] * h;
          pos[i * 3 + 0] = seeds[i * 5 + 0] + drift;
          pos[i * 3 + 1] = h;
          pos[i * 3 + 2] = seeds[i * 5 + 1] + drift * 0.6;
        }
        (this.cryoGeysers.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    const altFogScale = isVacuum
      ? 0
      : altM > 250
      ? THREE.MathUtils.clamp(
          Math.pow(250 / altM, this.currentBody === 'titan' ? 1.85 : this.currentBody === 'mars' ? 1.55 : 1.35),
          0.0025,
          1.0
        )
      : 1.0;
    const effFogDensity = isVacuum
      ? 0
      : Math.max(
          this.baseFogDensity * altFogScale,
          this.currentBody === 'mars' || this.currentBody === 'titan'
            ? 0.0000005
            : 0.65 / Math.max(350000, horizonDist)
        );
    if (this.sceneFog) {
      this.sceneFog.density = effFogDensity;
    }
    if (this.cloudUniforms) {
      this.cloudUniforms.uFogDensity.value = effFogDensity;
    }
    if (this.oceanUniforms) {
      this.oceanUniforms.uFogDensity.value = effFogDensity;
    }
    if (this.skyUniforms) {
      this.skyUniforms.uHorizonDip.value = -horizonDist / (planetR + altM);
      this.skyUniforms.uSpaceFactor.value = isVacuum
        ? 1.0
        : THREE.MathUtils.clamp((altM - (this.currentBody === 'titan' ? 6000 : 12000)) / 36000, 0, 0.92);
    }
    if (this.horizonSkirtMesh && this.horizonSkirtUniforms) {
      this.horizonSkirtMesh.visible = this.currentBody === 'earth' && this.isUsingGoogleTiles;
      this.horizonSkirtUniforms.uCenterXZ.value.set(aircraftPos.x, aircraftPos.z);
      this.horizonSkirtUniforms.uMaxRadius.value = Math.min(
        Math.max(220000, horizonDist * 1.12),
        2400000
      );
      this.horizonSkirtUniforms.uFogDensity.value = effFogDensity;
      this.horizonSkirtUniforms.uTime.value = this.elapsedTime;
    }
    this.waterTileUniforms.uWaterTime.value = this.elapsedTime;
    this.waterTileUniforms.uSeaLevelY.value = this.computeSeaLevelY();
    this.waterTileUniforms.uWaterAltFade.value = 1.0 - THREE.MathUtils.smoothstep(altM, 16000, 34000);
    this.camera.getWorldPosition(this._waterCamPos);
    this.waterTileUniforms.uWaterCamPos.value.copy(this._waterCamPos);
    if (this.rainLines) {
      this.rainLines.visible = this.currentWeather.rainIntensity > 0.05 && altM < 2400;
    }

    if (this.skyMesh) {
      this.skyMesh.position.copy(aircraftPos);
    }
    if (this.celestialSky) {
      this.celestialSky.group.position.copy(aircraftPos);
      const altStarBoost = isVacuum
        ? 1.0
        : THREE.MathUtils.smoothstep(altM, this.currentBody === 'titan' ? 12000 : 16000, 48000);
      const effStarVis = Math.max(this.baseStarVis, altStarBoost * 0.96);
      const effMwVis = Math.max(this.baseMilkyWayVis, altStarBoost * 0.48);
      const horizonDip = -horizonDist / (planetR + altM);
      const spaceFactor = this.skyUniforms ? this.skyUniforms.uSpaceFactor.value : isVacuum ? 1.0 : 0.0;
      this.celestialSky.group.visible = effStarVis > 0.015;
      if (this.celestialSky.group.visible) {
        this.celestialSky.starUniforms.uOpacity.value = effStarVis;
        this.celestialSky.starUniforms.uTime.value = this.elapsedTime;
        this.celestialSky.starUniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
        this.celestialSky.starUniforms.uHorizonDip.value = horizonDip;
        this.celestialSky.starUniforms.uSpaceFactor.value = spaceFactor;
        this.celestialSky.milkyWayUniforms.uMilkyWayOpacity.value = effMwVis;
        this.celestialSky.milkyWayUniforms.uHorizonDip.value = horizonDip;
        this.celestialSky.milkyWayUniforms.uSpaceFactor.value = spaceFactor;
      }
    }

    // Periodic Thunderstorm Lightning Flashes (double-flicker + thunder audio trigger!)
    if (this.currentWeather.hasLightning) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningFlash = 1.0;
        this.lightningCooldown = 5.0 + Math.random() * 9.5;
        this.onLightningCallback?.();
      }
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.5);
      const pulse = this.lightningFlash > 0.45 || (this.lightningFlash > 0.14 && this.lightningFlash < 0.28)
        ? this.lightningFlash
        : this.lightningFlash * 0.25;
      if (this.skyUniforms) this.skyUniforms.lightningFlash.value = pulse;
      if (this.cloudUniforms) this.cloudUniforms.uLightning.value = pulse;
      this.syncGoogleTileTint(pulse);
    } else if (this.skyUniforms && this.skyUniforms.lightningFlash.value !== 0) {
      this.skyUniforms.lightningFlash.value = 0;
      if (this.cloudUniforms) this.cloudUniforms.uLightning.value = 0;
      this.syncGoogleTileTint(0);
    }

    // Update 3D Rain Streaks around cockpit (modulo wrap -> infinite seamless rain!)
    if (this.rainLines && this.rainLines.visible && this.rainSeeds) {
      const posAttr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const count = this.rainSeeds.length / 4;
      const vx = aircraftVel ? aircraftVel.x : 0;
      const vy = aircraftVel ? aircraftVel.y : 0;
      const vz = aircraftVel ? aircraftVel.z : 0;
      const streakScale = 0.022 + this.currentWeather.rainIntensity * 0.014;
      const windRad = THREE.MathUtils.degToRad(this.currentWeather.windDirDeg);
      const wx = -Math.sin(windRad) * this.currentWeather.windSpeedMps * 0.5;
      const wz = Math.cos(windRad) * this.currentWeather.windSpeedMps * 0.5;

      for (let i = 0; i < count; i++) {
        let rx = this.rainSeeds[i * 4 + 0];
        let ry = this.rainSeeds[i * 4 + 1];
        let rz = this.rainSeeds[i * 4 + 2];
        const fall = this.rainSeeds[i * 4 + 3];

        rx += (wx - vx * 0.45) * dt;
        ry -= (fall + vy * 0.35) * dt;
        rz += (wz - vz * 0.45) * dt;

        // Wrap cleanly inside 32m x 20m x 32m box around cockpit
        if (rx > 16) rx -= 32;
        else if (rx < -16) rx += 32;
        if (ry < -10) ry += 20;
        else if (ry > 10) ry -= 20;
        if (rz > 16) rz -= 32;
        else if (rz < -16) rz += 32;

        this.rainSeeds[i * 4 + 0] = rx;
        this.rainSeeds[i * 4 + 1] = ry;
        this.rainSeeds[i * 4 + 2] = rz;

        const worldX = aircraftPos.x + rx;
        const worldY = aircraftPos.y + ry;
        const worldZ = aircraftPos.z + rz;
        const sx = (wx - vx * 0.45) * streakScale;
        const sy = -fall * streakScale;
        const sz = (wz - vz * 0.45) * streakScale;

        const base = i * 6;
        arr[base + 0] = worldX;
        arr[base + 1] = worldY;
        arr[base + 2] = worldZ;
        arr[base + 3] = worldX + sx;
        arr[base + 4] = worldY + sy;
        arr[base + 5] = worldZ + sz;
      }
      posAttr.needsUpdate = true;
    }

    if (this.oceanUniforms && this.proceduralGroup?.visible) {
      this.oceanUniforms.uTime.value = this.elapsedTime;
    }
    if (this.proceduralOceanMesh && this.proceduralGroup?.visible) {
      this.proceduralOceanMesh.position.set(aircraftPos.x, 0, aircraftPos.z);
    }
    if (this.magratheaOcean && this.magratheaActive) {
      this.magratheaOcean.position.set(aircraftPos.x, 1.0, aircraftPos.z);
    }

    // Live PAPI glide-slope lights when approaching Runway 36 (touchdown zone z = 70, 3° nominal glidepath)
    if (this.papiLights.length === 4 && this.showProceduralRunway) {
      const rwyY = this.getRunwaySurfaceY();
      const dist = Math.max(30, aircraftPos.z - 70);
      const glideAngleDeg = THREE.MathUtils.radToDeg(Math.atan2(Math.max(0, aircraftPos.y - rwyY), dist));
      this.papiLights[0].color.setHex(glideAngleDeg > 2.5 ? 0xffffff : 0xef4444);
      this.papiLights[1].color.setHex(glideAngleDeg > 2.83 ? 0xffffff : 0xef4444);
      this.papiLights[2].color.setHex(glideAngleDeg > 3.17 ? 0xffffff : 0xef4444);
      this.papiLights[3].color.setHex(glideAngleDeg > 3.5 ? 0xffffff : 0xef4444);
    }

    if (this.cloudUniforms) {
      this.cloudUniforms.uCloudCenter.value.set(aircraftPos.x, aircraftPos.z);

      const windRad = THREE.MathUtils.degToRad(this.currentWeather.windDirDeg);
      let scrollDx = -Math.sin(windRad) * this.currentWeather.windSpeedMps * dt;
      let scrollDz = Math.cos(windRad) * this.currentWeather.windSpeedMps * dt;

      // During Super-Superman globe travel, aircraftPos.xz stays at (0, 0) while Earth moves beneath you:
      // stream clouds rapidly backward opposite your flight track (log-compressed at hypersonic speeds to avoid strobing!)
      if (superSpeedMps > 1 && aircraftVel) {
        const hSpeed = Math.hypot(aircraftVel.x, aircraftVel.z);
        if (hSpeed > 1) {
          const visualSpeed =
            hSpeed <= 2400 ? hSpeed : 2400 + Math.log10(1 + (hSpeed - 2400) / 1400) * 1850;
          scrollDx += -(aircraftVel.x / hSpeed) * visualSpeed * dt;
          scrollDz += -(aircraftVel.z / hSpeed) * visualSpeed * dt;
        }
      }

      const sc = this.cloudUniforms.uCloudScroll.value;
      const wrapSpan = 19000;
      sc.x = ((sc.x + scrollDx) % wrapSpan + wrapSpan) % wrapSpan;
      sc.y = ((sc.y + scrollDz) % wrapSpan + wrapSpan) % wrapSpan;
    }

    if (this.tilesRenderer) {
      try {
        const inVr = this.renderer.xr.isPresenting;
        this.camera.updateWorldMatrix(true, false);
        this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();

        const baseTarget = this.getErrorTarget(this.currentQuality, inVr);
        const tileSpeedMps = Math.max(superSpeedMps, manualFlightSpeedMps);
        if (tileSpeedMps <= 800) {
          this.tilesRenderer.maxDepth = Infinity;
          this.tilesRenderer.errorTarget = baseTarget;
        } else if (tileSpeedMps <= 6000) {
          const t = (tileSpeedMps - 800) / 5200;
          this.tilesRenderer.maxDepth = Math.round(THREE.MathUtils.lerp(20, 14, t));
          this.tilesRenderer.errorTarget = THREE.MathUtils.lerp(baseTarget, 22, t);
        } else if (tileSpeedMps <= 50000) {
          const t = (tileSpeedMps - 6000) / 44000;
          this.tilesRenderer.maxDepth = Math.round(THREE.MathUtils.lerp(14, 11, t));
          this.tilesRenderer.errorTarget = THREE.MathUtils.lerp(22, 42, t);
        } else {
          const t = THREE.MathUtils.clamp((tileSpeedMps - 50000) / 320000, 0, 1);
          this.tilesRenderer.maxDepth = Math.round(THREE.MathUtils.lerp(11, 9, t));
          this.tilesRenderer.errorTarget = THREE.MathUtils.lerp(42, 66, t);
        }
        void superCruiseHighAlt;

        if (inVr) {
          if (
            this.camera.projectionMatrix.elements[15] === 1 ||
            Math.abs(this.camera.projectionMatrix.elements[5]) < 0.05
          ) {
            this.camera.aspect = 1.0;
            this.camera.fov = 95;
            this.camera.updateProjectionMatrix();
          }
          this.tilesRenderer.setResolution(this.camera, 1832, 1920);
        } else {
          this.tilesRenderer.setResolutionFromRenderer(this.camera, this.renderer);
        }

        this.tilesRenderer.group.updateMatrixWorld(true);
        this.tilesRenderer.update();
      } catch (err) {
        console.warn('Tiles update warning:', err);
      }
    }
  }

  public dispose(): void {
    this.celestialSky?.dispose();
    this.disposeGoogleTiles();
  }
}
