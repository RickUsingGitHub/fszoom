import * as THREE from 'three';
import { Scheduler } from '3d-tiles-renderer';
import { AIRCRAFT_CONFIGS, LOCATION_PRESETS, LOCATION_REGIONS } from './aircraft/aircraftConfigs';
import { AircraftRig, buildAircraftRig } from './aircraft/AircraftBuilder';
import {
  hasBuiltInAircraftGlb,
  loadBuiltInAircraftGlb,
  loadCustomAircraftGlb
} from './aircraft/GlbAircraftLoader';
import { FlightAudio } from './audio/FlightAudio';
import { CockpitInteractor, DesktopCameraPreset } from './input/CockpitInteractor';
import {
  HOTAS_AXIS_ROLES,
  HOTAS_BUTTON_ACTIONS,
  HotasAxisRole,
  HotasButtonAction,
  HotasDeviceInfo
} from './input/HotasManager';
import { VoiceEngineMic } from './input/VoiceEngineMic';
import { VoiceNavCommand } from './input/VoiceNavCommand';
import { FlightDynamics, SupermanPose } from './physics/FlightDynamics';
import { HudMiniMap } from './ui/HudMiniMap';
import {
  AircraftId,
  AircraftModelStyle,
  CelestialBody,
  ControlInputs,
  FlightMode,
  InteractiveControl,
  LaunchScenario,
  LightingMode,
  LiveWeatherState,
  LocationRegionId,
  ScenicCamMode,
  SimSettings,
  TilesQuality,
  UnitSystem,
  WeatherMode
} from './types';
import { APP_VERSION } from './version';
import { AirTrafficManager, TrafficSummary } from './world/AirTrafficManager';
import { BushfireManager, BushfireTelemetry } from './world/BushfireManager';
import {
  computePathwayDistanceKm,
  decodePathwayFromHash,
  deleteCustomPathway,
  encodePathwayToShareUrl,
  FAMOUS_PATHWAYS,
  getAllPathways,
  getPathwayById,
  loadCustomPathways,
  matchPathwayByQuery,
  PATHWAY_GROUPS,
  PathwayWaypoint,
  saveCustomPathway
} from './world/FamousPathways';
import { PathwayAutopilot, PathwayTelemetry } from './world/PathwayAutopilot';
import { PathwayMapPicker } from './ui/PathwayMapPicker';
import { VrPaletteAction, VrPaletteTab, VrQuickPalette } from './ui/VrQuickPalette';
import {
  computeSolarState,
  fetchLiveWeather,
  formatHourLabel,
  getPresetWeather,
  SolarState
} from './world/LiveEnvironment';
import { LandmarkPinsManager } from './world/LandmarkPinsManager';
import { PlaceLabelsManager } from './world/PlaceLabelsManager';
import { formatDistance, NearbyLandmark, PlaceGuideService } from './world/PlaceGuideService';
import {
  geodesicStepFromOrigin,
  getPlanetRadiusM,
  PLANET_CONFIGS
} from './world/PlanetaryData';
import { PlanetaryOpsManager, PlanetaryOpsTelemetry } from './world/PlanetaryOpsManager';
import { CourseTelemetry, SkyCourseManager } from './world/SkyCourseManager';
import { OpsEventStatus, SpecialOpsManager } from './world/SpecialOpsManager';
import { SpeedLinesEffect } from './world/SpeedLinesEffect';
import { WarpCutsceneEffect } from './world/WarpCutsceneEffect';
import { ImprobabilityEventManager } from './world/ImprobabilityEventManager';
import { MarvinContext, pickMarvinRemark } from './audio/AtcChatter';
import {
  fetchTerrainElevationM,
  formatCoordLabel,
  parseCoordinateString,
  ResolvedDestination,
  resolveDestination,
  SuperTravelController,
  SuperTravelFrame
} from './world/SuperTravelController';
import { WorldManager } from './world/WorldManager';

// Workaround for Three.js r173-r174 + Meta Quest 2 WebXR black-screen bug:
// XRProjectionLayer + WebGL2 MSAA conflicts on Quest 2 Adreno GPUs and renders black frames.
// Forcing the standard XRWebGLLayer pipeline fixes Quest 2 immersive VR rendering cleanly.
let forcedLegacyXrLayer = false;
if (typeof window !== 'undefined' && 'XRWebGLBinding' in window) {
  try {
    const proto = (window as unknown as { XRWebGLBinding?: { prototype?: Record<string, unknown> } })
      .XRWebGLBinding?.prototype;
    if (proto && 'createProjectionLayer' in proto) {
      delete proto.createProjectionLayer;
      forcedLegacyXrLayer = !('createProjectionLayer' in proto);
    }
  } catch {
    forcedLegacyXrLayer = false;
  }
}

function sendVrLog(event: string, data: Record<string, unknown> = {}): void {
  // Only post to Vite's local Quest VR debug endpoint when running HTTPS dev server
  if (!import.meta.env.DEV || window.location.protocol !== 'https:') return;
  try {
    const payload = JSON.stringify({ v: APP_VERSION, event, ...data });
    fetch('/api/vr-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true
    }).catch(() => {});
  } catch {
    // ignore
  }
}

window.addEventListener('error', (e) => {
  sendVrLog('window_error', { msg: e.message, file: e.filename, line: e.lineno });
});
window.addEventListener('unhandledrejection', (e) => {
  sendVrLog('unhandled_rejection', { reason: String(e.reason) });
});

const STORAGE_KEY = 'fszoom_settings_v1';
const LEGACY_STORAGE_KEY = 'skyquest_vr_settings_v1';

function formatSpeed(mps: number, units: UnitSystem): string {
  if (units === 'aviation') return `${Math.round(mps * 1.94384).toLocaleString()} kt`;
  if (units === 'imperial') return `${Math.round(mps * 2.23694).toLocaleString()} mph`;
  return `${Math.round(mps * 3.6).toLocaleString()} km/h`;
}

function supermanSpeedBarFrac(kmh: number): number {
  if (kmh <= 2000) return THREE.MathUtils.clamp((kmh / 2000) * 0.5, 0, 0.5);
  return THREE.MathUtils.clamp(0.5 + 0.5 * (Math.log(kmh / 2000) / Math.log(50)), 0.5, 1);
}

function formatHighSpeed(mps: number, units: UnitSystem): string {
  const kmh = mps * 3.6;
  if (units === 'aviation') {
    const kts = mps * 1.94384;
    return kts >= 1800 ? `${Math.round(kts / 60).toLocaleString()} nm/min` : `${Math.round(kts)} kt`;
  }
  if (units === 'imperial') {
    const mph = mps * 2.23694;
    return mph >= 1800 ? `${Math.round(mph / 60).toLocaleString()} mi/min` : `${Math.round(mph)} mph`;
  }
  return kmh >= 3000 ? `${Math.round(kmh / 60).toLocaleString()} km/min` : `${Math.round(kmh)} km/h`;
}

function formatAltitude(altM: number, units: UnitSystem): string {
  if (units === 'metric') return `${Math.round(altM).toLocaleString()} m`;
  return `${Math.round(altM * 3.28084).toLocaleString()} ft`;
}

function formatVsi(velYMps: number, units: UnitSystem): string {
  const sign = velYMps >= 0 ? '+' : '';
  if (units === 'metric') {
    const abs = Math.abs(velYMps);
    return `${sign}${abs >= 10 ? velYMps.toFixed(0) : velYMps.toFixed(1)} m/s`;
  }
  return `${sign}${Math.round(velYMps * 196.85)} fpm`;
}

function formatWind(windMps: number, units: UnitSystem): string {
  if (units === 'aviation') return `${Math.round(windMps * 1.94384)}kt`;
  if (units === 'imperial') return `${Math.round(windMps * 2.23694)}mph`;
  return `${Math.round(windMps * 3.6)}km/h`;
}

function formatTempPart(tempC: number | null, units: UnitSystem): string {
  if (tempC === null) return '';
  if (units === 'imperial') return `${Math.round((tempC * 9) / 5 + 32)}°F · `;
  return `${tempC}°C · `;
}

function formatDistanceKm(km: number, units: UnitSystem, decimals = 1): string {
  if (units === 'aviation') return `${(km * 0.539957).toFixed(decimals)} nm`;
  if (units === 'imperial') return `${(km * 0.621371).toFixed(decimals)} mi`;
  return `${km.toFixed(decimals)} km`;
}

class VrStatusPlaque {
  public readonly root = new THREE.Group();
  public readonly controls: InteractiveControl[] = [];

  private bodyMesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private accum = 0;
  private lastSignature = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 300;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    // Clean, buttonless frameless glass card (0.56m x 0.165m) floating 45° overhead facing 45° down
    this.bodyMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.165),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true })
    );
    this.root.add(this.bodyMesh);
  }

  public update(
    dt: number,
    mode: FlightMode,
    hint: string,
    micEnabled: boolean,
    micLevel: number,
    warning: string,
    seatCm: number,
    envLabel: string,
    supermanInfo?: {
      active: boolean;
      pose: SupermanPose;
      speedKmh: number;
      boostNorm: number;
      units?: UnitSystem;
      altitudeM?: number;
      headingDeg?: number;
      verticalSpeedMps?: number;
    },
    pathwayActive = false
  ): void {
    this.accum += dt;
    if (this.accum < 0.08) return;
    this.accum = 0;

    // Skip GPU texture upload when panel content hasn't changed!
    const micBucket = mode === 'arms_out' ? Math.round(micLevel * 25) : 0;
    const smUnits: UnitSystem = supermanInfo?.units ?? 'metric';
    const smSig = supermanInfo?.active
      ? `SM|${supermanInfo.pose}|${Math.round(supermanInfo.speedKmh / 2)}|${Math.round(supermanInfo.boostNorm * 10)}|${smUnits}|${Math.round(supermanInfo.altitudeM ?? 0)}|${Math.round(supermanInfo.headingDeg ?? 0)}|${Math.round((supermanInfo.verticalSpeedMps ?? 0) * 10)}`
      : '';
    const sig = `${mode}|${smSig}|${pathwayActive}|${hint}|${micEnabled}|${micBucket}|${warning}|${seatCm}|${envLabel}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, 1024, 300);
    ctx.fillStyle = 'rgba(7, 17, 30, 0.90)';
    const smHyper = Boolean(supermanInfo?.active && supermanInfo.speedKmh >= 6000);
    ctx.strokeStyle = warning
      ? '#ef4444'
      : smHyper
      ? '#e879f9'
      : supermanInfo?.active && supermanInfo.boostNorm > 0.65
      ? '#fbbf24'
      : '#38bdf8';
    ctx.lineWidth = 8;
    ctx.fillRect(6, 6, 1012, 288);
    ctx.strokeRect(6, 6, 1012, 288);

    ctx.font = 'bold 40px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = supermanInfo?.active && supermanInfo.boostNorm > 0.65 ? '#fde047' : '#7dd3fc';
    const modeTitle = supermanInfo?.active
      ? `SUPERMAN · v${APP_VERSION}`
      : mode === 'arms_out'
      ? `ARMS-OUT · v${APP_VERSION}`
      : mode === 'cockpit_strict'
      ? `STRICT · v${APP_VERSION}`
      : `FORGIVING · v${APP_VERSION}`;
    ctx.fillText(modeTitle, 36, 66);

    if (warning) {
      ctx.fillStyle = '#f87171';
      ctx.textAlign = 'right';
      ctx.fillText(warning, 988, 62);
      ctx.textAlign = 'left';
    } else if (supermanInfo?.active) {
      const altTxt = formatAltitude(supermanInfo.altitudeM ?? 0, smUnits);
      const hdgTxt = Math.round(supermanInfo.headingDeg ?? 0)
        .toString()
        .padStart(3, '0');
      ctx.fillStyle = '#a7f3d0';
      ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`ALT ${altTxt} · HDG ${hdgTxt}°`, 988, 60);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = '#a7f3d0';
      ctx.font = 'bold 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`SEAT ${seatCm >= 0 ? '+' : ''}${seatCm}cm`, 988, 64);
      ctx.textAlign = 'left';
    }

    if (supermanInfo?.active) {
      const kmh = Math.round(supermanInfo.speedKmh);
      const speedText = formatSpeed(supermanInfo.speedKmh / 3.6, smUnits);
      const isHyper = supermanInfo.pose === 'superman' && kmh >= 6000;
      const isBoost = supermanInfo.pose === 'superman' && supermanInfo.boostNorm > 0.65;
      const machStr = kmh >= 1225 ? ` (M${(kmh / 1225).toFixed(1)})` : '';
      const poseLine =
        supermanInfo.pose === 'hover'
          ? kmh >= 5
            ? `JOYSTICK · ${speedText}`
            : `FLOAT IN PLACE · ${speedText}`
          : supermanInfo.pose === 'glide'
          ? `EAGLE GLIDE · ${speedText}`
          : isHyper
          ? `HYPERSONIC · ${speedText}${machStr}`
          : isBoost
          ? `SUPERSONIC · ${speedText}${machStr}`
          : `SUPERMAN · ${speedText}${machStr}`;
      ctx.fillStyle = isHyper ? '#f5d0fe' : isBoost ? '#fef08a' : '#f1f5f9';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
      ctx.fillText(poseLine, 36, 122);

      const vsiTxt = formatVsi(supermanInfo.verticalSpeedMps ?? 0, smUnits);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`VSI ${vsiTxt}`, 988, 122);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(36, 144, 952, 34);
      ctx.fillStyle =
        supermanInfo.pose === 'hover'
          ? '#34d399'
          : isHyper
          ? '#e879f9'
          : isBoost
          ? '#f59e0b'
          : supermanInfo.pose === 'glide'
          ? '#818cf8'
          : '#38bdf8';
      ctx.fillRect(36, 144, 952 * supermanSpeedBarFrac(kmh), 34);

      const isTileStat = hint.startsWith('3D:') || hint.startsWith('Procedural');
      if (hint && !isTileStat) {
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 25px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(hint.slice(0, 56), 36, 220);
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
        ctx.fillText((isTileStat ? hint : '').slice(0, 38), 36, 220);
        ctx.font = '24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(envLabel.slice(0, 34), 988, 220);
        ctx.textAlign = 'left';
      }

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(
        pathwayActive
          ? 'L-Stick ↕ Spd · R-Stick ↕ AGL · L-Y: Palette · R-Grip: Voice'
          : 'L-Y / Wrist: Palette · R-Grip: Voice · L-Grip: Names · B: Exit',
        36,
        268
      );
    } else if (mode === 'arms_out') {
      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(
        micEnabled ? 'MIC ENGINE THRUST: ACTIVE' : 'SPREAD ARMS · TRIGGER = BOOST',
        36,
        132
      );
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(36, 158, 952, 46);
      ctx.fillStyle = micLevel > 0.7 ? '#f59e0b' : '#10b981';
      ctx.fillRect(36, 158, 952 * THREE.MathUtils.clamp(micLevel, 0, 1), 46);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(
        pathwayActive
          ? 'L-Stick ↕ Spd · R-Stick ↕ AGL · L-Y: Palette · B: Exit'
          : `${envLabel} · L-Y: Palette · R-Grip: Voice`,
        36,
        256
      );
    } else {
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(hint ? hint.slice(0, 48) : 'Side-Wall Btns: Seat −/+ · L-Y: Palette', 36, 156);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(
        pathwayActive
          ? 'L-Stick ↕ Spd · R-Stick ↕ AGL · L-Y: Palette · B: Exit'
          : 'L-Y/Wrist: Palette · L-Grip: Names · R-Grip: Voice · B: Exit',
        36,
        248
      );
    }

    this.tex.needsUpdate = true;
  }
}

class VrGuideCard {
  public readonly root = new THREE.Group();
  public readonly controls: InteractiveControl[] = [];
  public active = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private nextBtnMesh: THREE.Mesh;
  private closeBtnMesh: THREE.Mesh;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 460;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    const bodyMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.28),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true })
    );
    this.root.add(bodyMesh);

    // Tactile 3D VR buttons neatly along bottom edge of the 45° overhead fact card
    this.nextBtnMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.042, 0.018),
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0x78350f,
        roughness: 0.35,
        metalness: 0.2
      })
    );
    this.nextBtnMesh.position.set(-0.14, -0.168, 0.005);
    this.root.add(this.nextBtnMesh);

    this.closeBtnMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.042, 0.018),
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        emissive: 0x1e293b,
        roughness: 0.35,
        metalness: 0.2
      })
    );
    this.closeBtnMesh.position.set(0.17, -0.168, 0.005);
    this.root.add(this.closeBtnMesh);

    this.controls.push(
      {
        id: 'vr_guide_next',
        label: 'Next Fact / Facts Here',
        kind: 'toggle',
        mesh: this.nextBtnMesh,
        highlightMeshes: [this.nextBtnMesh],
        getStatus: () => 'Tap for next landmark fact'
      },
      {
        id: 'vr_guide_close',
        label: 'Close Fact Card & Pins',
        kind: 'toggle',
        mesh: this.closeBtnMesh,
        highlightMeshes: [this.closeBtnMesh],
        getStatus: () => 'Tap to close card and clear pins'
      }
    );

    this.root.visible = false;
  }

  private drawWrapped(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines: number
  ): void {
    const words = text.replace(/\s+/g, ' ').trim().split(' ');
    let line = '';
    let drawn = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        drawn++;
        if (drawn === maxLines) {
          ctx.fillText(`${line}…`, x, y);
          return;
        }
        ctx.fillText(line, x, y);
        y += lineHeight;
        line = words[i];
      } else {
        line = test;
      }
    }
    if (line && drawn < maxLines) {
      ctx.fillText(line, x, y);
    }
  }

  public show(badge: string, title: string, meta: string, text: string, showNext: boolean, nextLabel = 'NEXT FACT ▶'): void {
    this.active = true;
    this.nextBtnMesh.visible = showNext;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, 1024, 460);
    ctx.fillStyle = 'rgba(7, 17, 30, 0.92)';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 8;
    ctx.fillRect(6, 6, 1012, 448);
    ctx.strokeRect(6, 6, 1012, 448);

    ctx.textAlign = 'left';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(badge, 36, 56);

    if (meta) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(meta.slice(0, 32), 988, 56);
      ctx.textAlign = 'left';
    }

    ctx.font = '800 42px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#f8fafc';
    const cleanTitle = title.length > 34 ? `${title.slice(0, 33)}…` : title;
    ctx.fillText(cleanTitle, 36, 114);

    ctx.font = '29px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#e2e8f0';
    this.drawWrapped(ctx, text, 36, 172, 952, 40, 5);

    // Clear bottom footer legend directly above the 3D buttons
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fillRect(24, 392, 976, 48);
    ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    if (showNext) {
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'left';
      ctx.fillText(`◀ AMBER BTN: ${nextLabel}`, 44, 425);
    }
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.fillText('GREY BTN: ✕ CLOSE & CLEAR PINS ▶', 980, 425);

    this.tex.needsUpdate = true;
  }

  public hide(): void {
    this.active = false;
    this.root.visible = false;
  }
}

class FszoomApp {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private world: WorldManager;
  private btnLoadGlb = document.getElementById('btn-load-glb') as HTMLButtonElement;
  private inputCustomGlb = document.getElementById('input-custom-glb') as HTMLInputElement;
  private glbStatusPill = document.getElementById('glb-status-pill')!;
  private btnClearGlb = document.getElementById('btn-clear-glb') as HTMLButtonElement;
  private skyCourse: SkyCourseManager;
  private bushfire: BushfireManager;
  private pathwayAutopilot: PathwayAutopilot;
  private planetaryOps: PlanetaryOpsManager;
  private lastPlanetaryTel: PlanetaryOpsTelemetry | null = null;
  private earthKeyWrap = document.getElementById('earth-key-wrap')!;
  private planetarySourceBanner = document.getElementById('planetary-source-banner')!;
  private planetarySourceText = document.getElementById('planetary-source-text')!;
  private inputCesiumToken = document.getElementById('input-cesium-token') as HTMLInputElement;
  private specialOps: SpecialOpsManager;
  private airTraffic: AirTrafficManager;
  private physics: FlightDynamics;
  private interactor: CockpitInteractor;
  private audio: FlightAudio;
  private voiceMic: VoiceEngineMic;
  private voiceNav: VoiceNavCommand;
  private superTravel: SuperTravelController;
  private placeGuide = new PlaceGuideService();
  private landmarkPins = new LandmarkPinsManager();
  private placeLabels = new PlaceLabelsManager();
  private activeGuideLandmarks: NearbyLandmark[] = [];
  private activeGuideIndex = 0;
  private activeGuideSpokenText = '';
  private guideSpeaking = false;
  private guideRequestSeq = 0;
  private guideBannerHint = '';

  private aircraftRig: AircraftRig | null = null;
  private customGlbModel: THREE.Group | null = null;
  private customGlbName = '';
  private glbLoadSeq = 0;
  private vrPlaque: VrStatusPlaque;
  private vrGuideCard: VrGuideCard;
  private vrQuickPalette: VrQuickPalette;
  private vrPaletteTab: VrPaletteTab = 'quick';
  private vrRoutePage = 0;
  private vrPinPlantMode = false;
  private vrPlantedPins: Array<{ wp: PathwayWaypoint; mesh: THREE.Group }> = [];
  private vrPinGroup = new THREE.Group();
  private vrPinHoverMarker: THREE.Mesh;
  private vrPinPreviewLine: THREE.Line;
  private vrWristMountedOn: THREE.Object3D | null = null;
  private readonly _wristPos = new THREE.Vector3();
  private readonly _wristQuat = new THREE.Quaternion();
  private readonly _wristUp = new THREE.Vector3();
  private readonly _camWorldPos = new THREE.Vector3();
  private readonly _toCam = new THREE.Vector3();
  private scenicCamMode: ScenicCamMode = 'cockpit';
  private speedLines: SpeedLinesEffect;
  private warpCutscene: WarpCutsceneEffect;
  private improbabilityEvents: ImprobabilityEventManager;
  private marvinFollowupTimer = 0;
  private marvinFollowupContext: MarvinContext | null = null;
  private plaidAudioTriggered = false;
  private vrVignetteMesh: THREE.Mesh;
  private vrVignetteMat: THREE.MeshBasicMaterial;
  private settings: SimSettings;
  private controls: ControlInputs;
  private readonly bundledApiKey = ((import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '').trim();

  private simRunning = false;
  private xrSupported = false;
  private xrFrameCount = 0;
  private pureMapView = false;
  private enteringVr = false;
  private exitingVr = false;
  private vrHudFollowYaw = 0;
  private vrHudFollowInitialized = false;
  private readonly _vSpeedDir = new THREE.Vector3();
  private readonly _invRigQuat = new THREE.Quaternion();
  private readonly _zNeg = new THREE.Vector3(0, 0, -1);
  private prevTime = performance.now();
  private hudAccum = 0;
  private liveSunAccum = 0;
  private currentWeather: LiveWeatherState = getPresetWeather('partly_cloudy');
  private currentSolar: SolarState = computeSolarState(-33.8445, 151.2215, 'day', 13);
  private envRequestSeq = 0;
  private lastCourseTel: CourseTelemetry | null = null;
  private lastFireTel: BushfireTelemetry | null = null;
  private lastPathwayTel: PathwayTelemetry | null = null;
  private lastOpsStatus: OpsEventStatus | null = null;
  private vrFireDropHeld = false;
  private lastTrafficSummary: TrafficSummary | null = null;
  private fallbackBannerText = '';
  private fallbackBannerTimer = 0;
  private lastSupermanPose: SupermanPose = 'superman';
  private lastSupermanBoost = false;
  private lastSupermanBoostNorm = 0;
  private lastSupermanSpeedKmh = 0;
  private lastTravelFrame: SuperTravelFrame | null = null;
  private travelSolarAccum = 0;
  private travelSeq = 0;
  private postTravelGroundGuardTimer = 0;
  private postTravelTargetAglM = 280;
  private readonly _travelEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _travelFwd = new THREE.Vector3();

  // DOM Elements
  private canvas = document.getElementById('sim-canvas') as HTMLCanvasElement;
  private menuModal = document.getElementById('menu-modal')!;
  private helpModal = document.getElementById('help-modal')!;
  private apiKeyModal = document.getElementById('api-key-modal')!;
  private hotasModal = document.getElementById('hotas-modal')!;
  private hotasDevicesBox = document.getElementById('hotas-devices-box')!;
  private hotasAxesList = document.getElementById('hotas-axes-list')!;
  private hotasButtonsList = document.getElementById('hotas-buttons-list')!;
  private hotasDeadzoneSlider = document.getElementById('hotas-deadzone-slider') as HTMLInputElement;
  private hotasDeadzoneVal = document.getElementById('hotas-deadzone-val')!;
  private hotasPovHat = document.getElementById('hotas-pov-hat') as HTMLInputElement;
  private hotasFooterStatus = document.getElementById('hotas-footer-status')!;
  private btnHotasMenu = document.getElementById('btn-hotas-menu') as HTMLButtonElement;
  private btnHotasCog = document.getElementById('btn-hotas-cog') as HTMLButtonElement;
  private hudHotasBadge = document.getElementById('hud-hotas-badge')!;
  private inputCustomPaste = document.getElementById('input-custom-paste') as HTMLInputElement;
  private customCoordsStatus = document.getElementById('custom-coords-status')!;
  private customCoordsSeq = 0;
  private hotasUiBuilt = false;
  private hotasUiLastUpdate = 0;
  private hotasPrevConnectedKeys = new Set<string>();
  private hotasAxisEls = new Map<
    HotasAxisRole,
    { row: HTMLElement; fill: HTMLElement; tag: HTMLElement; inv: HTMLInputElement; bindBtn: HTMLButtonElement }
  >();
  private hotasBtnEls = new Map<
    HotasButtonAction,
    { row: HTMLElement; led: HTMLElement; tag: HTMLElement; bindBtn: HTMLButtonElement }
  >();
  private pathwayBuilderModal = document.getElementById('pathway-builder-modal')!;
  private btnOpenPathwayBuilderMenu = document.getElementById('btn-open-pathway-builder-menu') as HTMLButtonElement;
  private btnOpenPathwayBuilderHud = document.getElementById('btn-open-pathway-builder-hud') as HTMLButtonElement;
  private btnPwBuilderCloseTop = document.getElementById('btn-pw-builder-close-top') as HTMLButtonElement;
  private btnPwBuilderClose = document.getElementById('btn-pw-builder-close') as HTMLButtonElement;
  private inputPwName = document.getElementById('input-pw-name') as HTMLInputElement;
  private inputPwSpeed = document.getElementById('input-pw-speed') as HTMLInputElement;
  private inputPwAgl = document.getElementById('input-pw-agl') as HTMLInputElement;
  private inputPwStopQuery = document.getElementById('input-pw-stop-query') as HTMLInputElement;
  private btnPwAddStop = document.getElementById('btn-pw-add-stop') as HTMLButtonElement;
  private btnPwAddHere = document.getElementById('btn-pw-add-here') as HTMLButtonElement;
  private pwStopStatus = document.getElementById('pw-stop-status')!;
  private pwStopsList = document.getElementById('pw-stops-list')!;
  private pwBuilderSummary = document.getElementById('pw-builder-summary')!;
  private pwSavedList = document.getElementById('pw-saved-list')!;
  private btnPwNew = document.getElementById('btn-pw-new') as HTMLButtonElement;
  private btnPwShare = document.getElementById('btn-pw-share') as HTMLButtonElement;
  private btnPwSave = document.getElementById('btn-pw-save') as HTMLButtonElement;
  private btnPwSaveFly = document.getElementById('btn-pw-save-fly') as HTMLButtonElement;
  private pwMapContainer = document.getElementById('pw-map-container')!;
  private btnPwMapStreet = document.getElementById('btn-pw-map-street') as HTMLButtonElement;
  private btnPwMapSat = document.getElementById('btn-pw-map-sat') as HTMLButtonElement;
  private btnPwMapZoomOut = document.getElementById('btn-pw-map-zoom-out') as HTMLButtonElement;
  private btnPwMapZoomIn = document.getElementById('btn-pw-map-zoom-in') as HTMLButtonElement;
  private btnPwMapFit = document.getElementById('btn-pw-map-fit') as HTMLButtonElement;
  private btnPwMapMe = document.getElementById('btn-pw-map-me') as HTMLButtonElement;
  private pathwayMapPicker: PathwayMapPicker;
  private editingPathwayId: string | null = null;
  private draftWaypoints: PathwayWaypoint[] = [];
  private hudOverlay = document.getElementById('hud-overlay')!;
  private btnHudDrawer = document.getElementById('btn-hud-drawer') as HTMLButtonElement;
  private btnHudPin = document.getElementById('btn-hud-pin') as HTMLButtonElement;
  private hudDrawerBody = document.getElementById('hud-drawer-body')!;
  private hudMiniMap = new HudMiniMap(document.getElementById('hud-minimap-card')!);
  private hudDrawerOpen = false;
  private hudDrawerCloseTimer: number | null = null;
  private topbarActions = document.getElementById('topbar-actions')!;
  private cogMenuWrap = document.getElementById('cog-menu-wrap')!;
  private btnCogMenu = document.getElementById('btn-cog-menu') as HTMLButtonElement;
  private cogPopover = document.getElementById('cog-popover')!;
  private chkHide2dHud = document.getElementById('chk-hide-2d-hud') as HTMLInputElement;
  private chkHideAircraft = document.getElementById('chk-hide-aircraft') as HTMLInputElement;
  private returnToSupermanOnHide = false;
  private chkPureMap = document.getElementById('chk-pure-map') as HTMLInputElement;
  private chkCogAtcRadio = document.getElementById('chk-cog-atc-radio') as HTMLInputElement;
  private chkCogGuideVoice = document.getElementById('chk-cog-guide-voice') as HTMLInputElement;
  private chkCogPlaceLabels = document.getElementById('chk-cog-place-labels') as HTMLInputElement;
  private chkCogAnimatedWater = document.getElementById('chk-cog-animated-water') as HTMLInputElement;
  private chkCogPathwayAtmo = document.getElementById('chk-cog-pathway-atmo') as HTMLInputElement;
  private chkPathwayAtmo = document.getElementById('chk-pathway-atmo') as HTMLInputElement;
  private cogPinned = false;
  private cogCloseTimer: number | null = null;
  private skyTooltip = document.getElementById('sky-tooltip')!;
  private tooltipTarget: HTMLElement | null = null;
  private tooltipPinned = false;
  private selectAircraft = document.getElementById('select-aircraft') as HTMLSelectElement;
  private cogSelectAircraft = document.getElementById('cog-select-aircraft') as HTMLSelectElement;
  private selectFlightMode = document.getElementById('select-flight-mode') as HTMLSelectElement;
  private selectScenario = document.getElementById('select-scenario') as HTMLSelectElement;
  private rowAircraft = document.getElementById('row-aircraft')!;
  private rowFlightMode = document.getElementById('row-flight-mode')!;
  private rowScenario = document.getElementById('row-scenario')!;
  private pathwayAtmoTag = document.getElementById('pathway-atmo-tag')!;
  private btnScenicCamFab = document.getElementById('btn-scenic-cam-fab') as HTMLButtonElement;
  private btnApCam = document.getElementById('btn-ap-cam') as HTMLButtonElement;
  private btnApShare = document.getElementById('btn-ap-share') as HTMLButtonElement;
  private armsHudPanel = document.getElementById('arms-hud-panel')!;
  private armsHudTitle = document.getElementById('arms-hud-title')!;
  private micBarFill = document.getElementById('mic-bar-fill')!;
  private btnMicToggle = document.getElementById('btn-mic-toggle') as HTMLButtonElement;
  private btnVoiceNavFab = document.getElementById('btn-voice-nav-fab') as HTMLButtonElement;
  private btnVoiceNavHud = document.getElementById('btn-voice-nav-hud') as HTMLButtonElement;
  private btnVoiceNav = document.getElementById('btn-voice-nav') as HTMLButtonElement;
  private inputGotoPlace = document.getElementById('input-goto-place') as HTMLInputElement;
  private btnGotoGo = document.getElementById('btn-goto-go') as HTMLButtonElement;
  private btnWhereAmI = document.getElementById('btn-where-am-i') as HTMLButtonElement;
  private btnPlaceFacts = document.getElementById('btn-place-facts') as HTMLButtonElement;
  private cogImprobRow = document.getElementById('cog-improb-row');
  private btnDropWhale = document.getElementById('btn-drop-whale') as HTMLButtonElement | null;
  private btnAskMarvin = document.getElementById('btn-ask-marvin') as HTMLButtonElement | null;
  private btnRandomMagrathea = document.getElementById('btn-random-magrathea') as HTMLButtonElement | null;
  private guideCard = document.getElementById('guide-card')!;
  private guideBadge = document.getElementById('guide-badge')!;
  private guideTitle = document.getElementById('guide-title')!;
  private guideMeta = document.getElementById('guide-meta')!;
  private guideText = document.getElementById('guide-text')!;
  private guideThumb = document.getElementById('guide-thumb') as HTMLImageElement;
  private btnGuideClose = document.getElementById('btn-guide-close') as HTMLButtonElement;
  private btnGuideNext = document.getElementById('btn-guide-next') as HTMLButtonElement;
  private btnGuideFly = document.getElementById('btn-guide-fly') as HTMLButtonElement;
  private btnGuideSpeak = document.getElementById('btn-guide-speak') as HTMLButtonElement;
  private linkGuideWiki = document.getElementById('link-guide-wiki') as HTMLAnchorElement;
  private btnGuideClearPins = document.getElementById('btn-guide-clear-pins') as HTMLButtonElement;
  private cockpitTooltip = document.getElementById('cockpit-tooltip')!;
  private gforceOverlay = document.getElementById('gforce-overlay')!;

  private hudAircraftName = document.getElementById('hud-aircraft-name')!;
  private hudModeBadge = document.getElementById('hud-mode-badge')!;
  private hudSceneryBadge = document.getElementById('hud-scenery-badge')!;
  private hudEnvBadge = document.getElementById('hud-env-badge')!;
  private hudTrafficBadge = document.getElementById('hud-traffic-badge')!;
  private missionHudCard = document.getElementById('mission-hud-card')!;
  private hudRaceGate = document.getElementById('hud-race-gate')!;
  private hudRaceTimer = document.getElementById('hud-race-timer')!;
  private hudRaceNext = document.getElementById('hud-race-next')!;
  private hudOpsStatus = document.getElementById('hud-ops-status')!;
  private eventBanner = document.getElementById('event-banner')!;
  private btnCatapult = document.getElementById('btn-catapult') as HTMLButtonElement;
  private btnFireDrop = document.getElementById('btn-fire-drop') as HTMLButtonElement;
  private btnFirePayload = document.getElementById('btn-fire-payload') as HTMLButtonElement;
  private btnFireNextWave = document.getElementById('btn-fire-next-wave') as HTMLButtonElement;
  private pathwayPickerWrap = document.getElementById('pathway-picker-wrap')!;
  private selectPathway = document.getElementById('select-pathway') as HTMLSelectElement;
  private pathwayDesc = document.getElementById('pathway-desc')!;
  private pathwayHudCard = document.getElementById('pathway-hud-card')!;
  private pathwayHudTitle = document.getElementById('pathway-hud-title')!;
  private pathwayStatusPill = document.getElementById('pathway-status-pill')!;
  private pathwayProgressFill = document.getElementById('pathway-progress-fill')!;
  private pathwayHudMeta = document.getElementById('pathway-hud-meta')!;
  private btnApSpeedDown = document.getElementById('btn-ap-speed-down') as HTMLButtonElement;
  private valApSpeed = document.getElementById('val-ap-speed')!;
  private btnApSpeedUp = document.getElementById('btn-ap-speed-up') as HTMLButtonElement;
  private btnApAltDown = document.getElementById('btn-ap-alt-down') as HTMLButtonElement;
  private valApAlt = document.getElementById('val-ap-alt')!;
  private btnApAltUp = document.getElementById('btn-ap-alt-up') as HTMLButtonElement;
  private btnApPause = document.getElementById('btn-ap-pause') as HTMLButtonElement;
  private btnApReverse = document.getElementById('btn-ap-reverse') as HTMLButtonElement;
  private hudSelectPathway = document.getElementById('hud-select-pathway') as HTMLSelectElement;
  private hudSeatVal = document.getElementById('hud-seat-val')!;
  private hudEngVol = document.getElementById('hud-eng-vol') as HTMLInputElement;
  private hudEngVolVal = document.getElementById('hud-eng-vol-val')!;
  private btnEngMute = document.getElementById('btn-eng-mute') as HTMLButtonElement;
  private labelEngineVol = document.getElementById('label-engine-vol')!;
  private btnEngMuteMenu = document.getElementById('btn-engine-mute-menu') as HTMLButtonElement;
  private lastNonZeroEngVol = 0.45;
  private labelEnvSummary = document.getElementById('label-env-summary')!;
  private hudIas = document.getElementById('hud-ias')!;
  private hudAlt = document.getElementById('hud-alt')!;
  private hudHdg = document.getElementById('hud-hdg')!;
  private hudVsi = document.getElementById('hud-vsi')!;
  private hudThr = document.getElementById('hud-thr')!;
  private hudG = document.getElementById('hud-g')!;
  private hudWarnings = document.getElementById('hud-warnings')!;
  private menuStatus = document.getElementById('menu-status')!;

  constructor() {
    this.settings = this.loadSettings();
    this.controls = this.createDefaultControls();

    // Renderer configured for Quest 2 WebXR stability & performance
    const isQuestUa = /OculusBrowser|Quest|Mobile VR/i.test(navigator.userAgent);
    // Disable MSAA on Quest/Mobile VR to avoid Adreno WebXR framebuffer conflicts
    const useAntialias = !isQuestUa;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: useAntialias,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local');
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    sendVrLog('app_init', {
      ua: navigator.userAgent,
      isQuestUa,
      forcedLegacyXrLayer,
      useAntialias
    });

    document.title = `Fszoom v${APP_VERSION} — Flight Simulator Zoom`;
    const verEl = document.getElementById('app-version-label');
    if (verEl) verEl.textContent = `v${APP_VERSION}`;
    const hudVer = document.getElementById('hud-version-badge');
    if (hudVer) hudVer.textContent = `v${APP_VERSION}`;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x6fb7e8);
    this.camera = new THREE.PerspectiveCamera(
      72,
      window.innerWidth / window.innerHeight,
      0.12,
      180000
    );

    this.audio = new FlightAudio();
    this.audio.setAtcEnabled(this.settings.enableAtcRadio);
    this.audio.setGuideVoiceEnabled(this.settings.enableGuideVoice);
    this.audio.setEngineVolume(this.settings.engineVolume);
    this.audio.setLocationContext(
      this.settings.locationId,
      Boolean(LOCATION_PRESETS[this.settings.locationId]?.isAustralia),
      Boolean(LOCATION_PRESETS[this.settings.locationId]?.isUk)
    );
    this.voiceMic = new VoiceEngineMic();
    this.superTravel = new SuperTravelController();
    this.voiceNav = new VoiceNavCommand({
      onGoTo: (place) => {
        void this.startSuperTravelTo(place);
      },
      onWhereAmI: () => {
        void this.handleWhereAmI();
      },
      onFacts: () => {
        void this.handleInterestingFacts();
      },
      onNextFact: () => {
        this.advanceFactOrFetch();
      },
      onClearPins: () => {
        this.clearGuideAndPins();
      },
      onStopSpeaking: () => {
        this.audio.stopTourGuide();
        this.guideSpeaking = false;
        this.btnGuideSpeak.textContent = '🔊 Read';
        this.voiceNav.setSuppressed(false);
      },
      onFireDrop: (payload) => {
        if (this.settings.launchScenario !== 'bushfire') return;
        if (payload) {
          this.bushfire.setPayloadType(payload);
          this.syncFirePayloadBtn();
        }
        this.bushfire.triggerSalvo(1.4);
      },
      onFirePayload: (payload) => {
        if (this.settings.launchScenario !== 'bushfire') return;
        this.bushfire.setPayloadType(payload);
        this.syncFirePayloadBtn();
      },
      onFlyPathway: (query) => {
        const matched = matchPathwayByQuery(query);
        if (matched) {
          this.launchPathwayById(matched.id);
        } else {
          void this.startSuperTravelTo(query);
        }
      },
      onPathwayControl: (action) => {
        if (this.settings.launchScenario !== 'pathway') return;
        if (action === 'faster') this.pathwayAutopilot.adjustSpeedKmh(30);
        else if (action === 'slower') this.pathwayAutopilot.adjustSpeedKmh(-30);
        else if (action === 'higher') this.pathwayAutopilot.adjustAglM(40);
        else if (action === 'lower') this.pathwayAutopilot.adjustAglM(-40);
        else if (action === 'pause') this.pathwayAutopilot.setPaused(true);
        else if (action === 'resume') this.pathwayAutopilot.setPaused(false);
        else if (action === 'reverse') this.pathwayAutopilot.toggleReversed();
      },
      onCancel: () => {
        this.abortSuperTravel();
      },
      onStatusChange: (enabled, statusText) => {
        this.syncVoiceNavUi(enabled, statusText);
      },
      onDebugLog: (ev, data) => sendVrLog(ev, data)
    });
    this.syncVoiceNavUi(false, this.voiceNav.statusText);
    this.world = new WorldManager(this.scene, this.camera, this.renderer);
    this.world.setEnvMapListener((envMap) => {
      this.aircraftRig?.setEnvironmentMap(envMap);
    });
    this.scene.add(this.landmarkPins.root);
    this.scene.add(this.placeLabels.root);
    this.placeLabels.setEnabled(this.settings.enablePlaceLabels);
    this.world.setAnimatedWaterEnabled(this.settings.enableAnimatedWater);
    this.pathwayMapPicker = new PathwayMapPicker(this.pwMapContainer, {
      onAddPoint: (lat, lon) => {
        void this.addStopFromMap(lat, lon);
      },
      onMovePoint: (index, lat, lon) => {
        void this.moveStopFromMap(index, lat, lon);
      }
    });
    this.world.setOnLightning(() => this.audio.playThunder());
    this.skyCourse = new SkyCourseManager(this.scene, (gateIdx, _total, finished) => {
      this.audio.playGateChime(gateIdx, finished);
      if (finished) {
        this.audio.speakAtc('Zoom One, fantastic run, course complete!');
      }
    });
    this.pathwayAutopilot = new PathwayAutopilot(this.scene);
    this.planetaryOps = new PlanetaryOpsManager(this.scene);
    this.placeLabels.setCelestialBody(this.settings.celestialBody);
    this.pathwayAutopilot.setCelestialBody(this.settings.celestialBody);
    this.bushfire = new BushfireManager(this.scene, {
      onDropStart: (payload) => {
        this.audio.playWaterDrop(payload === 'retardant');
        this.audio.speakAtc(
          payload === 'retardant'
            ? 'Zoom One, retardant away! Good line.'
            : 'Zoom One, water drop away!',
          'tower'
        );
      },
      onFireHit: (fireName, _pct, containedNow, remainingActive, allContained) => {
        this.audio.playFireHitSizzle(containedNow || allContained);
        if (allContained) {
          this.audio.speakAtc(
            'Fire Control: All firelines contained! Outstanding work, Zoom One.',
            'tower'
          );
        } else if (containedNow) {
          this.audio.speakAtc(
            `Fire Control: ${fireName} contained! ${remainingActive} active remaining.`,
            'tower'
          );
        }
      },
      onTankEmpty: () => {
        this.audio.speakAtc(
          'Fire Control: Tank empty. Skim low over water or route to the RFS refill zone.',
          'tower'
        );
      },
      onTankRefilled: (capacityL) => {
        this.audio.playWaterRefill();
        this.audio.speakAtc(
          `Tank full, ${Math.round(capacityL).toLocaleString()} litres onboard.`,
          'tower'
        );
      }
    });
    this.specialOps = new SpecialOpsManager(this.scene, {
      onCatapultFire: () => {
        this.audio.playCatapultLaunch();
        this.audio.speakAtc('Catapult one away! Good launch, Hornet One!', 'carrier');
      },
      onWireArrest: (wire) => {
        this.audio.playWireArrest();
        this.audio.speakAtc(
          wire === 3
            ? 'Paddles: Okay three wire! Welcome aboard USS Zoom.'
            : `Paddles: Wire number ${wire} caught, welcome aboard.`,
          'carrier'
        );
      },
      onStolScore: (ft) => {
        this.audio.playGateChime(4, true);
        this.audio.speakAtc(`Bush strip spot landing, ${ft} feet rollout!`, 'tower');
      }
    });
    this.airTraffic = new AirTrafficManager(this.scene);
    this.airTraffic.setEnabled(this.settings.enableAirTraffic);
    this.physics = new FlightDynamics(
      AIRCRAFT_CONFIGS[this.settings.aircraftId],
      this.settings.flightMode
    );
    this.physics.setCelestialBody(this.settings.celestialBody);
    this.interactor = new CockpitInteractor(
      this.renderer,
      this.camera,
      this.canvas,
      (kind) => this.audio.playClick(kind)
    );
    // In-VR physiological G-force blackout/redout vignette (only visible during extreme G-loads!)
    this.vrVignetteMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      side: THREE.BackSide
    });
    this.vrVignetteMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), this.vrVignetteMat);
    this.vrVignetteMesh.renderOrder = 999;
    this.vrVignetteMesh.visible = false;
    this.camera.add(this.vrVignetteMesh);

    this.vrPlaque = new VrStatusPlaque();
    this.vrGuideCard = new VrGuideCard();
    this.vrQuickPalette = new VrQuickPalette({
      tab: 'quick',
      celestialBody: this.settings.celestialBody,
      aircraftShortName: AIRCRAFT_CONFIGS[this.settings.aircraftId].shortName,
      locationName: LOCATION_PRESETS[this.settings.locationId]?.name || 'Custom',
      hideAircraft: this.settings.hideAircraft,
      pureMapView: false,
      enablePlaceLabels: this.settings.enablePlaceLabels,
      enableAnimatedWater: this.settings.enableAnimatedWater,
      enableAtcRadio: this.settings.enableAtcRadio,
      enableGuideVoice: this.settings.enableGuideVoice,
      pathwayScenarioActive: this.settings.launchScenario === 'pathway',
      pathwayId: this.settings.pathwayId,
      pathwayName: getPathwayById(this.settings.pathwayId).name,
      pathwayPaused: false,
      pathwayReversed: false,
      pathwayAutoAtmosphere: this.settings.pathwayAutoAtmosphere,
      targetSpeedKmh: getPathwayById(this.settings.pathwayId).defaultSpeedKmh,
      targetAglM: getPathwayById(this.settings.pathwayId).defaultAglM,
      pathways: [],
      routePage: 0,
      weatherMode: this.settings.weatherMode,
      lightingMode: this.settings.lightingMode,
      unitSystem: this.settings.unitSystem,
      bushfireActive: false,
      bushfireRetardant: false,
      pinPlantMode: false,
      plantedPinCount: 0
    });
    this.vrPinGroup.name = 'vr_planted_waypoints';
    this.scene.add(this.vrPinGroup);
    this.vrPinHoverMarker = new THREE.Mesh(
      new THREE.RingGeometry(18, 34, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9
      })
    );
    this.vrPinHoverMarker.rotation.x = -Math.PI / 2;
    this.vrPinHoverMarker.visible = false;
    this.vrPinGroup.add(this.vrPinHoverMarker);
    this.vrPinPreviewLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85 })
    );
    this.vrPinPreviewLine.visible = false;
    this.vrPinGroup.add(this.vrPinPreviewLine);

    this.speedLines = new SpeedLinesEffect();
    this.interactor.xrRig.add(this.speedLines.root);
    this.warpCutscene = new WarpCutsceneEffect();
    this.interactor.xrRig.add(this.warpCutscene.root);
    this.improbabilityEvents = new ImprobabilityEventManager();
    this.scene.add(this.improbabilityEvents.root);
    this.interactor.onImprobabilityTrigger = () => this.triggerImprobabilityWhaleDrop(true);
    this.interactor.onMarvinInteract = () => this.triggerMarvinChat('poke');
    this.interactor.onHotasAction = (action) => {
      if (action === 'autopilot') {
        if (this.settings.launchScenario === 'pathway') {
          const paused = this.pathwayAutopilot.togglePaused();
          this.fallbackBannerText = paused ? '⏸ Autopilot Paused (HOTAS)' : '▶ Autopilot Resumed (HOTAS)';
          this.fallbackBannerTimer = 2.0;
        }
      } else if (action === 'whale') {
        this.triggerImprobabilityWhaleDrop(true);
      } else if (action === 'marvin') {
        this.triggerMarvinChat('poke');
      }
    };
    this.interactor.hotas.onConnectionChange = (devices, added) => {
      this.syncHotasBadges(devices);
      if (added && !this.hotasPrevConnectedKeys.has(added.deviceKey)) {
        this.hotasPrevConnectedKeys.add(added.deviceKey);
        const short = added.id.replace(/\s*\([^)]*(?:vendor|product)[^)]*\)/gi, '').trim() || added.id;
        this.fallbackBannerText = `🎮 HOTAS Connected: ${short}`;
        this.fallbackBannerTimer = 4.0;
      }
      if (!this.hotasModal.classList.contains('hidden')) {
        this.updateHotasModalUi(true);
      }
    };
    this.interactor.hotas.onConfigChange = () => {
      if (!this.hotasModal.classList.contains('hidden')) {
        this.updateHotasModalUi(true);
      }
    };
    this.interactor.setVrActionHooks({
      onToggleHideAircraft: () => this.setHideAircraft(!this.settings.hideAircraft),
      onTogglePureMapView: () => this.setPureMapView(!this.pureMapView),
      onExitVrSession: () => {
        void this.exitVrToScreen();
      },
      onVrGuideNext: () => this.advanceFactOrFetch(),
      onVrGuideClose: () => this.clearGuideAndPins(),
      onVrVoicePttStart: () => {
        this.audio.stopTourGuide();
        this.guideSpeaking = false;
        this.btnGuideSpeak.textContent = '🔊 Read';
        this.voiceNav.setSuppressed(false);
        if (this.voiceMic.enabled) {
          this.voiceMic.disable();
          this.btnMicToggle.textContent = 'Enable Mic';
        }
        this.voiceNav.startSingleShot();
      },
      onVrVoicePttEnd: () => {
        this.voiceNav.stopSingleShot();
      },
      onTogglePlaceLabels: () => {
        this.setPlaceLabelsEnabled(!this.settings.enablePlaceLabels);
        this.fallbackBannerText = this.settings.enablePlaceLabels
          ? '🗺️ Place Names: ON'
          : '🗺️ Place Names: OFF';
        this.fallbackBannerTimer = 2.0;
      },
      onVrFireDropStart: () => {
        this.vrFireDropHeld = true;
      },
      onVrFireDropEnd: () => {
        this.vrFireDropHeld = false;
      },
      onVrPathwaySpeedDelta: (deltaKmh) => {
        if (this.settings.launchScenario === 'pathway') {
          this.pathwayAutopilot.adjustSpeedKmh(deltaKmh);
        }
      },
      onVrPathwayAglDelta: (deltaM) => {
        if (this.settings.launchScenario === 'pathway') {
          this.pathwayAutopilot.adjustAglM(deltaM);
        }
      },
      onToggleVrPalette: () => {
        this.toggleVrQuickPalette();
      },
      onVrPaletteRaycast: (raycaster, _handIdx, triggerDown, triggerJustPressed) => {
        const res = this.vrQuickPalette.raycastAndHover(raycaster, triggerDown, triggerJustPressed);
        if (res.action) {
          this.handleVrPaletteAction(res.action);
        }
        return res.hit;
      },
      onVrWristBadgeRaycast: (raycaster) => {
        if (!this.vrQuickPalette.wristBadgeMesh.visible) return false;
        raycaster.far = 1.4;
        return raycaster.intersectObject(this.vrQuickPalette.wristBadgeMesh, false).length > 0;
      },
      onVrTerrainPinHover: (raycaster) => {
        if (!raycaster || !this.vrPinPlantMode) {
          this.vrPinHoverMarker.visible = false;
          return;
        }
        const hit = this.world.raycastTerrain(raycaster, 24000);
        if (hit) {
          this.vrPinHoverMarker.position.set(hit.x, hit.y + 8, hit.z);
          this.vrPinHoverMarker.visible = true;
        } else {
          this.vrPinHoverMarker.visible = false;
        }
      },
      onVrTerrainPinTrigger: (raycaster) => {
        const hit = this.world.raycastTerrain(raycaster, 24000);
        if (!hit) return false;
        this.addVrPlantedWaypoint(hit);
        return true;
      }
    });
    this.interactor.setLandmarkPinHooks(
      (raycaster) => this.landmarkPins.raycast(raycaster),
      (index) => {
        void this.handleLandmarkPinClicked(index);
      },
      (index) => this.landmarkPins.setHoveredIndex(index)
    );
    this.interactor.setSeatHeightOffset(this.settings.seatHeightOffsetM);
    this.interactor.setVrPanelHooks(
      this.vrPlaque.root,
      () => {},
      (preset) => {
        this.aircraftRig?.setExternalCameraView(false);
        document.querySelectorAll('.cam-btn').forEach((btn) => {
          btn.classList.toggle('active', (btn as HTMLElement).dataset.cam === preset);
        });
      },
      (deltaM) => this.adjustSeatHeight(deltaM)
    );

    this.bindUiEvents();
    this.initTooltips();
    this.initHudDrawer();
    this.initCogMenu();
    this.loadSharedRouteFromHashIfPresent();
    this.loadCoordsFromSearchIfPresent();
    this.syncUiFromSettings();
    this.detectWebXr();

    // Pre-build initial aircraft & scenic procedural backdrop behind Hangar WITHOUT burning a Google Maps API quota request until Launch!
    this.rebuildAircraft();
    this.loadSelectedWorld(true);
    this.refreshEnvironment(true);
    this.resetFlight();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.renderer.setAnimationLoop((time, frame) => this.tick(time, frame));
  }

  private createDefaultControls(): ControlInputs {
    return {
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttle: 0.65,
      mixture: 1.0,
      flaps: 0,
      gearDown: false,
      trim: 0,
      brakes: 0,
      parkingBrake: false,
      masterSwitch: true,
      avionicsSwitch: true,
      starterHeld: false,
      airbrake: false
    };
  }

  private loadSettings(): SimSettings {
    const defaults: SimSettings = {
      aircraftId: 'cessna172',
      aircraftModelStyle: 'glb',
      flightMode: 'cockpit_forgiving',
      launchScenario: 'free_flight',
      coldAndDark: false,
      armsMicAutoEnable: false,
      enableSkyRings: true,
      enableAirTraffic: true,
      enableAtcRadio: true,
      enableGuideVoice: true,
      enablePlaceLabels: false,
      enableAnimatedWater: true,
      hudDrawerPinned: false,
      hide2dHud: false,
      hideAircraft: false,
      engineVolume: 0.45,
      seatHeightOffsetM: 0.06,
      unitSystem: 'metric',
      weatherMode: 'live',
      lightingMode: 'live',
      customTimeHour: 13.0,
      googleMapsApiKey: '',
      celestialBody: 'earth',
      cesiumIonToken: '',
      useProceduralBay: false,
      tilesQuality: 'ultra',
      locationId: 'sydney',
      pathwayId: 'great_wall',
      pathwayAutoAtmosphere: true,
      customLat: -33.8568,
      customLon: 151.2153,
      customAltM: 280
    };
    const auDefaultFlagKey = 'fszoom_au_default_v1';
    const freeFlightDefaultFlagKey = 'fszoom_free_flight_default_v1';
    const micDefaultOffFlagKey = 'fszoom_mic_default_off_v1';
    const ultraDefaultFlagKey = 'fszoom_ultra_default_v1';
    try {
      const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        // Never display or retain the bundled default key inside the user-editable input box!
        const savedUserKey =
          typeof parsed.googleMapsApiKey === 'string' &&
          parsed.googleMapsApiKey.trim() !== this.bundledApiKey
            ? parsed.googleMapsApiKey.trim()
            : '';
        let loadedLocationId: string =
          typeof parsed.locationId === 'string' ? parsed.locationId : defaults.locationId;
        if (!localStorage.getItem(auDefaultFlagKey) && !localStorage.getItem('skyquest_au_default_v1')) {
          localStorage.setItem(auDefaultFlagKey, '1');
          if (loadedLocationId === 'sfo' || !loadedLocationId) {
            loadedLocationId = 'sydney';
          }
        } else {
          localStorage.setItem(auDefaultFlagKey, '1');
        }
        if (loadedLocationId !== 'custom' && !LOCATION_PRESETS[loadedLocationId]) {
          loadedLocationId = 'sydney';
        }
        let loadedScenario: LaunchScenario =
          typeof parsed.launchScenario === 'string'
            ? (parsed.launchScenario as LaunchScenario)
            : defaults.launchScenario;
        if (
          !localStorage.getItem(freeFlightDefaultFlagKey) &&
          !localStorage.getItem('skyquest_free_flight_default_v1')
        ) {
          localStorage.setItem(freeFlightDefaultFlagKey, '1');
          if (loadedScenario === 'airborne') {
            loadedScenario = 'free_flight';
          }
        } else {
          localStorage.setItem(freeFlightDefaultFlagKey, '1');
        }
        let loadedArmsMic =
          typeof parsed.armsMicAutoEnable === 'boolean'
            ? parsed.armsMicAutoEnable
            : defaults.armsMicAutoEnable;
        if (!localStorage.getItem(micDefaultOffFlagKey)) {
          localStorage.setItem(micDefaultOffFlagKey, '1');
          loadedArmsMic = false;
        }
        const loadedUnits: UnitSystem =
          parsed.unitSystem === 'aviation' ||
          parsed.unitSystem === 'imperial' ||
          parsed.unitSystem === 'metric'
            ? parsed.unitSystem
            : 'metric';
        let loadedTilesQuality: TilesQuality =
          parsed.tilesQuality === 'ultra' ||
          parsed.tilesQuality === 'high' ||
          parsed.tilesQuality === 'balanced'
            ? parsed.tilesQuality
            : 'ultra';
        if (!localStorage.getItem(ultraDefaultFlagKey)) {
          localStorage.setItem(ultraDefaultFlagKey, '1');
          loadedTilesQuality = 'ultra';
        }
        return {
          ...defaults,
          ...parsed,
          tilesQuality: loadedTilesQuality,
          celestialBody:
            parsed.celestialBody === 'moon' ||
            parsed.celestialBody === 'mars' ||
            parsed.celestialBody === 'titan' ||
            parsed.celestialBody === 'enceladus' ||
            parsed.celestialBody === 'europa'
              ? parsed.celestialBody
              : 'earth',
          cesiumIonToken: typeof parsed.cesiumIonToken === 'string' ? parsed.cesiumIonToken.trim() : '',
          unitSystem: loadedUnits,
          armsMicAutoEnable: loadedArmsMic,
          launchScenario: loadedScenario,
          locationId: loadedLocationId,
          googleMapsApiKey: savedUserKey
        };
      }
      localStorage.setItem(auDefaultFlagKey, '1');
      localStorage.setItem(freeFlightDefaultFlagKey, '1');
      localStorage.setItem(micDefaultOffFlagKey, '1');
      localStorage.setItem(ultraDefaultFlagKey, '1');
    } catch {
      // ignore storage errors
    }
    return defaults;
  }

  private getEffectiveGoogleApiKey(): string {
    if (this.settings.useProceduralBay) return '';
    return this.settings.googleMapsApiKey.trim() || this.bundledApiKey;
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
  }

  private async detectWebXr(): Promise<void> {
    if ('xr' in navigator && navigator.xr) {
      try {
        this.xrSupported = await navigator.xr.isSessionSupported('immersive-vr');
      } catch {
        this.xrSupported = false;
      }
    }
  }

  private bindUiEvents(): void {
    // Shared Aircraft selection handler for Hangar + in-flight Cog dropdown
    const selectAircraftFromUi = (val: string, fromCog = false) => {
      if (val === 'none') {
        this.returnToSupermanOnHide = false;
        this.settings.flightMode = 'arms_out';
        this.settings.hideAircraft = true;
        this.chkHideAircraft.checked = true;
        this.aircraftRig?.setAircraftVisible(false);
        this.interactor.setHideAircraft(true);
        if (this.simRunning) {
          this.physics.setAircraftAndMode(AIRCRAFT_CONFIGS[this.settings.aircraftId], 'arms_out');
          this.updateModeHudLabels();
        }
        this.syncScenarioWorldObjects();
        this.syncUiFromSettings();
        this.saveSettings();
        if (fromCog) {
          this.closeCogMenu();
          this.fallbackBannerText = '🦸 Superman Mode (No Plane)';
          this.fallbackBannerTimer = 2.2;
        }
        return;
      }
      this.settings.aircraftId = val as AircraftId;
      // Switching into an aircraft cleanly exits no-plane Superman mode into clickable cockpit mode!
      if (this.settings.flightMode === 'arms_out') {
        this.returnToSupermanOnHide = false;
        this.settings.flightMode = 'cockpit_forgiving';
        this.settings.hideAircraft = false;
        this.chkHideAircraft.checked = false;
        this.aircraftRig?.setAircraftVisible(true);
        this.interactor.setHideAircraft(false);
        this.syncScenarioWorldObjects();
      }
      if (this.simRunning) {
        this.physics.setAircraftAndMode(AIRCRAFT_CONFIGS[this.settings.aircraftId], this.settings.flightMode);
        this.updateModeHudLabels();
      }
      this.syncUiFromSettings();
      this.saveSettings();
      if (this.simRunning) {
        this.rebuildAircraft();
      }
      if (fromCog) {
        this.closeCogMenu();
        this.fallbackBannerText = `✈️ Switched to ${AIRCRAFT_CONFIGS[this.settings.aircraftId].name}`;
        this.fallbackBannerTimer = 2.6;
      }
    };

    // Aircraft dropdown (Hangar + in-flight Cog menu)
    this.selectAircraft.addEventListener('change', () => {
      selectAircraftFromUi(this.selectAircraft.value, false);
    });
    this.cogSelectAircraft.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      selectAircraftFromUi(this.cogSelectAircraft.value, true);
    });

    // Optional custom .glb / .gltf exterior airframe loader (pick or drag-and-drop onto Hangar!)
    const handleGlbFile = async (file: File) => {
      const targetSpan =
        this.settings.aircraftId === 'fighter'
          ? 11.4
          : this.settings.aircraftId === 'spitfire'
          ? 11.2
          : this.settings.aircraftId === 'bushplane'
          ? 10.4
          : this.settings.aircraftId === 'heart_of_gold'
          ? 14.0
          : 10.8;
      this.btnLoadGlb.disabled = true;
      this.btnLoadGlb.textContent = 'Loading…';
      try {
        const loaded = await loadCustomAircraftGlb(file, targetSpan);
        this.disposeCustomGlb();
        this.customGlbModel = loaded;
        this.customGlbName = file.name;
        this.aircraftRig?.setCustomExteriorModel(loaded, 'custom_upload');
        this.aircraftRig?.setEnvironmentMap(this.world.getSkyEnvMap());
        this.glbStatusPill.textContent = file.name;
        this.glbStatusPill.classList.remove('hidden');
        this.btnClearGlb.classList.remove('hidden');
        this.fallbackBannerText = `📦 Loaded custom exterior: ${file.name}`;
        this.fallbackBannerTimer = 3.0;
      } catch (err) {
        this.fallbackBannerText = `Could not load .glb: ${err instanceof Error ? err.message : String(err)}`;
        this.fallbackBannerTimer = 4.0;
      } finally {
        this.btnLoadGlb.disabled = false;
        this.btnLoadGlb.textContent = '📦 Custom .GLB';
      }
    };
    document.querySelectorAll('#model-style-switcher .model-style-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const style = (btn as HTMLElement).dataset.modelStyle as AircraftModelStyle;
        if (style !== 'pbr' && style !== 'glb') return;
        this.settings.aircraftModelStyle = style;
        this.saveSettings();
        this.syncUiFromSettings();
        if (this.simRunning) {
          this.rebuildAircraft();
        }
      });
    });
    this.btnLoadGlb.addEventListener('click', () => this.inputCustomGlb.click());
    this.inputCustomGlb.addEventListener('change', () => {
      const file = this.inputCustomGlb.files?.[0];
      if (file) void handleGlbFile(file);
      this.inputCustomGlb.value = '';
    });
    this.btnClearGlb.addEventListener('click', () => {
      this.disposeCustomGlb();
      this.glbStatusPill.classList.add('hidden');
      this.btnClearGlb.classList.add('hidden');
      this.rebuildAircraft();
    });
    this.menuModal.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    this.menuModal.addEventListener('drop', (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.(glb|gltf)$/i.test(file.name)) {
        void handleGlbFile(file);
      }
    });

    // Flight mode dropdown (Superman = Arms-Out + Hide Aircraft)
    this.selectFlightMode.addEventListener('change', () => {
      const mode = this.selectFlightMode.value as FlightMode;
      this.returnToSupermanOnHide = false;
      this.settings.flightMode = mode;
      this.settings.hideAircraft = mode === 'arms_out';
      this.chkHideAircraft.checked = this.settings.hideAircraft;
      this.aircraftRig?.setAircraftVisible(!this.settings.hideAircraft);
      this.interactor.setHideAircraft(this.settings.hideAircraft);
      if (this.simRunning) {
        this.physics.setAircraftAndMode(AIRCRAFT_CONFIGS[this.settings.aircraftId], mode);
        this.updateModeHudLabels();
      }
      this.syncScenarioWorldObjects();
      this.syncUiFromSettings();
      this.saveSettings();
    });

    // Launch Scenario dropdown
    this.selectScenario.addEventListener('change', () => {
      const val = this.selectScenario.value as LaunchScenario;
      this.settings.launchScenario = val;
      if (val === 'pathway') {
        const pw = this.pathwayAutopilot.loadPathway(this.settings.pathwayId);
        if ((pw.body ?? 'earth') !== this.settings.celestialBody) {
          this.setCelestialBody(pw.body ?? 'earth', true);
        }
        this.applyPathwayAtmosphereIfEnabled(pw);
      } else if (val === 'lunar_lander' && this.settings.celestialBody === 'earth') {
        this.setCelestialBody('moon', false);
        this.settings.locationId = 'apollo_11';
        this.syncUiFromSettings();
      }
      this.syncScenarioUi();
      this.syncScenarioWorldObjects();
      this.saveSettings();
    });

    this.populatePathwaySelects();
    this.selectPathway.addEventListener('change', () => {
      this.settings.pathwayId = this.selectPathway.value;
      const pw = this.pathwayAutopilot.loadPathway(this.settings.pathwayId);
      if ((pw.body ?? 'earth') !== this.settings.celestialBody) {
        this.setCelestialBody(pw.body ?? 'earth', true);
      }
      this.applyPathwayAtmosphereIfEnabled(pw);
      this.syncScenarioUi();
      this.saveSettings();
    });
    this.hudSelectPathway.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.launchPathwayById(this.hudSelectPathway.value);
    });
    this.btnApSpeedDown.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.pathwayAutopilot.adjustSpeedKmh(-25);
    });
    this.btnApSpeedUp.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.pathwayAutopilot.adjustSpeedKmh(25);
    });
    this.btnApAltDown.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.pathwayAutopilot.adjustAglM(-30);
    });
    this.btnApAltUp.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.pathwayAutopilot.adjustAglM(30);
    });
    this.btnApPause.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.pathwayAutopilot.togglePaused();
    });
    this.btnApReverse.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.pathwayAutopilot.toggleReversed();
    });
    this.btnApCam.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.cycleScenicCam();
    });
    this.btnScenicCamFab.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.cycleScenicCam();
    });
    this.btnApShare.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      void this.copyShareUrlForPathway(getPathwayById(this.settings.pathwayId));
    });
    this.btnPwShare.addEventListener('click', () => {
      if (this.draftWaypoints.length < 2) {
        this.setPwStopStatus('Add at least 2 stops before sharing.', true);
        return;
      }
      void this.copyShareUrlForPathway({
        name: this.inputPwName.value.trim() || 'Shared Route',
        defaultSpeedKmh: Number(this.inputPwSpeed.value) || 180,
        defaultAglM: Number(this.inputPwAgl.value) || 180,
        waypoints: this.draftWaypoints
      });
    });

    // Visual SVG Help Tabs
    document.querySelectorAll('.help-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = (btn as HTMLElement).dataset.helpTab;
        document.querySelectorAll('.help-tab-btn').forEach((b) => {
          const active = (b as HTMLElement).dataset.helpTab === tab;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.help-tab-panel').forEach((p) => {
          p.classList.toggle('hidden', (p as HTMLElement).dataset.helpPanel !== tab);
        });
      });
    });

    const syncPathwayAtmoToggle = (enabled: boolean) => {
      this.settings.pathwayAutoAtmosphere = enabled;
      this.chkPathwayAtmo.checked = enabled;
      this.chkCogPathwayAtmo.checked = enabled;
      if (enabled && this.settings.launchScenario === 'pathway') {
        this.applyPathwayAtmosphereIfEnabled(getPathwayById(this.settings.pathwayId));
      }
      this.syncScenarioUi();
      this.saveSettings();
    };
    this.chkPathwayAtmo.addEventListener('change', () => syncPathwayAtmoToggle(this.chkPathwayAtmo.checked));
    this.chkCogPathwayAtmo.addEventListener('change', () => syncPathwayAtmoToggle(this.chkCogPathwayAtmo.checked));

    const chkCold = document.getElementById('chk-cold-dark') as HTMLInputElement;
    chkCold.addEventListener('change', () => {
      this.settings.coldAndDark = chkCold.checked;
      this.syncScenarioWorldObjects();
      this.saveSettings();
    });

    const chkArmsMic = document.getElementById('chk-arms-mic') as HTMLInputElement;
    chkArmsMic.addEventListener('change', () => {
      this.settings.armsMicAutoEnable = chkArmsMic.checked;
      this.saveSettings();
    });

    const chkAirTraffic = document.getElementById('chk-air-traffic') as HTMLInputElement;
    chkAirTraffic.addEventListener('change', () => {
      this.settings.enableAirTraffic = chkAirTraffic.checked;
      this.airTraffic.setEnabled(!this.pureMapView && this.settings.enableAirTraffic);
      this.saveSettings();
    });

    const chkAtcRadio = document.getElementById('chk-atc-radio') as HTMLInputElement;
    chkAtcRadio.addEventListener('change', () => {
      this.setAtcRadioEnabled(chkAtcRadio.checked);
    });
    this.chkCogAtcRadio.addEventListener('change', () => {
      this.setAtcRadioEnabled(this.chkCogAtcRadio.checked);
    });

    const chkGuideVoice = document.getElementById('chk-guide-voice') as HTMLInputElement;
    chkGuideVoice.addEventListener('change', () => {
      this.setGuideVoiceEnabled(chkGuideVoice.checked);
    });
    this.chkCogGuideVoice.addEventListener('change', () => {
      this.setGuideVoiceEnabled(this.chkCogGuideVoice.checked);
    });
    this.chkCogPlaceLabels.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.setPlaceLabelsEnabled(this.chkCogPlaceLabels.checked);
    });
    this.chkCogAnimatedWater.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.setAnimatedWaterEnabled(this.chkCogAnimatedWater.checked);
    });

    this.btnCatapult.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.fireCarrierCatapult();
    });
    this.btnFireDrop.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.bushfire.triggerSalvo(1.4);
    });
    this.btnFirePayload.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.bushfire.togglePayload();
      this.syncFirePayloadBtn();
    });
    this.btnFireNextWave.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.bushfire.startNextWave(
        this.physics.state.position,
        this.physics.state.headingDeg,
        (x, z) => this.world.sampleSurfaceAt(x, z)
      );
      this.audio.speakAtc('Fire Control: New outbreak reported across the sector. Eyes on smoke!', 'tower');
    });

    const keyInput = document.getElementById('input-google-key') as HTMLInputElement;
    keyInput.addEventListener('input', () => {
      this.settings.googleMapsApiKey = keyInput.value.trim();
      this.saveSettings();
    });

    const chkProcedural = document.getElementById('chk-procedural-bay') as HTMLInputElement;
    chkProcedural.addEventListener('change', () => {
      this.settings.useProceduralBay = chkProcedural.checked;
      this.saveSettings();
    });

    const btnToggleKey = document.getElementById('btn-toggle-key') as HTMLButtonElement;
    btnToggleKey.addEventListener('click', () => {
      const showing = keyInput.type === 'text';
      keyInput.type = showing ? 'password' : 'text';
      btnToggleKey.textContent = showing ? 'Show' : 'Hide';
    });

    const selectQuality = document.getElementById('select-tiles-quality') as HTMLSelectElement;
    selectQuality.addEventListener('change', () => {
      this.settings.tilesQuality = selectQuality.value as TilesQuality;
      this.saveSettings();
    });

    // World Switcher (Earth / Moon / Mars / Titan / Enceladus / Europa) in Hangar (immediate) & Cog (in-flight Plaid warp!)
    const selectWorldBody = document.getElementById('select-world-body') as HTMLSelectElement | null;
    if (selectWorldBody) {
      selectWorldBody.addEventListener('change', () => {
        const body = selectWorldBody.value as CelestialBody;
        if (!body) return;
        this.setCelestialBody(body, false);
        this.loadSelectedWorld(false);
        if (this.simRunning) {
          this.resetFlight();
        }
      });
    }

    document.querySelectorAll<HTMLButtonElement>('#cog-world-btns .world-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const body = btn.dataset.body as CelestialBody;
        if (!body) return;
        this.cogPopover.classList.add('hidden');
        this.btnCogMenu.setAttribute('aria-expanded', 'false');
        this.triggerWorldSwitch(body);
      });
    });

    this.inputCesiumToken.addEventListener('change', () => {
      this.settings.cesiumIonToken = this.inputCesiumToken.value.trim();
      this.saveSettings();
      if (this.settings.celestialBody === 'moon') {
        this.loadSelectedWorld(false);
      }
    });

    const selectRegion = document.getElementById('select-region') as HTMLSelectElement;
    const selectLoc = document.getElementById('select-location') as HTMLSelectElement;
    this.populateRegionOptions();

    selectRegion.addEventListener('change', () => {
      const region = selectRegion.value as LocationRegionId;
      const nextId = this.populatePlacesForRegion(region, this.settings.locationId);
      this.settings.locationId = nextId;
      const targetBody = LOCATION_PRESETS[nextId]?.body ?? 'earth';
      if (targetBody !== this.settings.celestialBody) {
        this.setCelestialBody(targetBody, true);
      }
      this.audio.setLocationContext(
        nextId,
        Boolean(LOCATION_PRESETS[nextId]?.isAustralia),
        Boolean(LOCATION_PRESETS[nextId]?.isUk)
      );
      this.saveSettings();
      this.refreshEnvironment(true);
    });

    selectLoc.addEventListener('change', () => {
      this.settings.locationId = selectLoc.value;
      const targetBody = LOCATION_PRESETS[this.settings.locationId]?.body ?? 'earth';
      if (targetBody !== this.settings.celestialBody) {
        this.setCelestialBody(targetBody, true);
      }
      this.audio.setLocationContext(
        this.settings.locationId,
        Boolean(LOCATION_PRESETS[this.settings.locationId]?.isAustralia),
        Boolean(LOCATION_PRESETS[this.settings.locationId]?.isUk)
      );
      document
        .getElementById('custom-coords-row')!
        .classList.toggle('hidden', this.settings.locationId !== 'custom');
      this.saveSettings();
      this.refreshEnvironment(true);
    });

    const inLat = document.getElementById('input-lat') as HTMLInputElement;
    const inLon = document.getElementById('input-lng') as HTMLInputElement;
    const inAlt = document.getElementById('input-alt') as HTMLInputElement;
    const syncCustom = () => {
      const lat = parseFloat(inLat.value) || -33.8568;
      const lon = parseFloat(inLon.value) || 151.2153;
      this.settings.customLat = lat;
      this.settings.customLon = lon;
      this.settings.customAltM = Math.max(80, parseFloat(inAlt.value) || 280);
      this.settings.customBaseElevM = 0;
      this.settings.customLabel = formatCoordLabel(lat, lon);
      this.saveSettings();
      this.refreshEnvironment(true);
      const seq = ++this.customCoordsSeq;
      void fetchTerrainElevationM(lat, lon).then((elevM) => {
        if (seq !== this.customCoordsSeq) return;
        this.settings.customBaseElevM = elevM;
        this.saveSettings();
        this.setCustomCoordsStatus(`✅ ${elevM} m elev`, 'ok');
      });
    };
    inLat.addEventListener('change', syncCustom);
    inLon.addEventListener('change', syncCustom);
    inAlt.addEventListener('change', syncCustom);
    inLat.addEventListener('paste', (e) => {
      const pasted = e.clipboardData?.getData('text') || '';
      const parsed = parseCoordinateString(pasted);
      if (parsed) {
        e.preventDefault();
        this.inputCustomPaste.value = pasted.trim();
        void this.applyCustomStartCoords(parsed.lat, parsed.lon, undefined, false);
      }
    });

    // Smart paste bar inside Custom Coordinates (accepts "lat, lon", DMS, Maps URL, or place name on Enter)
    this.inputCustomPaste.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.resolveAndApplyCustomCoords(this.inputCustomPaste.value.trim());
      }
    });
    this.inputCustomPaste.addEventListener('paste', () => {
      window.setTimeout(() => {
        const parsed = parseCoordinateString(this.inputCustomPaste.value);
        if (parsed) {
          void this.applyCustomStartCoords(parsed.lat, parsed.lon, undefined, false);
        }
      }, 0);
    });
    this.inputCustomPaste.addEventListener('input', () => {
      const parsed = parseCoordinateString(this.inputCustomPaste.value);
      if (parsed) {
        void this.applyCustomStartCoords(parsed.lat, parsed.lon, undefined, false);
      }
    });

    // Pilot Seat Height controls (Cog +/- buttons, cockpit side-wall 3D buttons, VR plaque & +/- hotkeys)
    document.getElementById('btn-seat-up')!.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.adjustSeatHeight(0.03);
    });
    document.getElementById('btn-seat-down')!.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.adjustSeatHeight(-0.03);
    });

    // Engine Volume (ANC Headset) controls in Hangar & live top-right HUD!
    const menuEngSlider = document.getElementById('input-engine-vol') as HTMLInputElement;
    menuEngSlider.addEventListener('input', () => {
      this.setEngineVolume((parseFloat(menuEngSlider.value) || 0) / 100);
    });
    this.hudEngVol.addEventListener('input', () => {
      this.setEngineVolume((parseFloat(this.hudEngVol.value) || 0) / 100);
    });
    this.hudEngVol.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const toggleEngMute = () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (this.settings.engineVolume > 0.01) {
        this.lastNonZeroEngVol = this.settings.engineVolume;
        this.setEngineVolume(0);
      } else {
        this.setEngineVolume(this.lastNonZeroEngVol || 0.45);
      }
    };
    this.btnEngMute.addEventListener('click', toggleEngMute);
    this.btnEngMuteMenu.addEventListener('click', toggleEngMute);

    document.getElementById('btn-test-atc')!.addEventListener('click', () => {
      const city = this.getCityDisplayName();
      this.audio.setLocationContext(
        this.settings.locationId,
        Boolean(LOCATION_PRESETS[this.settings.locationId]?.isAustralia),
        Boolean(LOCATION_PRESETS[this.settings.locationId]?.isUk)
      );
      this.audio.speakAtcExchange(
        [
          { text: `${city} Tower, Zoom One, radio check.`, role: 'pilot' },
          {
            text: `Zoom One, ${city} Tower, reading you five by five, cleared for departure.`,
            role: 'tower'
          }
        ],
        true
      );
    });

    // Live / Preset Weather & Solar Lighting controls (instant live sky preview!)
    const selectWeather = document.getElementById('select-weather') as HTMLSelectElement;
    selectWeather.addEventListener('change', () => {
      this.settings.weatherMode = selectWeather.value as WeatherMode;
      this.saveSettings();
      this.refreshEnvironment(true);
    });

    const selectLighting = document.getElementById('select-lighting') as HTMLSelectElement;
    const timeSlider = document.getElementById('input-time-slider') as HTMLInputElement;
    selectLighting.addEventListener('change', () => {
      this.settings.lightingMode = selectLighting.value as LightingMode;
      this.saveSettings();
      this.refreshEnvironment(false);
    });
    timeSlider.addEventListener('input', () => {
      this.settings.lightingMode = 'custom';
      this.settings.customTimeHour = parseFloat(timeSlider.value) || 13.0;
      selectLighting.value = 'custom';
      this.saveSettings();
      this.refreshEnvironment(false);
    });

    // Webview cockpit glance buttons (1-4, both bottom bar & Cog popover)
    document.querySelectorAll('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cam = (btn as HTMLElement).dataset.cam as DesktopCameraPreset;
        this.interactor.setDesktopCameraPreset(cam, this.settings.aircraftId);
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
    });

    // Display Units switcher inside Cog popover (Metric / Aviation / Imperial)
    document.querySelectorAll('#cog-units-btns .unit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const units = (btn as HTMLElement).dataset.units as UnitSystem;
        if (units !== 'metric' && units !== 'aviation' && units !== 'imperial') return;
        this.settings.unitSystem = units;
        this.saveSettings();
        document.querySelectorAll('#cog-units-btns .unit-btn').forEach((el) => {
          el.classList.toggle('active', (el as HTMLElement).dataset.units === units);
        });
        this.updateEnvBadges();
        this.hudAccum = 1;
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
    });

    // Launch buttons
    document.getElementById('btn-launch-desktop')!.addEventListener('click', () => {
      this.startFlight(false);
    });
    document.getElementById('btn-launch-vr')!.addEventListener('click', () => {
      this.startFlight(true);
    });
    document.getElementById('btn-enter-vr')!.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      this.enterVrSession();
    });
    document.getElementById('btn-recenter')!.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      this.resetFlight();
    });
    document.getElementById('btn-menu')!.addEventListener('click', () => {
      this.closeCogMenu();
      this.openMenu();
    });
    this.chkHide2dHud.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.setHide2dHud(this.chkHide2dHud.checked);
    });
    this.chkHideAircraft.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.setHideAircraft(this.chkHideAircraft.checked);
    });
    this.chkPureMap.addEventListener('change', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.setPureMapView(this.chkPureMap.checked);
    });

    // Help & Controls Modal (accessible from both Hangar & live in-flight HUD + H key!)
    document.getElementById('btn-help-hud')!.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.openHelp();
    });
    document.getElementById('btn-help-menu')!.addEventListener('click', () => {
      this.openHelp();
    });
    document.getElementById('btn-help-close')!.addEventListener('click', () => {
      this.closeHelp();
    });
    document.getElementById('btn-help-close-top')!.addEventListener('click', () => {
      this.closeHelp();
    });
    this.helpModal.addEventListener('click', (e) => {
      if (e.target === this.helpModal) this.closeHelp();
    });

    // Free Google Maps 3D Tiles API Key Guide Modal ("Instructions for Dummies")
    document.getElementById('btn-api-key-guide')!.addEventListener('click', () => {
      this.openApiKeyGuide();
    });
    document.getElementById('btn-api-key-guide-help')!.addEventListener('click', () => {
      this.openApiKeyGuide();
    });
    document.getElementById('btn-hotas-from-help')!.addEventListener('click', () => {
      this.closeHelp();
      this.openHotasModal();
    });
    document.getElementById('btn-api-key-close-top')!.addEventListener('click', () => {
      this.closeApiKeyGuide();
    });
    document.getElementById('btn-api-key-close-bottom')!.addEventListener('click', () => {
      this.closeApiKeyGuide();
    });
    this.apiKeyModal.addEventListener('click', (e) => {
      if (e.target === this.apiKeyModal) this.closeApiKeyGuide();
    });

    // HOTAS & Gamepad Setup Modal
    this.btnHotasMenu.addEventListener('click', () => this.openHotasModal());
    this.btnHotasCog.addEventListener('click', () => {
      this.closeCogMenu();
      this.openHotasModal();
    });
    document.getElementById('btn-hotas-close-top')!.addEventListener('click', () => this.closeHotasModal());
    document.getElementById('btn-hotas-close')!.addEventListener('click', () => this.closeHotasModal());
    document.getElementById('btn-hotas-auto')!.addEventListener('click', () => {
      this.interactor.hotas.resetToAutoDetect();
      this.updateHotasModalUi(true);
    });
    this.hotasModal.addEventListener('click', (e) => {
      if (e.target === this.hotasModal) this.closeHotasModal();
    });
    this.hotasDeadzoneSlider.addEventListener('input', () => {
      const pct = Number(this.hotasDeadzoneSlider.value);
      this.hotasDeadzoneVal.textContent = `${pct}%`;
      this.interactor.hotas.setDeadzone(pct / 100);
    });
    this.hotasPovHat.addEventListener('change', () => {
      this.interactor.hotas.setEnablePovHat(this.hotasPovHat.checked);
    });

    this.btnOpenPathwayBuilderMenu.addEventListener('click', () => {
      this.openPathwayBuilder();
    });
    this.btnOpenPathwayBuilderHud.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.openPathwayBuilder();
    });
    this.btnPwBuilderCloseTop.addEventListener('click', () => this.closePathwayBuilder());
    this.btnPwBuilderClose.addEventListener('click', () => this.closePathwayBuilder());
    this.inputPwAgl.addEventListener('input', () => {
      const defAgl = Math.round(Number(this.inputPwAgl.value) || 180);
      this.pwStopsList.querySelectorAll<HTMLInputElement>('.pw-stop-agl-input').forEach((inp) => {
        inp.placeholder = String(defAgl);
        inp.dataset.tip = `Optional height AGL (m) at this stop. Leave blank to inherit route default (${defAgl} m).`;
      });
    });
    this.pathwayBuilderModal.addEventListener('click', (e) => {
      if (e.target === this.pathwayBuilderModal) this.closePathwayBuilder();
    });
    this.btnPwAddStop.addEventListener('click', () => {
      void this.addStopFromQuery();
    });
    this.inputPwStopQuery.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.addStopFromQuery();
      }
    });
    this.btnPwAddHere.addEventListener('click', () => {
      void this.addStopFromCurrentPosition();
    });
    this.btnPwNew.addEventListener('click', () => {
      this.resetDraftPathway();
    });
    this.btnPwSave.addEventListener('click', () => {
      this.saveDraftPathway(false);
    });
    this.btnPwSaveFly.addEventListener('click', () => {
      this.saveDraftPathway(true);
    });
    this.btnPwMapStreet.addEventListener('click', () => {
      this.pathwayMapPicker.setLayer('street');
      this.btnPwMapStreet.classList.add('active');
      this.btnPwMapSat.classList.remove('active');
    });
    this.btnPwMapSat.addEventListener('click', () => {
      this.pathwayMapPicker.setLayer('satellite');
      this.btnPwMapSat.classList.add('active');
      this.btnPwMapStreet.classList.remove('active');
    });
    this.btnPwMapZoomOut.addEventListener('click', () => this.pathwayMapPicker.zoomBy(-1));
    this.btnPwMapZoomIn.addEventListener('click', () => this.pathwayMapPicker.zoomBy(1));
    this.btnPwMapFit.addEventListener('click', () => this.pathwayMapPicker.fitWaypoints(this.draftWaypoints));
    this.btnPwMapMe.addEventListener('click', () => {
      const geo = this.getSelectedCoords();
      const live = this.simRunning ? this.getCurrentWorldLatLon() : { lat: geo.lat, lon: geo.lon };
      this.pathwayMapPicker.setView(live.lat, live.lon, 11);
    });

    // Mic Toggle inside Arms-Out HUD
    this.btnMicToggle.addEventListener('click', async () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (this.voiceMic.enabled) {
        this.voiceMic.disable();
        this.btnMicToggle.textContent = 'Enable Mic';
      } else {
        if (this.voiceNav.enabled) this.voiceNav.stop();
        const ok = await this.voiceMic.enable();
        this.btnMicToggle.textContent = ok
          ? 'Mic Active'
          : `Mic Blocked (${this.voiceMic.errorMessage || 'HTTPS'})`;
      }
    });

    // Voice Navigation ("Go to London") & Typed Go-To Place input
    const openGotoInput = () => {
      this.cogPinned = true;
      this.cogPopover.classList.remove('hidden');
      this.cogMenuWrap.classList.add('open');
      this.topbarActions.classList.add('cog-open');
      this.btnCogMenu.setAttribute('aria-expanded', 'true');
      this.inputGotoPlace.focus();
      this.inputGotoPlace.select();
    };
    const toggleVoiceNav = () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (!this.voiceNav.supported) {
        openGotoInput();
        return;
      }
      if (!this.voiceNav.enabled && this.voiceMic.enabled) {
        this.voiceMic.disable();
        this.btnMicToggle.textContent = 'Enable Mic';
      }
      this.voiceNav.toggle();
    };
    this.btnVoiceNav.addEventListener('click', toggleVoiceNav);
    this.btnVoiceNavHud.addEventListener('click', toggleVoiceNav);
    this.btnVoiceNavFab.addEventListener('click', toggleVoiceNav);

    const submitGoto = () => {
      const q = this.inputGotoPlace.value.trim();
      if (!q) return;
      this.inputGotoPlace.blur();
      this.closeCogMenu();
      void this.startSuperTravelTo(q);
    };
    this.btnGotoGo.addEventListener('click', submitGoto);
    this.btnWhereAmI.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      void this.handleWhereAmI();
    });
    this.btnPlaceFacts.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      void this.handleInterestingFacts();
    });
    this.btnDropWhale?.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      this.triggerImprobabilityWhaleDrop(true);
    });
    this.btnAskMarvin?.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      this.triggerMarvinChat('poke');
    });
    this.btnRandomMagrathea?.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.closeCogMenu();
      const res = this.world.enterRandomMagratheaWorld();
      this.improbabilityEvents.clear();
      this.audio.cancelWhaleSpeech();
      this.placeLabels.setCustomSceneLabels(this.world.getCustomSceneLabels());
      const s = this.physics.state;
      s.position.copy(res.startPos);
      s.velocity.set(0, 0, -45);
      this.audio.playImprobabilityJump();
      this.hudSceneryBadge.textContent = `🎲 ${res.biomeName.toUpperCase()}`;
      this.fallbackBannerText = `🎲 Improbability World: ${res.biomeName} — Designed by Slartibartfast!`;
      this.fallbackBannerTimer = 5.5;
      this.triggerMarvinChat('poke', false);
    });
    this.btnGuideClose.addEventListener('click', () => {
      this.guideCard.classList.add('hidden');
      this.audio.stopTourGuide();
      this.guideSpeaking = false;
      this.btnGuideSpeak.textContent = '🔊 Read';
      this.voiceNav.setSuppressed(false);
    });
    this.btnGuideNext.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.advanceFactOrFetch();
    });
    this.btnGuideFly.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const lm = this.activeGuideLandmarks[this.activeGuideIndex];
      if (!lm) return;
      void this.startSuperTravelTo(lm.title);
    });
    this.btnGuideSpeak.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (this.guideSpeaking) {
        this.audio.stopTourGuide();
        this.guideSpeaking = false;
        this.btnGuideSpeak.textContent = '🔊 Read';
        this.voiceNav.setSuppressed(false);
      } else if (this.activeGuideSpokenText) {
        this.speakGuideText(this.activeGuideSpokenText, true);
      }
    });
    this.btnGuideClearPins.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.clearGuideAndPins();
    });
    this.inputGotoPlace.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitGoto();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.inputGotoPlace.blur();
        this.closeCogMenu();
      }
    });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Escape') {
        if (this.superTravel.active) {
          this.abortSuperTravel();
        } else if (!this.hotasModal.classList.contains('hidden')) {
          if (this.interactor.hotas.isCapturing()) {
            this.interactor.hotas.cancelCapture();
            this.updateHotasModalUi(true);
          } else {
            this.closeHotasModal();
          }
        } else if (!this.pathwayBuilderModal.classList.contains('hidden')) {
          this.closePathwayBuilder();
        } else if (!this.apiKeyModal.classList.contains('hidden')) {
          this.closeApiKeyGuide();
        } else if (!this.helpModal.classList.contains('hidden')) {
          this.closeHelp();
        } else if (!this.cogPopover.classList.contains('hidden')) {
          this.closeCogMenu();
        } else if (this.menuModal.classList.contains('hidden')) {
          this.openMenu();
        } else if (this.simRunning) {
          this.closeMenu();
        }
      } else if (e.key === '/' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (
          this.simRunning &&
          this.menuModal.classList.contains('hidden') &&
          this.pathwayBuilderModal.classList.contains('hidden') &&
          this.helpModal.classList.contains('hidden')
        ) {
          e.preventDefault();
          openGotoInput();
        }
      } else if (e.code === 'KeyL' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (
          this.simRunning &&
          this.menuModal.classList.contains('hidden') &&
          this.pathwayBuilderModal.classList.contains('hidden') &&
          this.helpModal.classList.contains('hidden')
        ) {
          toggleVoiceNav();
        }
      } else if (e.code === 'KeyH' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (!this.pathwayBuilderModal.classList.contains('hidden')) return;
        if (this.helpModal.classList.contains('hidden')) {
          this.openHelp();
        } else {
          this.closeHelp();
        }
      } else if (e.code === 'KeyO' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (
          this.simRunning &&
          this.menuModal.classList.contains('hidden') &&
          this.pathwayBuilderModal.classList.contains('hidden') &&
          this.helpModal.classList.contains('hidden')
        ) {
          this.setHide2dHud(!this.settings.hide2dHud);
        }
      } else if (e.code === 'KeyX' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (
          this.simRunning &&
          this.menuModal.classList.contains('hidden') &&
          this.pathwayBuilderModal.classList.contains('hidden') &&
          this.helpModal.classList.contains('hidden')
        ) {
          this.setHideAircraft(!this.settings.hideAircraft);
        }
      } else if (
        e.code === 'KeyJ' &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        this.settings.aircraftId === 'heart_of_gold' &&
        this.simRunning &&
        this.menuModal.classList.contains('hidden') &&
        this.pathwayBuilderModal.classList.contains('hidden') &&
        this.helpModal.classList.contains('hidden')
      ) {
        this.triggerImprobabilityWhaleDrop(true);
      } else if (
        e.code === 'KeyM' &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        this.settings.aircraftId === 'heart_of_gold' &&
        this.simRunning &&
        this.menuModal.classList.contains('hidden') &&
        this.pathwayBuilderModal.classList.contains('hidden') &&
        this.helpModal.classList.contains('hidden')
      ) {
        this.triggerMarvinChat('poke');
      } else if (e.code === 'KeyN' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (
          this.simRunning &&
          this.menuModal.classList.contains('hidden') &&
          this.pathwayBuilderModal.classList.contains('hidden') &&
          this.helpModal.classList.contains('hidden')
        ) {
          this.setPlaceLabelsEnabled(!this.settings.enablePlaceLabels);
          this.fallbackBannerText = this.settings.enablePlaceLabels
            ? '🗺️ Place Names: ON'
            : '🗺️ Place Names: OFF';
          this.fallbackBannerTimer = 2.0;
        }
      } else if (
        this.simRunning &&
        this.menuModal.classList.contains('hidden') &&
        this.pathwayBuilderModal.classList.contains('hidden') &&
        this.helpModal.classList.contains('hidden') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        if (this.settings.launchScenario === 'pathway') {
          if (e.code === 'Comma') this.pathwayAutopilot.adjustSpeedKmh(-25);
          else if (e.code === 'Period') this.pathwayAutopilot.adjustSpeedKmh(25);
          else if (e.code === 'Semicolon') this.pathwayAutopilot.adjustAglM(-30);
          else if (e.code === 'Quote') this.pathwayAutopilot.adjustAglM(30);
        }
        if (
          e.code === 'KeyC' &&
          !e.repeat &&
          !this.settings.hideAircraft &&
          this.settings.launchScenario !== 'carrier' &&
          this.settings.launchScenario !== 'bushfire'
        ) {
          this.cycleScenicCam();
        }
      }
    });
  }

  private syncUiFromSettings(): void {
    const isSuperman = this.settings.flightMode === 'arms_out' && this.settings.hideAircraft;
    const activeVal = isSuperman ? 'none' : this.settings.aircraftId;
    this.selectAircraft.value = activeVal;
    this.cogSelectAircraft.value = activeVal;
    document.getElementById('glb-loader-row')?.classList.toggle('hidden', isSuperman);
    document.getElementById('model-style-switcher')?.classList.toggle(
      'hidden',
      !hasBuiltInAircraftGlb(this.settings.aircraftId)
    );
    this.rowAircraft.dataset.tip = isSuperman
      ? 'No aircraft — pure Superman free-flight! Switch to a plane anytime (or press X) to hop back into your remembered cockpit.'
      : this.settings.aircraftId === 'spitfire'
      ? 'Supermarine Spitfire Mk.IX (MH434) — Classic WWII RAF warbird with elliptical wings, 4-blade Merlin prop, Mk.II reflector sight & spade-grip stick!'
      : this.settings.aircraftId === 'fighter'
      ? 'F/A-18 Hornet — Supersonic carrier jet with HOTAS stick/throttle, holographic HUD, afterburner, speedbrake, and retractable gear.'
      : this.settings.aircraftId === 'bushplane'
      ? 'Carbon Cub STOL — Backcountry bush plane with Garmin G3X Touch glass EFIS, floor stick, oversized tundra tires, and 32 kt stall speed.'
      : this.settings.aircraftId === 'heart_of_gold'
      ? "Heart of Gold — Infinite Improbability Drive starship! Zero-stall anti-gravity across every planet & moon, animated 3D Marvin co-pilot, and falling Sperm Whales & Petunias!"
      : 'Cessna 172 Skyhawk — Classic yoke trainer with analog six-pack instruments, flaps, fuel mixture, and 122 kt cruise.';
    this.cogImprobRow?.classList.toggle('hidden', this.settings.aircraftId !== 'heart_of_gold');

    document.querySelectorAll('#model-style-switcher .model-style-btn').forEach((el) => {
      el.classList.toggle(
        'active',
        (el as HTMLElement).dataset.modelStyle === this.settings.aircraftModelStyle
      );
    });

    this.selectFlightMode.value = this.settings.flightMode;
    this.rowFlightMode.dataset.tip =
      this.settings.flightMode === 'arms_out'
        ? 'No-plane Superman & Arms-Out flight! Desktop: Left-Drag = unlimited 360° look/aim, Right-Click = 1000 km/h, Left+Right or Middle-Click = ramps 2,000 → 100,000 km/h over 20s, Scroll = Super-Sight zoom (8×).'
        : this.settings.flightMode === 'cockpit_strict'
        ? 'Full cold/hot engine management, adverse yaw, true AoA wing-drop stalls, G-blackout, flap overspeed, and landing gear limits.'
        : 'All 3D cockpit controls rendered & interactive. Engines auto-started with gentle stall protection and rudder assist.';

    this.syncScenarioUi();
    (document.getElementById('chk-cold-dark') as HTMLInputElement).checked = this.settings.coldAndDark;
    (document.getElementById('chk-arms-mic') as HTMLInputElement).checked = this.settings.armsMicAutoEnable;
    (document.getElementById('chk-air-traffic') as HTMLInputElement).checked = this.settings.enableAirTraffic;
    (document.getElementById('chk-atc-radio') as HTMLInputElement).checked = this.settings.enableAtcRadio;
    this.chkCogAtcRadio.checked = this.settings.enableAtcRadio;
    (document.getElementById('chk-guide-voice') as HTMLInputElement).checked = this.settings.enableGuideVoice;
    this.chkCogGuideVoice.checked = this.settings.enableGuideVoice;
    this.chkCogPlaceLabels.checked = this.settings.enablePlaceLabels;
    this.chkCogAnimatedWater.checked = this.settings.enableAnimatedWater;
    this.chkPathwayAtmo.checked = this.settings.pathwayAutoAtmosphere;
    this.chkCogPathwayAtmo.checked = this.settings.pathwayAutoAtmosphere;
    this.chkHide2dHud.checked = this.settings.hide2dHud;
    this.chkHideAircraft.checked = this.settings.hideAircraft;
    this.interactor.setHideAircraft(this.settings.hideAircraft);
    const seatCm = Math.round(this.settings.seatHeightOffsetM * 100);
    this.hudSeatVal.textContent = `${seatCm >= 0 ? '+' : ''}${seatCm}cm`;
    document.querySelectorAll('#cog-units-btns .unit-btn').forEach((el) => {
      el.classList.toggle('active', (el as HTMLElement).dataset.units === this.settings.unitSystem);
    });
    this.syncEngineVolUi();
    (document.getElementById('select-weather') as HTMLSelectElement).value = this.settings.weatherMode;
    (document.getElementById('select-lighting') as HTMLSelectElement).value = this.settings.lightingMode;
    (document.getElementById('input-time-slider') as HTMLInputElement).value = String(
      this.settings.lightingMode === 'live'
        ? Math.round(this.currentSolar.localHour * 4) / 4
        : this.settings.customTimeHour
    );
    const keyInputEl = document.getElementById('input-google-key') as HTMLInputElement;
    keyInputEl.value = this.settings.googleMapsApiKey;
    const bundledPill = document.getElementById('bundled-key-pill');
    const keyTip = document.getElementById('tip-google-key');
    if (this.bundledApiKey) {
      keyInputEl.placeholder = 'Built-in key active · enter yours if you like';
      bundledPill?.classList.remove('hidden');
      if (keyTip) {
        keyTip.dataset.tip =
          'A built-in Google Maps 3D key is active automatically (hidden from the input box). Enter yours if you like, or check Procedural Coastal Bay.';
      }
    } else {
      bundledPill?.classList.add('hidden');
    }
    (document.getElementById('chk-procedural-bay') as HTMLInputElement).checked = this.settings.useProceduralBay;
    (document.getElementById('select-tiles-quality') as HTMLSelectElement).value = this.settings.tilesQuality;
    this.inputCesiumToken.value = this.settings.cesiumIonToken || '';
    this.syncWorldBodyUi();
    const activeRegion: LocationRegionId =
      this.settings.locationId === 'custom'
        ? 'custom'
        : LOCATION_PRESETS[this.settings.locationId]?.region || 'nsw';
    (document.getElementById('select-region') as HTMLSelectElement).value = activeRegion;
    this.populatePlacesForRegion(activeRegion, this.settings.locationId);
    (document.getElementById('input-lat') as HTMLInputElement).value = String(this.settings.customLat);
    (document.getElementById('input-lng') as HTMLInputElement).value = String(this.settings.customLon);
    (document.getElementById('input-alt') as HTMLInputElement).value = String(this.settings.customAltM);
  }

  private populateRegionOptions(): void {
    const selectRegion = document.getElementById('select-region') as HTMLSelectElement;
    selectRegion.innerHTML = '';
    for (const r of LOCATION_REGIONS) {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = r.label;
      selectRegion.appendChild(opt);
    }
  }

  private populatePlacesForRegion(region: LocationRegionId, preferredLocationId?: string): string {
    const selectLoc = document.getElementById('select-location') as HTMLSelectElement;
    const customRow = document.getElementById('custom-coords-row')!;
    selectLoc.innerHTML = '';

    if (region === 'custom') {
      const opt = document.createElement('option');
      opt.value = 'custom';
      opt.textContent = 'Custom Lat / Lng Below';
      selectLoc.appendChild(opt);
      selectLoc.value = 'custom';
      selectLoc.disabled = true;
      customRow.classList.remove('hidden');
      return 'custom';
    }

    selectLoc.disabled = false;
    customRow.classList.add('hidden');
    const places = Object.values(LOCATION_PRESETS).filter((p) => p.region === region);
    for (const p of places) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} — ${p.subtitle}`;
      selectLoc.appendChild(opt);
    }
    const chosen =
      preferredLocationId && places.some((p) => p.id === preferredLocationId)
        ? preferredLocationId
        : places[0]?.id || 'sydney';
    selectLoc.value = chosen;
    return chosen;
  }

  private setSeatHeight(offsetM: number): void {
    this.settings.seatHeightOffsetM = THREE.MathUtils.clamp(Math.round(offsetM * 100) / 100, -0.18, 0.28);
    this.interactor.setSeatHeightOffset(this.settings.seatHeightOffsetM);
    const seatCm = Math.round(this.settings.seatHeightOffsetM * 100);
    this.hudSeatVal.textContent = `${seatCm >= 0 ? '+' : ''}${seatCm}cm`;
    this.positionVrOverheadCards(AIRCRAFT_CONFIGS[this.settings.aircraftId]);
    this.saveSettings();
  }

  private adjustSeatHeight(deltaM: number): void {
    this.setSeatHeight(this.settings.seatHeightOffsetM + deltaM);
    const seatCm = Math.round(this.settings.seatHeightOffsetM * 100);
    this.fallbackBannerText = `💺 Seat Height: ${seatCm >= 0 ? '+' : ''}${seatCm} cm`;
    this.fallbackBannerTimer = 1.4;
  }

  private setEngineVolume(vol: number): void {
    const clamped = THREE.MathUtils.clamp(Math.round(vol * 100) / 100, 0, 1);
    this.settings.engineVolume = clamped;
    if (clamped > 0.01) this.lastNonZeroEngVol = clamped;
    this.audio.setEngineVolume(clamped);
    this.syncEngineVolUi();
    this.saveSettings();
  }

  private syncEngineVolUi(): void {
    const pct = Math.round(this.settings.engineVolume * 100);
    const menuSlider = document.getElementById('input-engine-vol') as HTMLInputElement | null;
    if (menuSlider) menuSlider.value = String(pct);
    this.hudEngVol.value = String(pct);
    this.labelEngineVol.textContent = pct === 0 ? 'Muted' : `${pct}%`;
    this.hudEngVolVal.textContent = `${pct}%`;
    this.btnEngMute.textContent = pct === 0 ? '🔇' : '🔊';
    this.btnEngMuteMenu.textContent = pct === 0 ? 'Unmute' : 'Mute';
  }

  private refreshEnvironment(fetchWeather: boolean): void {
    const coords = this.getSelectedCoords();
    this.currentSolar = computeSolarState(
      coords.lat,
      coords.lon,
      this.settings.lightingMode,
      this.settings.customTimeHour
    );

    const slider = document.getElementById('input-time-slider') as HTMLInputElement | null;
    if (slider && this.settings.lightingMode !== 'custom') {
      slider.value = String(Math.round(this.currentSolar.localHour * 4) / 4);
    }

    if (this.settings.celestialBody !== 'earth') {
      this.currentWeather = getPresetWeather('clear');
      this.currentWeather.windSpeedMps = 0;
      this.currentWeather.rainIntensity = 0;
      this.currentWeather.cloudCover = 0;
      this.world.applyEnvironment(this.currentSolar, this.currentWeather);
      this.updateEnvBadges();
      return;
    }

    if (this.settings.weatherMode !== 'live') {
      this.currentWeather = getPresetWeather(this.settings.weatherMode);
      this.world.applyEnvironment(this.currentSolar, this.currentWeather);
      this.updateEnvBadges();
      return;
    }

    // Apply current weather immediately while live Open-Meteo telemetry refreshes cleanly in background
    this.world.applyEnvironment(this.currentSolar, this.currentWeather);
    this.updateEnvBadges();

    if (fetchWeather) {
      const seq = ++this.envRequestSeq;
      fetchLiveWeather(coords.lat, coords.lon).then((live) => {
        if (seq !== this.envRequestSeq || this.settings.weatherMode !== 'live') return;
        this.currentWeather = live;
        this.world.applyEnvironment(this.currentSolar, this.currentWeather);
        this.updateEnvBadges();
      });
    }
  }

  private updateEnvBadges(): void {
    if (this.settings.celestialBody === 'moon') {
      this.labelEnvSummary.textContent = 'Lunar Vacuum · 1.62 m/s² · Crisp Sunlight';
      this.hudEnvBadge.textContent = '🌙 VACUUM · 1.62 m/s² · 0 kt';
      return;
    }
    if (this.settings.celestialBody === 'mars') {
      this.labelEnvSummary.textContent = 'Martian Dust Sky · 3.72 m/s² · Blue Sunsets';
      this.hudEnvBadge.textContent = '🔴 THIN CO₂ · 3.72 m/s² · 6 mbar';
      return;
    }
    if (this.settings.celestialBody === 'titan') {
      this.labelEnvSummary.textContent = 'Dense Golden N₂ · 1.35 m/s² · 1.45 atm';
      this.hudEnvBadge.textContent = '🪐 TITAN AIR · 1.35 m/s² · 1.45 atm';
      return;
    }
    if (this.settings.celestialBody === 'enceladus') {
      this.labelEnvSummary.textContent = 'Cryo-Plume Vacuum · 0.11 m/s² · Ringed Saturn';
      this.hudEnvBadge.textContent = '❄️ MICRO-G · 0.11 m/s² · GEYSERS';
      return;
    }
    if (this.settings.celestialBody === 'europa') {
      this.labelEnvSummary.textContent = 'Jovian Ice Vacuum · 1.32 m/s² · Jupiter Overhead';
      this.hudEnvBadge.textContent = '🧊 VACUUM · 1.32 m/s² · JUPITER';
      return;
    }
    const w = this.currentWeather;
    const s = this.currentSolar;
    const units = this.settings.unitSystem;
    const tempPart = formatTempPart(w.tempC, units);
    const windStr = formatWind(w.windSpeedMps, units);
    const modeTag = w.mode === 'live' ? (w.isLive ? 'LIVE' : 'AUTO') : w.label.toUpperCase();
    const timeTag =
      this.settings.lightingMode === 'live'
        ? `Live ${s.timeLabel} · ${s.phaseLabel}`
        : `${formatHourLabel(s.localHour)} · ${s.phaseLabel}`;
    this.labelEnvSummary.textContent = timeTag;
    const sliderRow = document.getElementById('env-time-slider-row');
    if (sliderRow) {
      sliderRow.dataset.tip = `${timeTag} · ${tempPart}${w.label} · ${windStr}`;
    }
    this.hudEnvBadge.textContent = `${modeTag} · ${tempPart}${s.timeLabel} · ${windStr}`;
  }

  private async startFlight(launchVr: boolean): Promise<void> {
    // Prepare aircraft, world & flight state synchronously BEFORE requesting XR session
    // so XR frame 1 renders the active cockpit & scenery immediately (no mid-session rebuild!).
    this.audio.init();
    this.rebuildAircraft();
    this.loadSelectedWorld();
    this.refreshEnvironment(true);
    this.resetFlight(launchVr);
    if (launchVr) {
      this.enteringVr = true;
    }
    this.simRunning = true;
    this.closeMenu();

    if (launchVr) {
      try {
        await this.enterVrSession();
      } finally {
        this.enteringVr = false;
      }
      // Do NOT pop up a 2D mic permission dialog while inside an active VR session
      return;
    }

    if (this.settings.flightMode === 'arms_out' && this.settings.armsMicAutoEnable) {
      const ok = await this.voiceMic.enable();
      this.btnMicToggle.textContent = ok ? 'Mic Active' : 'Enable Mic';
    } else {
      this.voiceMic.disable();
      this.btnMicToggle.textContent = 'Enable Mic';
    }
  }

  private async enterVrSession(): Promise<void> {
    if (!navigator.xr) {
      alert(
        'WebXR is not available in this browser.\n\nTo fly in VR, open this HTTPS URL inside your Meta Quest 2 Browser and tap "Enter Quest 2 VR".'
      );
      return;
    }

    const current = this.renderer.xr.getSession();
    if (current) {
      await current.end();
      return;
    }

    sendVrLog('enter_vr_start', {
      aircraft: this.settings.aircraftId,
      mode: this.settings.flightMode,
      hasApiKey: Boolean(this.getEffectiveGoogleApiKey())
    });

    try {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
      });
      sendVrLog('request_session_ok', {
        visibilityState: session.visibilityState,
        envBlendMode: session.environmentBlendMode
      });
      this.xrFrameCount = 0;
      this.vrHudFollowInitialized = false;
      this.vrHudFollowYaw = 0;
      this.camera.rotation.set(0, 0, 0);
      this.interactor.requestSeatRecenter();
      // Never carry a continuous desktop SpeechRecognition loop into Quest VR (causes ping-pong chimes!)
      if (this.voiceNav.enabled) {
        this.voiceNav.stop('Grip = Voice');
      }
      // Subtle supersampling on High/Ultra makes Quest 2 Google 3D Tiles dramatically crisper
      const fbScale = this.settings.tilesQuality === 'ultra' ? 1.1 : 1.0;
      this.renderer.xr.setFramebufferScaleFactor(fbScale);
      await this.renderer.xr.setSession(session);
      // Gentler foveation preserves skyline sharpness in peripheral vision
      this.renderer.xr.setFoveation(this.settings.tilesQuality === 'balanced' ? 0.65 : 0.35);
      // CRITICAL for Quest 2 VR: switch 3d-tiles-renderer's internal rAF Scheduler to XRSession
      // so Google 3D Tiles keep downloading & refining at full detail while flying in VR!
      Scheduler.setXRSession(session);
      sendVrLog('set_session_ok', {
        isPresenting: this.renderer.xr.isPresenting,
        refSpace: this.renderer.xr.getReferenceSpace() !== null,
        schedulerXr: true,
        fbScale
      });
      const btn = document.getElementById('btn-enter-vr')!;
      btn.textContent = 'Exit VR';
      session.addEventListener('end', () => {
        Scheduler.setXRSession(null as unknown as XRSession);
        this.exitingVr = false;
        this.vrHudFollowInitialized = false;
        this.vrHudFollowYaw = 0;
        this.interactor.onExitVr();
        this.camera.position.set(0, 0, 0);
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.fov = 72;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        if (this.pureMapView) {
          this.setPureMapView(false);
        } else {
          this.applyHudVisibility();
        }
        sendVrLog('xr_session_end', { frames: this.xrFrameCount });
        btn.textContent = 'Enter Quest 2 VR';
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendVrLog('enter_vr_error', { error: msg });
      alert(
        `Could not start Quest 2 VR session: ${msg}\n\nMake sure you are using HTTPS in the Meta Quest Browser.`
      );
    }
  }

  private initTooltips(): void {
    const findTipTarget = (node: EventTarget | null): HTMLElement | null => {
      if (!(node instanceof Element)) return null;
      return node.closest('[data-tip]') as HTMLElement | null;
    };

    const showTip = (el: HTMLElement) => {
      const text = el.dataset.tip;
      if (!text) return;
      this.tooltipTarget = el;
      this.skyTooltip.textContent = text;
      this.skyTooltip.classList.remove('hidden');

      const rect = el.getBoundingClientRect();
      const tipRect = this.skyTooltip.getBoundingClientRect();
      const pad = 10;

      let left: number;
      let top: number;
      if (el.classList.contains('custom-select-option')) {
        // Place beside dropdown option so neighboring options stay unobstructed!
        const roomRight = window.innerWidth - rect.right - pad;
        if (roomRight >= tipRect.width + 10) {
          left = rect.right + 10;
        } else {
          left = Math.max(pad, rect.left - tipRect.width - 10);
        }
        top = Math.max(
          pad,
          Math.min(rect.top + rect.height / 2 - tipRect.height / 2, window.innerHeight - tipRect.height - pad)
        );
      } else {
        left = rect.left + rect.width / 2 - tipRect.width / 2;
        left = Math.max(pad, Math.min(left, window.innerWidth - tipRect.width - pad));

        top = rect.top - tipRect.height - 9;
        if (top < pad) {
          top = Math.min(rect.bottom + 9, window.innerHeight - tipRect.height - pad);
        }
      }

      this.skyTooltip.style.left = `${Math.round(left)}px`;
      this.skyTooltip.style.top = `${Math.round(top)}px`;
      this.skyTooltip.classList.add('visible');
    };

    const hideTip = (force = false) => {
      if (this.tooltipPinned && !force) return;
      this.tooltipPinned = false;
      this.tooltipTarget = null;
      this.skyTooltip.classList.remove('visible');
      this.skyTooltip.classList.add('hidden');
    };

    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const el = findTipTarget(e.target);
      if (el) {
        this.tooltipPinned = false;
        showTip(el);
      } else if (this.tooltipTarget && !this.tooltipPinned) {
        hideTip();
      }
    });

    document.addEventListener('pointerout', (e) => {
      if (e.pointerType === 'touch') return;
      if (!this.tooltipTarget || this.tooltipPinned) return;
      const nextEl = findTipTarget(e.relatedTarget);
      if (!nextEl) {
        hideTip();
      } else if (nextEl !== this.tooltipTarget) {
        showTip(nextEl);
      }
    });

    document.addEventListener('focusin', (e) => {
      const el = findTipTarget(e.target);
      if (el) showTip(el);
    });

    document.addEventListener('focusout', () => {
      hideTip(true);
    });

    // Touch / Quest 2 click support for any info dot (capture phase so tapping (i) won't toggle parent card/checkbox!)
    document.addEventListener(
      'click',
      (e) => {
        const dot = e.target instanceof Element ? e.target.closest('.tip-dot') : null;
        const target = dot ? findTipTarget(dot) : null;
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          if (this.tooltipPinned && this.tooltipTarget === target) {
            hideTip(true);
          } else {
            this.tooltipPinned = true;
            showTip(target);
          }
          return;
        }
        if (this.tooltipPinned) {
          hideTip(true);
        }
      },
      true
    );

    window.addEventListener('scroll', () => hideTip(true), true);
    window.addEventListener('resize', () => hideTip(true));
  }

  private initHudDrawer(): void {
    const cancelClose = () => {
      if (this.hudDrawerCloseTimer !== null) {
        window.clearTimeout(this.hudDrawerCloseTimer);
        this.hudDrawerCloseTimer = null;
      }
    };

    const setOpen = (open: boolean) => {
      this.hudDrawerOpen = open;
      const show = open || this.settings.hudDrawerPinned;
      this.hudDrawerBody.classList.toggle('hidden', !show);
      this.hudOverlay.classList.toggle('open', show);
      this.btnHudDrawer.setAttribute('aria-expanded', String(show));
      this.btnHudPin.classList.toggle('hidden', !show);
      this.btnHudPin.classList.toggle('pinned', this.settings.hudDrawerPinned);
      this.btnHudPin.setAttribute('aria-pressed', String(this.settings.hudDrawerPinned));
      if (show) this.hudMiniMap.refreshSize();
    };

    this.hudOverlay.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      cancelClose();
      setOpen(true);
    });

    this.hudOverlay.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch' || this.settings.hudDrawerPinned) return;
      if (document.activeElement && this.hudDrawerBody.contains(document.activeElement)) return;
      cancelClose();
      this.hudDrawerCloseTimer = window.setTimeout(() => {
        if (this.settings.hudDrawerPinned) return;
        if (document.activeElement && this.hudDrawerBody.contains(document.activeElement)) return;
        setOpen(false);
      }, 240);
    });

    this.btnHudDrawer.addEventListener('click', (e) => {
      e.stopPropagation();
      cancelClose();
      if (this.settings.hudDrawerPinned) {
        this.settings.hudDrawerPinned = false;
        this.saveSettings();
        setOpen(false);
      } else {
        this.settings.hudDrawerPinned = true;
        this.saveSettings();
        setOpen(true);
      }
    });

    this.btnHudPin.addEventListener('click', (e) => {
      e.stopPropagation();
      cancelClose();
      this.settings.hudDrawerPinned = !this.settings.hudDrawerPinned;
      this.saveSettings();
      setOpen(this.settings.hudDrawerPinned);
    });

    document.addEventListener('pointerdown', (e) => {
      if (!this.hudDrawerOpen || this.settings.hudDrawerPinned) return;
      if (e.target instanceof Node && this.hudOverlay.contains(e.target)) return;
      setOpen(false);
    });

    setOpen(this.settings.hudDrawerPinned);
  }

  private initCogMenu(): void {
    const cancelClose = () => {
      if (this.cogCloseTimer !== null) {
        window.clearTimeout(this.cogCloseTimer);
        this.cogCloseTimer = null;
      }
    };

    const openCog = (pin = false) => {
      cancelClose();
      if (pin) this.cogPinned = true;
      this.hideTooltip();
      this.cogPopover.classList.remove('hidden');
      this.cogMenuWrap.classList.add('open');
      this.topbarActions.classList.add('cog-open');
      this.btnCogMenu.setAttribute('aria-expanded', 'true');
    };

    this.cogMenuWrap.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      openCog(false);
    });

    this.cogMenuWrap.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch' || this.cogPinned) return;
      cancelClose();
      this.cogCloseTimer = window.setTimeout(() => {
        if (!this.cogPinned) this.closeCogMenu();
      }, 220);
    });

    this.btnCogMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.cogPinned && !this.cogPopover.classList.contains('hidden')) {
        this.closeCogMenu();
      } else {
        openCog(true);
      }
    });

    // Clicking anywhere outside the Cog popover closes it cleanly
    document.addEventListener('pointerdown', (e) => {
      if (this.cogPopover.classList.contains('hidden')) return;
      if (e.target instanceof Node && this.cogMenuWrap.contains(e.target)) return;
      this.closeCogMenu();
    });
  }

  private closeCogMenu(): void {
    if (this.cogCloseTimer !== null) {
      window.clearTimeout(this.cogCloseTimer);
      this.cogCloseTimer = null;
    }
    this.cogPinned = false;
    this.cogPopover.classList.add('hidden');
    this.cogMenuWrap.classList.remove('open');
    this.topbarActions.classList.remove('cog-open');
    this.btnCogMenu.setAttribute('aria-expanded', 'false');
  }

  private setHide2dHud(hide: boolean): void {
    this.settings.hide2dHud = hide;
    this.chkHide2dHud.checked = hide;
    this.saveSettings();
    this.applyHudVisibility();
  }

  private isSupermanActive(): boolean {
    return this.settings.flightMode === 'arms_out' && this.settings.hideAircraft;
  }

  private async exitVrToScreen(): Promise<void> {
    if (this.exitingVr) return;
    const session = this.renderer.xr.getSession();
    if (!session) return;
    this.exitingVr = true;
    try {
      await session.end();
    } finally {
      this.exitingVr = false;
    }
  }

  private setPlaceLabelsEnabled(enabled: boolean): void {
    this.settings.enablePlaceLabels = enabled;
    this.chkCogPlaceLabels.checked = enabled;
    this.placeLabels.setEnabled(!this.pureMapView && enabled);
    this.saveSettings();
  }

  private setAnimatedWaterEnabled(enabled: boolean): void {
    this.settings.enableAnimatedWater = enabled;
    this.chkCogAnimatedWater.checked = enabled;
    this.world.setAnimatedWaterEnabled(enabled);
    this.saveSettings();
  }

  private setPureMapView(enabled: boolean): void {
    this.pureMapView = enabled;
    this.chkPureMap.checked = enabled;
    this.aircraftRig?.setAircraftVisible(!enabled && !this.settings.hideAircraft);
    this.airTraffic.setEnabled(!enabled && this.settings.enableAirTraffic);
    this.landmarkPins.setVisible(!enabled);
    this.placeLabels.setEnabled(!enabled && this.settings.enablePlaceLabels);
    if (enabled) {
      this.guideCard.classList.add('hidden');
      this.skyCourse.setEnabled(false);
      this.specialOps.setVisibility(false, false);
      this.world.setProceduralRunwayVisible(false);
    } else {
      this.syncScenarioWorldObjects();
    }
    this.applyHudVisibility();
  }

  private setHideAircraft(hide: boolean): void {
    this.settings.hideAircraft = hide;
    if (!hide && this.settings.flightMode === 'arms_out' && !this.renderer.xr.isPresenting) {
      this.returnToSupermanOnHide = true;
      this.settings.flightMode = 'cockpit_forgiving';
      this.physics.setAircraftAndMode(AIRCRAFT_CONFIGS[this.settings.aircraftId], this.settings.flightMode);
    } else if (hide && this.returnToSupermanOnHide) {
      this.returnToSupermanOnHide = false;
      this.settings.flightMode = 'arms_out';
      this.physics.setAircraftAndMode(AIRCRAFT_CONFIGS[this.settings.aircraftId], this.settings.flightMode);
    }
    this.chkHideAircraft.checked = hide;
    if (hide) {
      this.scenicCamMode = 'cockpit';
      this.interactor.setScenicCamMode('cockpit');
    }
    this.aircraftRig?.setAircraftVisible(!this.pureMapView && !hide);
    this.interactor.setHideAircraft(hide);
    this.syncScenicCamButtonState();
    this.syncUiFromSettings();
    this.updateModeHudLabels();
    this.saveSettings();
  }

  private applyHudVisibility(): void {
    const inFlightUi = this.simRunning && this.menuModal.classList.contains('hidden');
    if (!inFlightUi) return;
    const hide = this.settings.hide2dHud || this.pureMapView;
    this.hudOverlay.classList.toggle('hidden', hide);
    const showBody = !hide && (this.hudDrawerOpen || this.settings.hudDrawerPinned);
    this.hudDrawerBody.classList.toggle('hidden', !showBody);
    this.hudOverlay.classList.toggle('open', showBody);
    this.btnHudPin.classList.toggle('hidden', !showBody);
    this.btnHudPin.classList.toggle('pinned', this.settings.hudDrawerPinned);
    this.btnHudPin.setAttribute('aria-pressed', String(this.settings.hudDrawerPinned));
    this.vrQuickPalette.setVisible(false);
    this.interactor.setVrPaletteOpen(false);
    this.vrPinPlantMode = false;
    this.interactor.setVrPinPlantMode(false);
    if (this.settings.hideAircraft || this.pureMapView) {
      this.scenicCamMode = 'cockpit';
      this.interactor.setScenicCamMode('cockpit');
      this.aircraftRig?.setExternalCameraView(false);
    }
    this.syncScenicCamButtonState();
    this.topbarActions.classList.toggle('clean-mode', hide);
    if (hide) {
      this.cockpitTooltip.classList.add('hidden');
      if (!this.fallbackBannerText) {
        this.eventBanner.classList.add('hidden');
      }
    }
  }

  private hideTooltip(): void {
    this.tooltipPinned = false;
    this.tooltipTarget = null;
    this.skyTooltip.classList.remove('visible');
    this.skyTooltip.classList.add('hidden');
  }

  private openApiKeyGuide(): void {
    this.hideTooltip();
    this.apiKeyModal.classList.remove('hidden');
  }

  private closeApiKeyGuide(): void {
    this.hideTooltip();
    this.apiKeyModal.classList.add('hidden');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private buildHotasModalUi(): void {
    if (this.hotasUiBuilt) return;
    this.hotasUiBuilt = true;

    const axisLabels: Record<HotasAxisRole, string> = {
      pitch: 'Pitch',
      roll: 'Roll',
      yaw: 'Yaw / Rudder',
      throttle: 'Throttle',
      lookX: 'Camera Look X',
      lookY: 'Camera Look Y'
    };
    const btnLabels: Record<HotasButtonAction, string> = {
      waterDrop: '💧 Water Drop (Hold)',
      gear: '🛞 Landing Gear',
      flapsDown: '📐 Flaps +',
      flapsUp: '📐 Flaps −',
      airbrake: '🛑 Airbrake',
      autopilot: '🗺️ Autopilot Pause',
      whale: '🐋 Whale / Jump',
      marvin: '🤖 Marvin Chat',
      centerView: '🔄 Center View'
    };

    this.hotasAxesList.innerHTML = '';
    for (const role of HOTAS_AXIS_ROLES) {
      const row = document.createElement('div');
      row.className = 'hotas-axis-row';

      const lbl = document.createElement('span');
      lbl.className = 'hotas-row-label';
      lbl.textContent = axisLabels[role];

      const track = document.createElement('div');
      track.className = 'hotas-bar-track';
      if (role !== 'throttle') {
        const ctr = document.createElement('div');
        ctr.className = 'hotas-bar-center';
        track.appendChild(ctr);
      }
      const fill = document.createElement('div');
      fill.className = 'hotas-bar-fill';
      track.appendChild(fill);

      const tag = document.createElement('span');
      tag.className = 'hotas-bind-tag';
      tag.textContent = 'Unbound';

      const invLabel = document.createElement('label');
      invLabel.className = 'hotas-invert-chk';
      const inv = document.createElement('input');
      inv.type = 'checkbox';
      inv.addEventListener('change', () => {
        this.interactor.hotas.setAxisInvert(role, inv.checked);
      });
      const invTxt = document.createElement('span');
      invTxt.textContent = 'Inv';
      invLabel.append(inv, invTxt);

      const bindBtn = document.createElement('button');
      bindBtn.type = 'button';
      bindBtn.className = 'btn-mini';
      bindBtn.textContent = 'Bind';
      bindBtn.addEventListener('click', () => {
        const snap = this.interactor.hotas.getLiveUiSnapshot();
        if (snap.capturingAxis === role) {
          this.interactor.hotas.cancelCapture();
        } else {
          this.interactor.hotas.startCaptureAxis(role);
        }
        this.updateHotasModalUi(true);
      });

      const clrBtn = document.createElement('button');
      clrBtn.type = 'button';
      clrBtn.className = 'btn-mini';
      clrBtn.textContent = '✕';
      clrBtn.title = 'Clear binding';
      clrBtn.addEventListener('click', () => {
        this.interactor.hotas.clearAxis(role);
        this.updateHotasModalUi(true);
      });

      row.append(lbl, track, tag, invLabel, bindBtn, clrBtn);
      this.hotasAxesList.appendChild(row);
      this.hotasAxisEls.set(role, { row, fill, tag, inv, bindBtn });
    }

    this.hotasButtonsList.innerHTML = '';
    for (const action of HOTAS_BUTTON_ACTIONS) {
      const row = document.createElement('div');
      row.className = 'hotas-btn-row';

      const led = document.createElement('span');
      led.className = 'hotas-led';

      const lbl = document.createElement('span');
      lbl.className = 'hotas-row-label';
      lbl.textContent = btnLabels[action];

      const tag = document.createElement('span');
      tag.className = 'hotas-bind-tag';
      tag.textContent = 'Unbound';

      const bindBtn = document.createElement('button');
      bindBtn.type = 'button';
      bindBtn.className = 'btn-mini';
      bindBtn.textContent = 'Bind';
      bindBtn.addEventListener('click', () => {
        const snap = this.interactor.hotas.getLiveUiSnapshot();
        if (snap.capturingButton === action) {
          this.interactor.hotas.cancelCapture();
        } else {
          this.interactor.hotas.startCaptureButton(action);
        }
        this.updateHotasModalUi(true);
      });

      const clrBtn = document.createElement('button');
      clrBtn.type = 'button';
      clrBtn.className = 'btn-mini';
      clrBtn.textContent = '✕';
      clrBtn.title = 'Clear binding';
      clrBtn.addEventListener('click', () => {
        this.interactor.hotas.clearButton(action);
        this.updateHotasModalUi(true);
      });

      row.append(led, lbl, tag, bindBtn, clrBtn);
      this.hotasButtonsList.appendChild(row);
      this.hotasBtnEls.set(action, { row, led, tag, bindBtn });
    }
  }

  private openHotasModal(): void {
    this.hideTooltip();
    this.buildHotasModalUi();
    this.interactor.hotasUiPaused = true;
    this.interactor.clearTransientInputs();
    this.hotasModal.classList.remove('hidden');
    this.interactor.hotas.poll();
    this.updateHotasModalUi(true);
  }

  private closeHotasModal(): void {
    this.interactor.hotas.cancelCapture();
    this.interactor.hotasUiPaused = false;
    this.hotasModal.classList.add('hidden');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private syncHotasBadges(devices: HotasDeviceInfo[]): void {
    const count = devices.length;
    this.hudHotasBadge.classList.toggle('hidden', count === 0);
    this.btnHotasMenu.classList.toggle('hotas-connected-pill', count > 0);
    this.btnHotasCog.classList.toggle('hotas-connected-pill', count > 0);
    this.btnHotasMenu.textContent = count > 0 ? `🎮 HOTAS (${count})` : '🎮 HOTAS';
    this.btnHotasCog.textContent = count > 0 ? `🎮 HOTAS (${count} Connected)` : '🎮 HOTAS Setup';
    this.hudHotasBadge.textContent = count > 1 ? `🎮 HOTAS ×${count}` : '🎮 HOTAS';
  }

  private updateHotasModalUi(force = false): void {
    const now = performance.now();
    if (!force && now - this.hotasUiLastUpdate < 45) return;
    this.hotasUiLastUpdate = now;

    const snap = this.interactor.hotas.getLiveUiSnapshot();
    this.syncHotasBadges(snap.devices);

    if (snap.devices.length === 0) {
      this.hotasDevicesBox.textContent =
        'No controller detected yet. Plug in a USB/Bluetooth HOTAS or gamepad and move any stick or press a button to wake it up.';
    } else {
      this.hotasDevicesBox.innerHTML = '';
      for (const dev of snap.devices) {
        const pill = document.createElement('span');
        pill.className = 'hotas-device-pill';
        const roleIcon =
          dev.roleHint === 'throttle' ? '🎚️' : dev.roleHint === 'rudder' ? '🦶' : dev.roleHint === 'gamepad' ? '🎮' : '🕹️';
        const nameTxt = document.createElement('span');
        nameTxt.textContent = `${roleIcon} ${dev.id}`;
        const meta = document.createElement('span');
        meta.className = 'hotas-device-meta';
        meta.textContent = `${dev.numAxes} ax · ${dev.numButtons} btn`;
        pill.append(nameTxt, meta);
        this.hotasDevicesBox.appendChild(pill);
      }
    }

    const dzPct = Math.round(snap.config.deadzone * 100);
    if (document.activeElement !== this.hotasDeadzoneSlider) {
      this.hotasDeadzoneSlider.value = String(dzPct);
    }
    this.hotasDeadzoneVal.textContent = `${dzPct}%`;
    this.hotasPovHat.checked = snap.config.enablePovHat;

    const multi = snap.devices.length > 1;
    const devLabel = (key: string): string => {
      if (!multi) return '';
      const idx = snap.devices.findIndex((d) => d.deviceKey === key);
      return idx >= 0 ? `D${idx + 1}·` : '?·';
    };

    for (const role of HOTAS_AXIS_ROLES) {
      const els = this.hotasAxisEls.get(role);
      if (!els) continue;
      const binding = snap.config.axes[role];
      const capturing = snap.capturingAxis === role;
      els.row.classList.toggle('hotas-capturing', capturing);
      els.bindBtn.textContent = capturing ? 'Cancel' : 'Bind';
      els.tag.textContent = capturing
        ? 'Move axis…'
        : binding
        ? `${devLabel(binding.deviceKey)}Ax ${binding.axisIndex}`
        : 'Unbound';
      els.inv.checked = Boolean(binding?.invert);
      els.inv.disabled = !binding;

      const v = snap.axisValues[role];
      if (role === 'throttle') {
        els.fill.style.left = '0%';
        els.fill.style.width = v !== null ? `${(v * 100).toFixed(1)}%` : '0%';
      } else if (v === null) {
        els.fill.style.left = '50%';
        els.fill.style.width = '0%';
      } else if (v >= 0) {
        els.fill.style.left = '50%';
        els.fill.style.width = `${(v * 50).toFixed(1)}%`;
      } else {
        const w = -v * 50;
        els.fill.style.left = `${(50 - w).toFixed(1)}%`;
        els.fill.style.width = `${w.toFixed(1)}%`;
      }
    }

    for (const action of HOTAS_BUTTON_ACTIONS) {
      const els = this.hotasBtnEls.get(action);
      if (!els) continue;
      const binding = snap.config.buttons[action];
      const capturing = snap.capturingButton === action;
      els.row.classList.toggle('hotas-capturing', capturing);
      els.bindBtn.textContent = capturing ? 'Cancel' : 'Bind';
      els.tag.textContent = capturing
        ? 'Press btn…'
        : binding
        ? `${devLabel(binding.deviceKey)}Btn ${binding.buttonIndex}`
        : 'Unbound';
      els.led.classList.toggle('on', snap.buttonPressed[action]);
    }

    if (snap.capturingAxis) {
      this.hotasFooterStatus.innerHTML = '🟡 <strong>Waiting for axis movement…</strong> Move any stick, throttle, or pedal (or press <strong>Esc</strong> to cancel).';
    } else if (snap.capturingButton) {
      this.hotasFooterStatus.innerHTML = '🟡 <strong>Waiting for button press…</strong> Press any controller button (or press <strong>Esc</strong> to cancel).';
    } else {
      this.hotasFooterStatus.innerHTML = 'Settings save automatically to this browser. Click <strong>Bind</strong>, then move an axis or press a button.';
    }
  }

  private openHelp(): void {
    this.hideTooltip();
    this.closeCogMenu();
    this.interactor.clearTransientInputs();
    if (this.menuModal.classList.contains('hidden')) {
      this.audio.setPaused(true);
    }
    this.helpModal.classList.remove('hidden');
  }

  private closeHelp(): void {
    this.hideTooltip();
    this.helpModal.classList.add('hidden');
    this.interactor.clearTransientInputs();
    if (this.simRunning && this.menuModal.classList.contains('hidden')) {
      this.audio.setPaused(false);
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private openMenu(): void {
    this.hideTooltip();
    this.closeCogMenu();
    this.helpModal.classList.add('hidden');
    this.audio.setPaused(true);
    this.interactor.clearTransientInputs();
    this.menuModal.classList.remove('hidden');
    this.hudOverlay.classList.add('hidden');
    this.topbarActions.classList.add('hidden');
    this.topbarActions.classList.remove('clean-mode');
    this.eventBanner.classList.add('hidden');
  }

  private closeMenu(): void {
    this.hideTooltip();
    this.closeCogMenu();
    this.audio.setPaused(false);
    this.interactor.clearTransientInputs();
    this.menuModal.classList.add('hidden');
    this.topbarActions.classList.remove('hidden');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.interactor.resetDesktopMouseArms();
    this.updateModeHudLabels();
    this.applyHudVisibility();
  }

  private updateModeHudLabels(): void {
    const cfg = AIRCRAFT_CONFIGS[this.settings.aircraftId];
    const superman = this.isSupermanActive();
    this.hudAircraftName.textContent = superman ? 'NO PLANE' : cfg.shortName;

    const modeLabel = superman
      ? 'SUPERMAN'
      : this.settings.flightMode === 'arms_out'
      ? 'ARMS-OUT'
      : this.settings.flightMode === 'cockpit_strict'
      ? 'STRICT'
      : 'FORGIVING';
    this.hudModeBadge.textContent = modeLabel;
    this.armsHudPanel.classList.toggle('hidden', this.settings.flightMode !== 'arms_out');
    if (superman) {
      this.armsHudTitle.textContent = 'HOVERING · 0 km/h';
      this.armsHudPanel.dataset.tip =
        'VR: Hands touching together in front = 1000 km/h · Trigger = 2000 km/h · Apart / sides = Float · Arms wide = Eagle glide (up to 500 km/h) · Right A = Pure Map · Right B = Exit VR · Left X = Toggle plane. Desktop: Float default (A/D turn, Q/E strafe, W/S drift, R/F up/down) · Hold Shift = 1000 km/h · Ctrl+Shift (or Shift+Space) = 2000 km/h · B = Cruise lock.';
    } else {
      this.armsHudTitle.textContent = 'ARMS-OUT';
      this.armsHudPanel.dataset.tip =
        'VR: Spread arms wide & bank (up to 500 km/h on props, faster on F/A-18)! Hum or roar "vrrrroooom!" into mic for thrust, pull Trigger to boost. Desktop: Move mouse or WASD to tilt arms, hold Space/Shift for boost.';
    }

    const helpBtn = document.getElementById('btn-help-hud');
    if (helpBtn) {
      if (superman) {
        helpBtn.dataset.tip =
          'Controls Guide (Key H) · Superman: Float default · Shift = 1000 km/h · Ctrl+Shift (or Shift+Space) = 2000 km/h · B = Cruise lock · A/D Turn · R/F Up/Down · X Plane';
      } else if (this.settings.flightMode === 'arms_out') {
        helpBtn.dataset.tip =
          'Controls Guide (Key H) · Arms-Out: Tilt mouse/WASD like wings · Space boost · Enable Mic for engine noise · +/- Seat';
      } else if (this.settings.flightMode === 'cockpit_strict') {
        helpBtn.dataset.tip =
          'Controls Guide (Key H) · Strict: WASD Pitch/Roll · Q/E Rudder · R/F Throttle · M/V/I Start · 1-4 Views · Click/Drag 3D Controls';
      } else {
        helpBtn.dataset.tip =
          'Controls Guide (Key H) · Forgiving: WASD Pitch/Roll · Q/E Rudder · R/F Throttle · 1-4 Views · Click/Drag Any 3D Control';
      }
    }
  }

  private rebuildAircraft(): void {
    if (this.aircraftRig) {
      this.aircraftRig.root.remove(this.interactor.xrRig);
      // Detach reusable VR cards BEFORE disposing the old aircraft so their geometries/textures stay alive!
      this.aircraftRig.root.remove(this.vrPlaque.root);
      this.aircraftRig.root.remove(this.vrGuideCard.root);
      this.aircraftRig.root.remove(this.vrQuickPalette.root);
      this.scene.remove(this.aircraftRig.root);
      this.aircraftRig.dispose();
    }

    const cfg = AIRCRAFT_CONFIGS[this.settings.aircraftId];
    this.aircraftRig = buildAircraftRig(cfg);
    this.aircraftRig.setEnvironmentMap(this.world.getSkyEnvMap());
    const loadSeq = ++this.glbLoadSeq;
    if (this.customGlbModel) {
      this.aircraftRig.setCustomExteriorModel(this.customGlbModel, 'custom_upload');
    } else if (this.settings.aircraftModelStyle === 'glb' && hasBuiltInAircraftGlb(cfg.id)) {
      const rigRef = this.aircraftRig;
      void loadBuiltInAircraftGlb(cfg.id)
        .then((glbGroup) => {
          if (loadSeq !== this.glbLoadSeq || this.aircraftRig !== rigRef || this.customGlbModel) {
            return;
          }
          rigRef.setCustomExteriorModel(glbGroup, 'flightgear_glb');
          rigRef.setEnvironmentMap(this.world.getSkyEnvMap());
        })
        .catch((err) => {
          console.warn('Built-in GLB load failed, keeping sculpted PBR:', err);
        });
    }
    this.aircraftRig.setAircraftVisible(!this.settings.hideAircraft);
    this.aircraftRig.setExternalCameraView(this.scenicCamMode !== 'cockpit');
    this.scene.add(this.aircraftRig.root);

    // Mount XR camera & controllers inside the aircraft cockpit seat!
    this.interactor.setSeatOffset(cfg.eyeOffset, this.settings.flightMode);
    this.interactor.setInteractiveControls([
      ...this.aircraftRig.controls,
      ...this.vrPlaque.controls,
      ...this.vrGuideCard.controls
    ]);
    this.aircraftRig.root.add(this.interactor.xrRig);

    // Mount VR Info Panel, Guide Card & Quick Palette on aircraft root
    this.positionVrOverheadCards(cfg);
    this.aircraftRig.root.add(this.vrPlaque.root);
    this.aircraftRig.root.add(this.vrGuideCard.root);
    this.aircraftRig.root.add(this.vrQuickPalette.root);

    this.physics.setAircraftAndMode(cfg, this.settings.flightMode);
    this.audio.configureAircraft(cfg);
    this.updateModeHudLabels();
    if (this.simRunning && cfg.id === 'heart_of_gold') {
      this.triggerMarvinChat('launch', false);
    }
  }

  private disposeCustomGlb(): void {
    if (!this.customGlbModel) return;
    this.customGlbModel.parent?.remove(this.customGlbModel);
    this.customGlbModel.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.customGlbModel = null;
    this.customGlbName = '';
  }

  private getSelectedCoords(): {
    lat: number;
    lon: number;
    baseElevationM: number;
    startAltM: number;
    headingDeg: number;
  } {
    if (this.settings.launchScenario === 'pathway') {
      const pw = getPathwayById(this.settings.pathwayId);
      const p0 = pw.waypoints[0];
      const p1 = pw.waypoints[1] || p0;
      const dLon = THREE.MathUtils.degToRad(p1.lon - p0.lon);
      const lat1 = THREE.MathUtils.degToRad(p0.lat);
      const lat2 = THREE.MathUtils.degToRad(p1.lat);
      const hdg =
        (THREE.MathUtils.radToDeg(
          Math.atan2(
            Math.sin(dLon) * Math.cos(lat2),
            Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
          )
        ) +
          360) %
        360;
      return {
        lat: p0.lat,
        lon: p0.lon,
        baseElevationM: p0.elevM,
        startAltM: p0.aglM ?? pw.defaultAglM,
        headingDeg: hdg
      };
    }
    if (this.settings.locationId === 'custom') {
      return {
        lat: this.settings.customLat,
        lon: this.settings.customLon,
        baseElevationM: this.settings.customBaseElevM ?? 0,
        startAltM: Math.max(80, this.settings.customAltM),
        headingDeg: 0
      };
    }
    const preset = LOCATION_PRESETS[this.settings.locationId] || LOCATION_PRESETS.sydney;
    return {
      lat: preset.lat,
      lon: preset.lon,
      baseElevationM: preset.baseElevationM,
      startAltM: preset.startAltM,
      headingDeg: preset.headingDeg
    };
  }

  private fireCarrierCatapult(): void {
    if (!this.lastOpsStatus?.onCatapult) return;
    if (!this.physics.state.engineRunning) {
      this.controls.masterSwitch = true;
      this.controls.avionicsSwitch = true;
      this.physics.state.engineRunning = true;
      this.physics.state.engineRpmNorm = 1.05;
    }
    this.controls.parkingBrake = false;
    this.controls.throttle = 1.0;
    this.specialOps.triggerCatapult();
  }

  private getCityDisplayName(): string {
    if (this.settings.celestialBody !== 'earth') {
      return (
        LOCATION_PRESETS[this.settings.locationId]?.name ||
        PLANET_CONFIGS[this.settings.celestialBody].label
      );
    }
    const usingRealWorld =
      this.world.isUsingGoogleTiles || (!this.simRunning && Boolean(this.getEffectiveGoogleApiKey()));
    if (!usingRealWorld) return 'Bayshore';
    return LOCATION_PRESETS[this.settings.locationId]?.atcName || 'Regional';
  }

  private loadSelectedWorld(previewOnly = false): void {
    const coords = this.getSelectedCoords();
    const preset = LOCATION_PRESETS[this.settings.locationId];
    const isAustralia = Boolean(preset?.isAustralia);
    const isUk = Boolean(preset?.isUk);
    const apiKeyToUse = previewOnly ? '' : this.getEffectiveGoogleApiKey();
    this.audio.setLocationContext(this.settings.locationId, isAustralia, isUk);

    const syncLocationManagers = (isGoogle: boolean) => {
      const locConfig = {
        locationId: this.settings.locationId,
        locationName: preset?.name,
        startAltM: coords.startAltM,
        isAustralia,
        isUk,
        isGoogleTiles: isGoogle,
        originLat: coords.lat,
        originLon: coords.lon,
        baseElevationM: coords.baseElevationM
      };
      this.skyCourse.buildForLocation(locConfig);
      this.bushfire.configureForLocation({
        isGoogleTiles: isGoogle,
        originLat: coords.lat,
        originLon: coords.lon,
        baseElevationM: coords.baseElevationM,
        getProceduralHeight: (x, z) => this.world.proceduralTerrainHeight(x, z, false)
      });
      this.specialOps.configureForLocation(locConfig);
      this.airTraffic.configureForLocation(locConfig);
      this.airTraffic.setEnabled(this.settings.enableAirTraffic);
      this.placeLabels.setCustomSceneLabels(this.world.getCustomSceneLabels());
      this.syncScenarioWorldObjects();
    };

    const isEarth = this.settings.celestialBody === 'earth';
    this.world.loadWorld({
      googleMapsApiKey: isEarth ? apiKeyToUse : '',
      celestialBody: this.settings.celestialBody,
      cesiumIonToken: this.settings.cesiumIonToken,
      lat: coords.lat,
      lon: coords.lon,
      baseElevationM: coords.baseElevationM,
      tilesQuality: this.settings.tilesQuality,
      onStatus: (msg, isGoogle) => {
        if (!isEarth) {
          this.menuStatus.textContent = '';
          this.menuStatus.classList.add('hidden');
          const pCfg = PLANET_CONFIGS[this.settings.celestialBody];
          this.hudSceneryBadge.textContent = `${pCfg.emoji} ${pCfg.shortLabel.toUpperCase()} · NASA DEM`;
          syncLocationManagers(false);
          return;
        }
        // Keep Hangar compact: hide routine "active" messages; only surface error/fallback notices!
        if (previewOnly || isGoogle) {
          this.menuStatus.textContent = '';
          this.menuStatus.classList.add('hidden');
        } else {
          this.menuStatus.textContent = msg;
          this.menuStatus.classList.toggle('hidden', !msg);
        }
        this.hudSceneryBadge.textContent = isGoogle ? 'GOOGLE 3D MAPS' : 'PROCEDURAL BAY';
      },
      onFallbackToProcedural: (reason, isQuotaLimit) => {
        this.hudSceneryBadge.textContent = isQuotaLimit ? 'BAY FALLBACK (QUOTA)' : 'PROCEDURAL BAY';
        this.menuStatus.textContent = reason;
        this.menuStatus.classList.remove('hidden');
        this.fallbackBannerText = isQuotaLimit
          ? 'Google 3D Maps temporarily rate-limited (~60s) · Built-in 3D Coastal Bay active'
          : 'Google 3D Maps unavailable · Switched to Built-in 3D Coastal Bay';
        this.fallbackBannerTimer = 8.0;
        // Re-align Sky-Rings, USS Fszoom Carrier, Bush Strip, Air Traffic, Labels & spawn altitude cleanly for Procedural Bay!
        syncLocationManagers(false);
        this.placeLabels.setCustomSceneLabels(this.world.getCustomSceneLabels());
        if (this.simRunning) {
          this.resetFlight();
        }
      },
      onDebugLog: (ev, data) => sendVrLog(ev, data)
    });

    syncLocationManagers(this.world.isUsingGoogleTiles);
  }

  private populatePathwaySelects(): void {
    const customList = loadCustomPathways();
    const fill = (el: HTMLSelectElement) => {
      el.innerHTML = '';
      if (customList.length > 0) {
        const og = document.createElement('optgroup');
        og.label = '⭐ My Saved Pathways';
        for (const pw of customList) {
          const opt = document.createElement('option');
          opt.value = pw.id;
          opt.textContent = `${pw.name} (${computePathwayDistanceKm(pw.waypoints)} km)`;
          og.appendChild(opt);
        }
        el.appendChild(og);
      }
      for (const grp of PATHWAY_GROUPS) {
        const og = document.createElement('optgroup');
        og.label = grp;
        for (const pw of FAMOUS_PATHWAYS.filter((p) => p.group === grp)) {
          const opt = document.createElement('option');
          opt.value = pw.id;
          opt.textContent = `${pw.name} (${pw.country})`;
          og.appendChild(opt);
        }
        el.appendChild(og);
      }
      const exists =
        customList.some((p) => p.id === this.settings.pathwayId) ||
        FAMOUS_PATHWAYS.some((p) => p.id === this.settings.pathwayId);
      if (!exists) {
        this.settings.pathwayId = FAMOUS_PATHWAYS[0].id;
      }
      el.value = this.settings.pathwayId;
    };
    fill(this.selectPathway);
    fill(this.hudSelectPathway);
  }

  private setPwStopStatus(msg: string, isError = false): void {
    this.pwStopStatus.textContent = msg;
    this.pwStopStatus.classList.toggle('error', isError);
  }

  private resetDraftPathway(): void {
    this.editingPathwayId = null;
    this.draftWaypoints = [];
    this.inputPwName.value = '';
    this.inputPwSpeed.value = '180';
    this.inputPwAgl.value = '180';
    this.inputPwStopQuery.value = '';
    this.setPwStopStatus('');
    this.renderDraftStops();
  }

  private openPathwayBuilder(editId?: string): void {
    this.interactor.clearTransientInputs();
    this.pathwayBuilderModal.classList.remove('hidden');
    this.renderSavedPathwaysList();

    const syncMapAfterOpen = () => {
      this.pathwayMapPicker.refreshSize();
      if (this.draftWaypoints.length > 0) {
        this.pathwayMapPicker.setWaypoints(this.draftWaypoints, true);
      } else {
        const geo = this.getSelectedCoords();
        const live = this.simRunning ? this.getCurrentWorldLatLon() : { lat: geo.lat, lon: geo.lon };
        this.pathwayMapPicker.setView(live.lat, live.lon, 11);
        this.pathwayMapPicker.setWaypoints([], false);
      }
    };

    if (editId) {
      const target = loadCustomPathways().find((p) => p.id === editId);
      if (target) {
        this.editingPathwayId = target.id;
        this.draftWaypoints = target.waypoints.map((w) => ({ ...w }));
        this.inputPwName.value = target.name;
        this.inputPwSpeed.value = String(target.defaultSpeedKmh);
        this.inputPwAgl.value = String(target.defaultAglM);
        this.setPwStopStatus('');
        this.renderDraftStops();
        requestAnimationFrame(syncMapAfterOpen);
        return;
      }
    }

    const selectedPw = getPathwayById(this.settings.pathwayId);
    this.draftWaypoints = selectedPw.waypoints.map((w) => ({ ...w }));
    this.inputPwSpeed.value = String(selectedPw.defaultSpeedKmh);
    this.inputPwAgl.value = String(selectedPw.defaultAglM);
    if (selectedPw.isCustom) {
      this.editingPathwayId = selectedPw.id;
      this.inputPwName.value = selectedPw.name;
      this.setPwStopStatus(`Loaded "${selectedPw.name}" (${selectedPw.waypoints.length} stops) for editing.`);
    } else {
      this.editingPathwayId = null;
      this.inputPwName.value = `${selectedPw.name} (Custom)`;
      this.setPwStopStatus(
        `Loaded "${selectedPw.name}" (${selectedPw.waypoints.length} stops) — edit stops & Save as your own route!`
      );
    }
    this.renderDraftStops();
    requestAnimationFrame(syncMapAfterOpen);
  }

  private async addStopFromMap(lat: number, lon: number): Promise<void> {
    const wp: PathwayWaypoint = {
      lat: Math.round(lat * 100000) / 100000,
      lon: Math.round(lon * 100000) / 100000,
      elevM: 0,
      label: `Stop ${this.draftWaypoints.length + 1}`
    };
    this.draftWaypoints.push(wp);
    this.setPwStopStatus(`Added stop on map (${wp.lat.toFixed(4)}, ${wp.lon.toFixed(4)}) — fetching elevation…`);
    this.renderDraftStops();
    const elevM = await fetchTerrainElevationM(wp.lat, wp.lon);
    wp.elevM = elevM;
    this.setPwStopStatus(`Added ${wp.label} (${elevM} m elev).`);
    this.renderDraftStops();
  }

  private async moveStopFromMap(index: number, lat: number, lon: number): Promise<void> {
    const wp = this.draftWaypoints[index];
    if (!wp) return;
    wp.lat = Math.round(lat * 100000) / 100000;
    wp.lon = Math.round(lon * 100000) / 100000;
    this.renderDraftStops();
    const elevM = await fetchTerrainElevationM(wp.lat, wp.lon);
    wp.elevM = elevM;
    this.setPwStopStatus(`Moved ${wp.label || `Stop ${index + 1}`} (${elevM} m elev).`);
    this.renderDraftStops();
  }

  private closePathwayBuilder(): void {
    this.pathwayBuilderModal.classList.add('hidden');
    this.populatePathwaySelects();
    this.syncScenarioUi();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private async addStopFromQuery(): Promise<void> {
    const raw = this.inputPwStopQuery.value.trim();
    if (!raw) {
      this.setPwStopStatus('Enter a place name, address, or "lat, lng".', true);
      return;
    }

    this.btnPwAddStop.disabled = true;
    this.setPwStopStatus(`Looking up "${raw}"…`);
    try {
      const parsedCoord = parseCoordinateString(raw);
      if (parsedCoord) {
        const elevM = await fetchTerrainElevationM(parsedCoord.lat, parsedCoord.lon);
        this.draftWaypoints.push({
          lat: parsedCoord.lat,
          lon: parsedCoord.lon,
          elevM,
          label: formatCoordLabel(parsedCoord.lat, parsedCoord.lon)
        });
        this.inputPwStopQuery.value = '';
        this.setPwStopStatus(`Added coordinates (${elevM} m elev).`);
        this.renderDraftStops();
        return;
      }

      const resolved = await resolveDestination(raw);
      if (!resolved) {
        this.setPwStopStatus(`Could not find "${raw}". Try a nearby city or "lat, lng".`, true);
        return;
      }
      this.draftWaypoints.push({
        lat: resolved.lat,
        lon: resolved.lon,
        elevM: Math.max(0, Math.round(resolved.baseElevationM || 0)),
        label: resolved.name
      });
      this.inputPwStopQuery.value = '';
      this.setPwStopStatus(`Added ${resolved.name} (${Math.round(resolved.baseElevationM || 0)} m elev).`);
      this.renderDraftStops();
    } finally {
      this.btnPwAddStop.disabled = false;
    }
  }

  private async addStopFromCurrentPosition(): Promise<void> {
    const geo = this.getCurrentWorldLatLon();
    const sampled = this.world.sampleSurfaceAt(
      this.physics.state.position.x,
      this.physics.state.position.z
    );
    let elevM = sampled !== null ? Math.max(0, Math.round(geo.baseElevationM + sampled)) : Math.max(0, Math.round(geo.baseElevationM));
    if (elevM <= 0) {
      elevM = await fetchTerrainElevationM(geo.lat, geo.lon);
    }
    const idx = this.draftWaypoints.length + 1;
    this.draftWaypoints.push({
      lat: geo.lat,
      lon: geo.lon,
      elevM,
      label: `Stop ${idx} (${geo.lat.toFixed(2)}, ${geo.lon.toFixed(2)})`
    });
    this.setPwStopStatus(`Added current position (${elevM} m elev).`);
    this.renderDraftStops();
  }

  private renderDraftStops(): void {
    this.pwStopsList.innerHTML = '';
    const count = this.draftWaypoints.length;

    if (count === 0) {
      const empty = document.createElement('div');
      empty.className = 'pw-empty-hint';
      empty.textContent = 'No stops yet. Add a Start place/coordinate, optional waypoints, and an End stop.';
      this.pwStopsList.appendChild(empty);
      this.pwBuilderSummary.textContent = 'Add at least 2 stops (Start & End).';
      return;
    }

    const routeDefaultAgl = Math.round(Number(this.inputPwAgl.value) || 180);
    const updateSummaryText = () => {
      if (this.draftWaypoints.length < 2) {
        this.pwBuilderSummary.textContent = '1 stop added — add at least 1 more for the End stop.';
      } else {
        const km = computePathwayDistanceKm(this.draftWaypoints);
        const customCount = this.draftWaypoints.filter((w) => w.aglM !== undefined).length;
        const aglNote = customCount > 0 ? ` · ${customCount} custom height${customCount === 1 ? '' : 's'}` : '';
        this.pwBuilderSummary.textContent = `${this.draftWaypoints.length} stops · ${km} km total${aglNote}`;
      }
    };

    this.draftWaypoints.forEach((wp, i) => {
      const row = document.createElement('div');
      row.className = 'pw-stop-item';

      const badge = document.createElement('span');
      badge.className = `pw-role-badge${i === 0 ? ' start' : i === count - 1 ? ' end' : ''}`;
      badge.textContent = i === 0 ? 'START' : i === count - 1 ? 'END' : `WP ${i + 1}`;

      const main = document.createElement('div');
      main.className = 'pw-stop-main';

      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'pw-stop-label-input';
      labelInput.value = wp.label || '';
      labelInput.placeholder = i === 0 ? 'Start label' : i === count - 1 ? 'End label' : `Waypoint ${i + 1}`;
      labelInput.addEventListener('input', () => {
        wp.label = labelInput.value;
      });

      const coords = document.createElement('span');
      coords.className = 'pw-stop-coords';
      coords.textContent = `${wp.lat.toFixed(4)}, ${wp.lon.toFixed(4)} · ${Math.round(wp.elevM)} m`;

      main.appendChild(labelInput);
      main.appendChild(coords);

      // Optional per-waypoint height override (AGL meters)
      const aglWrap = document.createElement('div');
      aglWrap.className = `pw-stop-agl-wrap${wp.aglM !== undefined ? ' has-custom-agl' : ''}`;
      const aglInput = document.createElement('input');
      aglInput.type = 'number';
      aglInput.className = 'pw-stop-agl-input';
      aglInput.min = '20';
      aglInput.max = '5000';
      aglInput.step = '10';
      aglInput.placeholder = String(routeDefaultAgl);
      aglInput.value = wp.aglM !== undefined ? String(wp.aglM) : '';
      aglInput.ariaLabel = `Optional height AGL in meters for ${wp.label || `stop ${i + 1}`}`;
      aglInput.dataset.tip = `Optional height AGL (m) at this stop. Leave blank to inherit route default (${routeDefaultAgl} m).`;
      aglInput.addEventListener('input', () => {
        const raw = aglInput.value.trim();
        if (!raw) {
          delete wp.aglM;
          aglWrap.classList.remove('has-custom-agl');
        } else {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) {
            wp.aglM = Math.min(5000, Math.max(20, Math.round(parsed)));
            aglWrap.classList.add('has-custom-agl');
          }
        }
        updateSummaryText();
        this.pathwayMapPicker.setWaypoints(this.draftWaypoints, false);
      });
      const aglUnit = document.createElement('span');
      aglUnit.className = 'pw-stop-agl-unit';
      aglUnit.textContent = 'm';
      aglWrap.append(aglInput, aglUnit);

      const btns = document.createElement('div');
      btns.className = 'pw-item-btns';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'seat-step-btn';
      upBtn.textContent = '▲';
      upBtn.disabled = i === 0;
      upBtn.addEventListener('click', () => {
        const tmp = this.draftWaypoints[i - 1];
        this.draftWaypoints[i - 1] = this.draftWaypoints[i];
        this.draftWaypoints[i] = tmp;
        this.renderDraftStops();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'seat-step-btn';
      downBtn.textContent = '▼';
      downBtn.disabled = i === count - 1;
      downBtn.addEventListener('click', () => {
        const tmp = this.draftWaypoints[i + 1];
        this.draftWaypoints[i + 1] = this.draftWaypoints[i];
        this.draftWaypoints[i] = tmp;
        this.renderDraftStops();
      });

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'seat-step-btn';
      rmBtn.textContent = '✕';
      rmBtn.addEventListener('click', () => {
        this.draftWaypoints.splice(i, 1);
        this.renderDraftStops();
      });

      btns.appendChild(upBtn);
      btns.appendChild(downBtn);
      btns.appendChild(rmBtn);

      row.appendChild(badge);
      row.appendChild(main);
      row.appendChild(aglWrap);
      row.appendChild(btns);
      this.pwStopsList.appendChild(row);
    });

    updateSummaryText();
    this.pathwayMapPicker.setWaypoints(this.draftWaypoints, false);
  }

  private renderSavedPathwaysList(): void {
    this.pwSavedList.innerHTML = '';
    const saved = loadCustomPathways();
    if (saved.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'pw-empty-hint';
      empty.textContent = 'No saved custom pathways yet. Build a route on the left and click Save!';
      this.pwSavedList.appendChild(empty);
      return;
    }

    for (const pw of saved) {
      const item = document.createElement('div');
      item.className = 'pw-saved-item';

      const main = document.createElement('div');
      main.className = 'pw-stop-main';

      const title = document.createElement('strong');
      title.style.fontSize = '12.5px';
      title.textContent = pw.name;

      const meta = document.createElement('span');
      meta.className = 'pw-saved-meta';
      meta.textContent = `${pw.waypoints.length} stops · ${computePathwayDistanceKm(pw.waypoints)} km · ${pw.defaultSpeedKmh} km/h · ${pw.defaultAglM} m AGL`;

      main.appendChild(title);
      main.appendChild(meta);

      const btns = document.createElement('div');
      btns.className = 'pw-item-btns';

      const flyBtn = document.createElement('button');
      flyBtn.type = 'button';
      flyBtn.className = 'btn-mini';
      flyBtn.textContent = '🚀 Fly';
      flyBtn.addEventListener('click', () => {
        this.closePathwayBuilder();
        if (this.simRunning) {
          this.closeMenu();
          this.launchPathwayById(pw.id);
        } else {
          this.settings.pathwayId = pw.id;
          this.settings.launchScenario = 'pathway';
          this.pathwayAutopilot.loadPathway(pw.id);
          this.syncScenarioUi();
          this.saveSettings();
          void this.startFlight(false);
        }
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'seat-step-btn';
      editBtn.textContent = '✏️';
      editBtn.addEventListener('click', () => {
        this.openPathwayBuilder(pw.id);
      });

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'seat-step-btn';
      shareBtn.textContent = '🔗';
      shareBtn.title = 'Copy shareable route link';
      shareBtn.addEventListener('click', () => {
        void this.copyShareUrlForPathway(pw);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'seat-step-btn';
      delBtn.textContent = '🗑️';
      delBtn.addEventListener('click', () => {
        deleteCustomPathway(pw.id);
        if (this.editingPathwayId === pw.id) {
          this.editingPathwayId = null;
        }
        this.populatePathwaySelects();
        this.syncScenarioUi();
        this.renderSavedPathwaysList();
      });

      btns.appendChild(flyBtn);
      btns.appendChild(shareBtn);
      btns.appendChild(editBtn);
      btns.appendChild(delBtn);

      item.appendChild(main);
      item.appendChild(btns);
      this.pwSavedList.appendChild(item);
    }
  }

  private saveDraftPathway(launchAfter: boolean): void {
    if (this.draftWaypoints.length < 2) {
      this.setPwStopStatus('Add at least 2 stops (Start and End) before saving.', true);
      return;
    }
    const speed = Number(this.inputPwSpeed.value) || 180;
    const agl = Number(this.inputPwAgl.value) || 180;
    const saved = saveCustomPathway({
      id: this.editingPathwayId,
      name: this.inputPwName.value,
      defaultSpeedKmh: speed,
      defaultAglM: agl,
      waypoints: this.draftWaypoints
    });
    this.editingPathwayId = saved.id;
    this.settings.pathwayId = saved.id;
    this.settings.launchScenario = 'pathway';
    this.saveSettings();
    this.populatePathwaySelects();
    this.syncScenarioUi();
    this.renderSavedPathwaysList();
    this.setPwStopStatus(`✅ Saved "${saved.name}" locally!`);

    if (launchAfter) {
      this.closePathwayBuilder();
      if (this.simRunning) {
        this.closeMenu();
        this.launchPathwayById(saved.id);
      } else {
        this.pathwayAutopilot.loadPathway(saved.id);
        void this.startFlight(false);
      }
    }
  }

  private launchPathwayById(pathwayId: string): void {
    this.settings.pathwayId = pathwayId;
    this.settings.launchScenario = 'pathway';
    const pw = this.pathwayAutopilot.loadPathway(pathwayId);
    const targetBody = pw.body ?? 'earth';
    if (targetBody !== this.settings.celestialBody) {
      this.setCelestialBody(targetBody, true);
    }
    const pose = this.pathwayAutopilot.getStartPose();
    this.applyPathwayAtmosphereIfEnabled(pw);
    this.syncScenarioUi();
    this.saveSettings();

    if (this.world.isUsingGoogleTiles && targetBody === 'earth') {
      this.world.recenterGoogleOrigin(pose.lat, pose.lon, pose.baseElevationM);
      this.world.resetGroundSample();
    } else {
      this.loadSelectedWorld();
    }
    this.syncScenarioWorldObjects();
    this.refreshEnvironment(true);
    this.resetFlight();
    this.fallbackBannerText = pw.atmosphereTag && this.settings.pathwayAutoAtmosphere
      ? `🗺️ ${pw.name} · ✨ ${pw.atmosphereTag}`
      : `🗺️ ${pw.name} · Autopilot Engaged`;
    this.fallbackBannerTimer = 3.8;
  }

  private applyPathwayAtmosphereIfEnabled(pw: ReturnType<typeof getPathwayById>): void {
    if (!this.settings.pathwayAutoAtmosphere || !pw.recommendedWeather) return;
    this.settings.weatherMode = pw.recommendedWeather;
    if (pw.recommendedLighting) this.settings.lightingMode = pw.recommendedLighting;
    if (typeof pw.recommendedHour === 'number') this.settings.customTimeHour = pw.recommendedHour;
    (document.getElementById('select-weather') as HTMLSelectElement).value = this.settings.weatherMode;
    (document.getElementById('select-lighting') as HTMLSelectElement).value = this.settings.lightingMode;
    (document.getElementById('input-time-slider') as HTMLInputElement).value = String(this.settings.customTimeHour);
    this.refreshEnvironment(false);
  }

  private syncScenicCamButtonState(): void {
    const canShow =
      this.simRunning &&
      this.menuModal.classList.contains('hidden') &&
      !this.settings.hide2dHud &&
      !this.pureMapView &&
      !this.settings.hideAircraft;
    this.btnScenicCamFab.classList.toggle('hidden', !canShow);
    this.btnScenicCamFab.classList.toggle('active', this.scenicCamMode !== 'cockpit');
    const label =
      this.scenicCamMode === 'wingman'
        ? 'Wingman'
        : this.scenicCamMode === 'orbit'
        ? 'Orbit'
        : 'Cockpit';
    this.btnScenicCamFab.dataset.tip = `Camera: ${label} — click to cycle Cockpit → Wingman → Orbit (Key C)`;
    this.btnApCam.textContent = this.scenicCamMode === 'cockpit' ? '🎥 Cam' : `🎥 ${label}`;
  }

  private cycleScenicCam(): void {
    if (this.settings.hideAircraft) return;
    const order: ScenicCamMode[] = ['cockpit', 'wingman', 'orbit'];
    const next = order[(order.indexOf(this.scenicCamMode) + 1) % order.length];
    this.scenicCamMode = next;
    this.interactor.setScenicCamMode(next);
    this.aircraftRig?.setExternalCameraView(next !== 'cockpit');
    this.syncScenicCamButtonState();
    const label = next === 'wingman' ? 'Wingman' : next === 'orbit' ? 'Orbit' : 'Cockpit';
    this.fallbackBannerText = `🎥 Camera: ${label}`;
    this.fallbackBannerTimer = 1.8;
  }

  private async copyShareUrlForPathway(pw: {
    name: string;
    defaultSpeedKmh: number;
    defaultAglM: number;
    waypoints: PathwayWaypoint[];
  }): Promise<void> {
    const url = encodePathwayToShareUrl(pw);
    try {
      await navigator.clipboard.writeText(url);
      this.setPwStopStatus(`🔗 Share link copied for "${pw.name}"!`);
      this.fallbackBannerText = `🔗 Share link copied: ${pw.name}`;
      this.fallbackBannerTimer = 2.8;
    } catch {
      window.prompt('Copy this shareable route link:', url);
    }
  }

  private setCustomCoordsStatus(text: string, state: 'ok' | 'pending' | 'error' = 'ok'): void {
    this.customCoordsStatus.textContent = text;
    this.customCoordsStatus.classList.remove('hidden', 'pending', 'error');
    if (state === 'pending') this.customCoordsStatus.classList.add('pending');
    else if (state === 'error') this.customCoordsStatus.classList.add('error');
  }

  private async applyCustomStartCoords(
    lat: number,
    lon: number,
    label?: string,
    launchAfter = false,
    knownElevM?: number
  ): Promise<void> {
    const seq = ++this.customCoordsSeq;
    const cleanLat = Number(lat.toFixed(6));
    const cleanLon = Number(lon.toFixed(6));
    const displayName = label || formatCoordLabel(cleanLat, cleanLon);

    if (this.settings.celestialBody !== 'earth') {
      this.setCelestialBody('earth', true);
    }
    if (this.settings.launchScenario === 'pathway') {
      this.settings.launchScenario = 'free_flight';
      this.selectScenario.value = 'free_flight';
      this.syncScenarioUi();
    }

    this.settings.locationId = 'custom';
    this.settings.customLat = cleanLat;
    this.settings.customLon = cleanLon;
    this.settings.customLabel = displayName;
    if (typeof knownElevM === 'number' && Number.isFinite(knownElevM)) {
      this.settings.customBaseElevM = Math.max(0, Math.round(knownElevM));
    }

    (document.getElementById('select-region') as HTMLSelectElement).value = 'custom';
    this.populatePlacesForRegion('custom', 'custom');
    (document.getElementById('input-lat') as HTMLInputElement).value = String(cleanLat);
    (document.getElementById('input-lng') as HTMLInputElement).value = String(cleanLon);
    this.saveSettings();
    this.refreshEnvironment(true);

    if (typeof knownElevM === 'number' && Number.isFinite(knownElevM)) {
      this.setCustomCoordsStatus(`✅ ${this.settings.customBaseElevM} m elev`, 'ok');
      if (launchAfter) this.startFlight(false);
      return;
    }

    this.setCustomCoordsStatus('⏳ elev…', 'pending');
    const elevM = await fetchTerrainElevationM(cleanLat, cleanLon);
    if (seq !== this.customCoordsSeq) return;
    this.settings.customBaseElevM = elevM;
    this.saveSettings();
    this.setCustomCoordsStatus(`✅ ${elevM} m elev`, 'ok');
    if (launchAfter) this.startFlight(false);
  }

  private async resolveAndApplyCustomCoords(raw: string): Promise<void> {
    if (!raw) return;
    const parsed = parseCoordinateString(raw);
    if (parsed) {
      await this.applyCustomStartCoords(parsed.lat, parsed.lon, undefined, false);
      return;
    }
    const seq = ++this.customCoordsSeq;
    this.setCustomCoordsStatus('⏳ searching…', 'pending');
    const dest = await resolveDestination(raw);
    if (seq !== this.customCoordsSeq) return;
    if (!dest) {
      this.setCustomCoordsStatus('Not found', 'error');
      return;
    }
    if (dest.body && dest.body !== 'earth') {
      this.setCelestialBody(dest.body, true);
      if (dest.presetId && LOCATION_PRESETS[dest.presetId]) {
        this.settings.locationId = dest.presetId;
        this.syncUiFromSettings();
        this.saveSettings();
        this.refreshEnvironment(true);
        return;
      }
    }
    await this.applyCustomStartCoords(dest.lat, dest.lon, dest.name, false, dest.baseElevationM);
  }

  private loadCoordsFromSearchIfPresent(): void {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawCoords = params.get('coords') || params.get('ll') || params.get('q');
      let parsed: { lat: number; lon: number } | null = rawCoords ? parseCoordinateString(rawCoords) : null;
      if (!parsed) {
        const latStr = params.get('lat');
        const lonStr = params.get('lon') || params.get('lng');
        if (latStr && lonStr) {
          parsed = parseCoordinateString(`${latStr}, ${lonStr}`);
        }
      }
      if (!parsed) return;
      this.inputCustomPaste.value = `${parsed.lat}, ${parsed.lon}`;
      void this.applyCustomStartCoords(parsed.lat, parsed.lon, undefined, false);
    } catch {
      // ignore invalid query strings
    }
  }

  private loadSharedRouteFromHashIfPresent(): void {
    const decoded = decodePathwayFromHash(window.location.hash);
    if (!decoded) return;
    const saved = saveCustomPathway({
      id: null,
      name: decoded.name,
      defaultSpeedKmh: decoded.defaultSpeedKmh,
      defaultAglM: decoded.defaultAglM,
      waypoints: decoded.waypoints
    });
    this.settings.pathwayId = saved.id;
    this.settings.launchScenario = 'pathway';
    this.pathwayAutopilot.loadPathway(saved.id);
    this.saveSettings();
    this.populatePathwaySelects();
    this.fallbackBannerText = `🔗 Loaded shared route: ${saved.name}`;
    this.fallbackBannerTimer = 4.5;
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore history errors
    }
  }

  private toggleVrQuickPalette(): void {
    const next = !this.vrQuickPalette.visible;
    this.vrQuickPalette.setVisible(next);
    this.interactor.setVrPaletteOpen(next);
    if (next) {
      this.positionVrQuickPalette();
      this.syncVrQuickPaletteState();
    }
  }

  private positionVrQuickPalette(): void {
    const head = this.interactor.getVrHeadRigPose();
    const yaw = this.vrHudFollowInitialized ? this.vrHudFollowYaw : head.yaw;
    const dirX = -Math.sin(yaw);
    const dirZ = -Math.cos(yaw);
    const dist = 0.68;
    this.vrQuickPalette.root.position.set(
      head.eyePos.x + dirX * dist,
      head.eyePos.y - 0.04,
      head.eyePos.z + dirZ * dist
    );
    this.vrQuickPalette.root.rotation.order = 'YXZ';
    this.vrQuickPalette.root.rotation.set(0.05, yaw, 0);
  }

  private syncVrQuickPaletteState(): void {
    const pw = getPathwayById(this.settings.pathwayId);
    const allPws = getAllPathways().map((p) => ({
      id: p.id,
      name: p.name,
      country: p.country,
      isCustom: p.isCustom
    }));
    this.vrQuickPalette.setState({
      tab: this.vrPaletteTab,
      celestialBody: this.settings.celestialBody,
      aircraftShortName: AIRCRAFT_CONFIGS[this.settings.aircraftId].shortName,
      locationName: LOCATION_PRESETS[this.settings.locationId]?.name || 'Custom',
      hideAircraft: this.settings.hideAircraft,
      pureMapView: this.pureMapView,
      enablePlaceLabels: this.settings.enablePlaceLabels,
      enableAnimatedWater: this.settings.enableAnimatedWater,
      enableAtcRadio: this.settings.enableAtcRadio,
      enableGuideVoice: this.settings.enableGuideVoice,
      pathwayScenarioActive: this.settings.launchScenario === 'pathway',
      pathwayId: pw.id,
      pathwayName: pw.name,
      pathwayPaused: this.pathwayAutopilot.isPaused(),
      pathwayReversed: this.pathwayAutopilot.isReversed(),
      pathwayAutoAtmosphere: this.settings.pathwayAutoAtmosphere,
      targetSpeedKmh: this.pathwayAutopilot.getTargetSpeedKmh(),
      targetAglM: this.pathwayAutopilot.getTargetAglM(),
      pathways: allPws,
      routePage: this.vrRoutePage,
      weatherMode: this.settings.weatherMode,
      lightingMode: this.settings.lightingMode,
      unitSystem: this.settings.unitSystem,
      bushfireActive: this.settings.launchScenario === 'bushfire',
      bushfireRetardant: this.bushfire.getPayloadType() === 'retardant',
      pinPlantMode: this.vrPinPlantMode,
      plantedPinCount: this.vrPlantedPins.length
    });
  }

  private handleVrPaletteAction(action: VrPaletteAction): void {
    switch (action.type) {
      case 'tab':
        this.vrPaletteTab = action.tab;
        break;
      case 'close':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        return;
      case 'toggle_place_labels':
        this.setPlaceLabelsEnabled(!this.settings.enablePlaceLabels);
        break;
      case 'toggle_water':
        this.setAnimatedWaterEnabled(!this.settings.enableAnimatedWater);
        break;
      case 'toggle_hide_aircraft':
        this.setHideAircraft(!this.settings.hideAircraft);
        break;
      case 'toggle_pure_map':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        this.setPureMapView(!this.pureMapView);
        return;
      case 'where_am_i':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        void this.handleWhereAmI();
        return;
      case 'facts':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        void this.handleInterestingFacts();
        return;
      case 'toggle_atc':
        this.setAtcRadioEnabled(!this.settings.enableAtcRadio);
        break;
      case 'toggle_guide_voice':
        this.setGuideVoiceEnabled(!this.settings.enableGuideVoice);
        break;
      case 'recenter':
        this.interactor.requestSeatRecenter();
        break;
      case 'reset_flight':
        this.resetFlight(this.renderer.xr.isPresenting);
        break;
      case 'cycle_aircraft': {
        const order: AircraftId[] = ['cessna172', 'spitfire', 'bushplane', 'fighter', 'heart_of_gold'];
        const next = order[(order.indexOf(this.settings.aircraftId) + 1) % order.length];
        this.settings.aircraftId = next;
        this.saveSettings();
        this.rebuildAircraft();
        this.syncUiFromSettings();
        break;
      }
      case 'exit_vr':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        void this.exitVrToScreen();
        return;
      case 'fire_toggle_payload':
        this.bushfire.togglePayload();
        this.syncFirePayloadBtn();
        break;
      case 'fire_next_wave':
        this.bushfire.startNextWave(
          this.physics.state.position,
          this.physics.state.headingDeg,
          (x, z) => this.world.sampleSurfaceAt(x, z)
        );
        break;
      case 'set_speed':
        this.pathwayAutopilot.setTargetSpeedKmh(action.kmh);
        break;
      case 'set_agl':
        this.pathwayAutopilot.setTargetAglM(action.aglM);
        break;
      case 'toggle_ap_pause':
        this.pathwayAutopilot.togglePaused();
        break;
      case 'toggle_ap_reverse':
        this.pathwayAutopilot.toggleReversed();
        break;
      case 'toggle_pathway_atmo':
        this.settings.pathwayAutoAtmosphere = !this.settings.pathwayAutoAtmosphere;
        this.chkPathwayAtmo.checked = this.settings.pathwayAutoAtmosphere;
        this.chkCogPathwayAtmo.checked = this.settings.pathwayAutoAtmosphere;
        this.saveSettings();
        if (this.settings.pathwayAutoAtmosphere && this.settings.launchScenario === 'pathway') {
          this.applyPathwayAtmosphereIfEnabled(getPathwayById(this.settings.pathwayId));
        }
        break;
      case 'toggle_pin_plant':
        this.vrPinPlantMode = !this.vrPinPlantMode;
        this.interactor.setVrPinPlantMode(this.vrPinPlantMode);
        if (this.vrPinPlantMode) {
          this.vrQuickPalette.setVisible(false);
          this.interactor.setVrPaletteOpen(false);
          this.fallbackBannerText = '📍 Pin Plant ON: point laser at terrain & pull Trigger (L-Y to finish)';
          this.fallbackBannerTimer = 4.0;
          return;
        }
        break;
      case 'launch_pathway':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        this.launchPathwayById(action.id);
        return;
      case 'route_page':
        this.vrRoutePage = action.page;
        break;
      case 'set_weather':
        this.settings.weatherMode = action.mode;
        (document.getElementById('select-weather') as HTMLSelectElement).value = action.mode;
        this.saveSettings();
        this.refreshEnvironment(true);
        break;
      case 'set_lighting':
        this.settings.lightingMode = action.mode;
        (document.getElementById('select-lighting') as HTMLSelectElement).value = action.mode;
        this.saveSettings();
        this.refreshEnvironment(false);
        break;
      case 'set_body':
        this.vrQuickPalette.setVisible(false);
        this.interactor.setVrPaletteOpen(false);
        this.triggerWorldSwitch(action.body);
        return;
      case 'set_units':
        this.settings.unitSystem = action.units;
        this.saveSettings();
        document.querySelectorAll('#cog-units-btns .unit-btn').forEach((el) => {
          el.classList.toggle('active', (el as HTMLElement).dataset.units === action.units);
        });
        this.updateEnvBadges();
        break;
      case 'pin_undo':
        this.undoVrPlantedWaypoint();
        break;
      case 'pin_clear':
        this.clearVrPlantedWaypoints();
        break;
      case 'pin_save_fly':
        if (this.vrPlantedPins.length >= 2) {
          const wps = this.vrPlantedPins.map((p) => p.wp);
          const saved = saveCustomPathway({
            id: null,
            name: `VR Route ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            defaultSpeedKmh: this.pathwayAutopilot.getTargetSpeedKmh(),
            defaultAglM: this.pathwayAutopilot.getTargetAglM(),
            waypoints: wps
          });
          this.clearVrPlantedWaypoints();
          this.vrPinPlantMode = false;
          this.interactor.setVrPinPlantMode(false);
          this.vrQuickPalette.setVisible(false);
          this.interactor.setVrPaletteOpen(false);
          this.populatePathwaySelects();
          this.launchPathwayById(saved.id);
          return;
        }
        break;
    }
    this.syncVrQuickPaletteState();
  }

  private addVrPlantedWaypoint(worldPt: THREE.Vector3): void {
    const origin = this.world.getOriginCoords();
    const cosLat = Math.max(0.1, Math.cos(THREE.MathUtils.degToRad(origin.lat)));
    const lat = Math.round((origin.lat - worldPt.z / 111320) * 100000) / 100000;
    const lon = Math.round((origin.lon + worldPt.x / (111320 * cosLat)) * 100000) / 100000;
    const elevM = Math.max(0, Math.round(origin.baseElevationM + worldPt.y));
    const idx = this.vrPlantedPins.length + 1;
    const wp: PathwayWaypoint = { lat, lon, elevM, label: `Pin ${idx}` };

    const g = new THREE.Group();
    const pylon = new THREE.Mesh(
      new THREE.CylinderGeometry(3, 6, 95, 8),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.8 })
    );
    pylon.position.y = 47.5;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(18, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    orb.position.y = 100;
    g.add(pylon, orb);
    g.position.copy(worldPt);
    this.vrPinGroup.add(g);

    this.vrPlantedPins.push({ wp, mesh: g });
    this.rebuildVrPinLine();
    this.fallbackBannerText = `📍 Planted Pin ${idx} (${elevM} m) — ${this.vrPlantedPins.length >= 2 ? 'L-Y → Save & Fly!' : 'Plant 1 more!'}`;
    this.fallbackBannerTimer = 2.6;
  }

  private undoVrPlantedWaypoint(): void {
    const popped = this.vrPlantedPins.pop();
    if (!popped) return;
    this.vrPinGroup.remove(popped.mesh);
    popped.mesh.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.rebuildVrPinLine();
  }

  private clearVrPlantedWaypoints(): void {
    while (this.vrPlantedPins.length > 0) this.undoVrPlantedWaypoint();
    this.vrPinHoverMarker.visible = false;
  }

  private rebuildVrPinLine(): void {
    const pts = this.vrPlantedPins.map((p) =>
      new THREE.Vector3(p.mesh.position.x, p.mesh.position.y + 100, p.mesh.position.z)
    );
    this.vrPinPreviewLine.geometry.dispose();
    this.vrPinPreviewLine.geometry = new THREE.BufferGeometry().setFromPoints(
      pts.length >= 2 ? pts : [new THREE.Vector3(), new THREE.Vector3()]
    );
    this.vrPinPreviewLine.visible = pts.length >= 2;
  }

  private syncScenarioUi(): void {
    const val = this.settings.launchScenario;
    this.selectScenario.value = val;
    const scenarioTips: Record<LaunchScenario, string> = {
      free_flight: 'Just in the air — clear skies, no extra rings or runways.',
      pathway: 'Famous Pathways Autopilot — 27+ iconic Earth, Moon & Mars corridors + custom routes.',
      bushfire: 'Bushfire Season — hunt smoke plumes & drop Water or Phos-Chek Pink Retardant.',
      lunar_lander: 'Lunar / Mars Lander — Apollo 11 Eagle / Mars Habitat precision touchdown challenge!',
      airborne: 'Airborne Scenic — 7-gate floating Sky-Ring timed air-race course.',
      carrier: 'USS Fszoom Carrier — Catapult #1 launch & 4-wire Fresnel Meatball landings.',
      bush_strip: 'STOL Gravel Bush Strip — 240m backcountry landing rollout challenge.',
      runway: 'Airport Runway 36 — full takeoff roll (or Cold & Dark in Strict mode).'
    };
    this.rowScenario.dataset.tip = scenarioTips[val] || scenarioTips.free_flight;
    const isPathway = val === 'pathway';
    this.pathwayPickerWrap.classList.toggle('hidden', !isPathway);
    const pw = getPathwayById(this.settings.pathwayId);
    this.selectPathway.value = pw.id;
    this.hudSelectPathway.value = pw.id;
    this.pathwayDesc.textContent = `${pw.country} — ${pw.description}`;
    if (pw.atmosphereTag && this.settings.pathwayAutoAtmosphere) {
      this.pathwayAtmoTag.textContent = `✨ ${pw.atmosphereTag}`;
      this.pathwayAtmoTag.classList.remove('hidden');
    } else {
      this.pathwayAtmoTag.classList.add('hidden');
    }
    this.syncScenicCamButtonState();
  }

  private syncFirePayloadBtn(): void {
    const isRet = this.bushfire.getPayloadType() === 'retardant';
    this.btnFirePayload.textContent = isRet ? '🟥 Retardant' : '💧 Water';
    this.btnFirePayload.classList.toggle('retardant', isRet);
    this.btnFireDrop.classList.toggle('retardant', isRet);
  }

  private syncScenarioWorldObjects(): void {
    if (this.pureMapView) {
      this.skyCourse.setEnabled(false);
      this.bushfire.setEnabled(false);
      this.pathwayAutopilot.setEnabled(this.settings.launchScenario === 'pathway');
      this.pathwayAutopilot.setVisualsVisible(false);
      this.interactor.setBushfireActive(false);
      this.specialOps.setVisibility(false, false);
      this.world.setProceduralRunwayVisible(false);
      return;
    }
    const scenario = this.settings.launchScenario;
    const isEarth = this.settings.celestialBody === 'earth';
    const isColdStrict =
      this.settings.coldAndDark && this.settings.flightMode === 'cockpit_strict';

    const showRings = isEarth && scenario === 'airborne';
    const showPathway = scenario === 'pathway';
    const showBushfire = isEarth && scenario === 'bushfire';
    const showCarrier = isEarth && scenario === 'carrier';
    const showBush = isEarth && scenario === 'bush_strip';
    const showRunway =
      isEarth &&
      (scenario === 'runway' ||
        (isColdStrict &&
          scenario !== 'free_flight' &&
          scenario !== 'pathway' &&
          scenario !== 'bushfire' &&
          scenario !== 'lunar_lander' &&
          scenario !== 'carrier' &&
          scenario !== 'bush_strip'));

    this.skyCourse.setEnabled(showRings);
    this.pathwayAutopilot.setEnabled(showPathway);
    this.pathwayAutopilot.setVisualsVisible(showPathway);
    this.bushfire.setEnabled(showBushfire);
    this.interactor.setBushfireActive(showBushfire);
    this.specialOps.setVisibility(showCarrier, showBush);
    this.world.setProceduralRunwayVisible(showRunway);
    this.airTraffic.setEnabled(isEarth && !this.pureMapView && this.settings.enableAirTraffic);
    this.world.setAnimatedWaterEnabled(isEarth && this.settings.enableAnimatedWater);
    if (!isEarth && scenario === 'lunar_lander') {
      const pLoc = LOCATION_PRESETS[this.settings.locationId];
      const padY = this.world.sampleSurfaceAt(0, -240) ?? 0;
      this.planetaryOps.start(
        this.settings.celestialBody,
        pLoc?.name || (this.settings.celestialBody === 'moon' ? 'Tranquility Base' : 'Jezero Crater'),
        0,
        -240,
        padY
      );
    } else {
      this.planetaryOps.stop();
    }
    this.syncFirePayloadBtn();
  }

  private syncVoiceNavUi(enabled: boolean, statusText: string): void {
    this.btnVoiceNav.classList.toggle('active', enabled);
    this.btnVoiceNavHud.classList.toggle('active', enabled);
    this.btnVoiceNavFab.classList.toggle('active', enabled);
    this.btnVoiceNavFab.setAttribute('aria-pressed', String(enabled));
    this.topbarActions.classList.toggle('voice-active', enabled);
    this.btnVoiceNav.textContent = enabled ? `🎙️ ${statusText}` : `🎙️ Voice: ${statusText}`;
    this.btnVoiceNavHud.textContent = enabled ? '🎙️ Listening' : '🎙️ Go To';
    if (!this.voiceNav.supported) {
      this.btnVoiceNav.disabled = true;
      this.btnVoiceNavHud.disabled = true;
      this.btnVoiceNav.dataset.tip = 'Web Speech voice commands are not supported in this browser.';
      this.btnVoiceNavHud.dataset.tip = 'Voice commands not supported — press / or open ⚙ to type a place!';
      this.btnVoiceNavFab.dataset.tip =
        'Voice unsupported in this browser — click (or press /) to type any place!';
    } else if (enabled) {
      this.btnVoiceNavFab.dataset.tip = `🎙️ ${statusText} — say "Go to London" or "Stop" (click or press L to mute)`;
    } else {
      this.btnVoiceNavFab.dataset.tip = `Voice Listen (${statusText}) — click or press L, then say "Go to London" or any address!`;
    }
  }

  private triggerWorldSwitch(body: CelestialBody): void {
    if (body === this.settings.celestialBody) return;
    if (this.simRunning && this.menuModal.classList.contains('hidden')) {
      const targetPreset = LOCATION_PRESETS[PLANET_CONFIGS[body].defaultLocationId];
      if (targetPreset) {
        void this.startSuperTravelTo(targetPreset.name);
        return;
      }
      void this.startSuperTravelTo(PLANET_CONFIGS[body].shortLabel);
      return;
    }
    this.setCelestialBody(body, false);
    this.loadSelectedWorld(false);
    if (this.simRunning) {
      this.resetFlight(this.renderer.xr.isPresenting);
    }
  }

  private setCelestialBody(body: CelestialBody, keepCurrentLocation = false): void {
    this.settings.celestialBody = body;
    this.hudMiniMap.resetTrail();
    this.physics.setCelestialBody(body);
    this.placeLabels.setCelestialBody(body);
    this.placeLabels.setCustomSceneLabels(this.world.getCustomSceneLabels());
    this.pathwayAutopilot.setCelestialBody(body);
    if (!keepCurrentLocation) {
      const pCfg = PLANET_CONFIGS[body];
      this.settings.locationId = pCfg.defaultLocationId;
    }
    this.syncWorldBodyUi();
    this.syncUiFromSettings();
    this.syncScenarioWorldObjects();
    this.saveSettings();
    const pCfg = PLANET_CONFIGS[body];
    this.fallbackBannerText = `${pCfg.emoji} Switched to ${pCfg.label} (${pCfg.attribution})`;
    this.fallbackBannerTimer = 4.2;
  }

  private syncWorldBodyUi(): void {
    const body = this.settings.celestialBody;
    const selectWorldBody = document.getElementById('select-world-body') as HTMLSelectElement | null;
    if (selectWorldBody) {
      selectWorldBody.value = body;
    }
    document.querySelectorAll<HTMLButtonElement>('#cog-world-btns .world-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.body === body);
    });
    const isEarth = body === 'earth';
    this.earthKeyWrap.classList.toggle('hidden', !isEarth);
    this.planetarySourceBanner.classList.toggle('hidden', isEarth);
    if (!isEarth) {
      const pCfg = PLANET_CONFIGS[body];
      this.planetarySourceText.textContent = `${pCfg.emoji} ${pCfg.attribution} — Free, zero key needed!`;
      this.inputCesiumToken.classList.toggle('hidden', body !== 'moon');
    }
  }

  private getCurrentWorldLatLon(): {
    lat: number;
    lon: number;
    baseElevationM: number;
    deltaYawRad: number;
  } {
    const origin = this.world.getOriginCoords();
    const pos = this.physics.state.position;
    const step = geodesicStepFromOrigin(
      origin.lat,
      origin.lon,
      pos.x,
      pos.z,
      getPlanetRadiusM(this.settings.celestialBody)
    );
    return {
      lat: step.lat,
      lon: step.lon,
      baseElevationM: origin.baseElevationM,
      deltaYawRad: step.deltaYawRad
    };
  }

  private setAtcRadioEnabled(enabled: boolean): void {
    this.settings.enableAtcRadio = enabled;
    this.audio.setAtcEnabled(enabled);
    (document.getElementById('chk-atc-radio') as HTMLInputElement).checked = enabled;
    this.chkCogAtcRadio.checked = enabled;
    this.saveSettings();
  }

  private setGuideVoiceEnabled(enabled: boolean): void {
    this.settings.enableGuideVoice = enabled;
    this.audio.setGuideVoiceEnabled(enabled);
    (document.getElementById('chk-guide-voice') as HTMLInputElement).checked = enabled;
    this.chkCogGuideVoice.checked = enabled;
    if (!enabled) {
      this.guideSpeaking = false;
      this.btnGuideSpeak.textContent = '🔊 Read';
      this.voiceNav.setSuppressed(false);
    }
    this.saveSettings();
  }

  private speakTravelVoice(text: string): void {
    if (!this.settings.enableGuideVoice) return;
    void this.audio.speakTourGuide(
      text,
      () => this.voiceNav.setSuppressed(true),
      () => {
        this.voiceNav.setSuppressed(false);
        if (this.voiceNav.enabled) {
          this.syncVoiceNavUi(true, 'Listening...');
        }
      }
    );
  }

  private speakGuideText(text: string, force = false): void {
    this.activeGuideSpokenText = text;
    if (!force && !this.settings.enableGuideVoice) {
      this.guideSpeaking = false;
      this.btnGuideSpeak.textContent = '🔊 Read';
      return;
    }
    this.guideSpeaking = true;
    this.btnGuideSpeak.textContent = '⏹ Stop';
    this.voiceNav.setSuppressed(true);
    void this.audio.speakTourGuide(
      text,
      () => {
        this.guideSpeaking = true;
        this.btnGuideSpeak.textContent = '⏹ Stop';
        this.voiceNav.setSuppressed(true);
      },
      () => {
        this.guideSpeaking = false;
        this.btnGuideSpeak.textContent = '🔊 Read';
        this.voiceNav.setSuppressed(false);
        if (this.voiceNav.enabled) {
          this.syncVoiceNavUi(true, 'Listening...');
        }
      },
      force
    );
  }

  private orientVrOverheadCards(
    eyeX: number,
    eyeY: number,
    eyeZ: number,
    yaw: number,
    plaqueHoriz = 0.60,
    plaqueUp = 0.60,
    skipPlaque = false
  ): void {
    const dirX = -Math.sin(yaw);
    const dirZ = -Math.cos(yaw);
    if (this.vrGuideCard.active) {
      const gHoriz = 0.60;
      const gUp = 0.60;
      this.vrGuideCard.root.position.set(eyeX + dirX * gHoriz, eyeY + gUp, eyeZ + dirZ * gHoriz);
      this.vrGuideCard.root.rotation.order = 'YXZ';
      this.vrGuideCard.root.rotation.set(Math.atan2(gUp, gHoriz), yaw, 0);
      if (!skipPlaque) {
        const pHoriz = 0.42;
        const pUp = 0.80;
        this.vrPlaque.root.position.set(eyeX + dirX * pHoriz, eyeY + pUp, eyeZ + dirZ * pHoriz);
        this.vrPlaque.root.rotation.order = 'YXZ';
        this.vrPlaque.root.rotation.set(Math.atan2(pUp, pHoriz), yaw, 0);
      }
    } else if (!skipPlaque) {
      this.vrPlaque.root.position.set(
        eyeX + dirX * plaqueHoriz,
        eyeY + plaqueUp,
        eyeZ + dirZ * plaqueHoriz
      );
      this.vrPlaque.root.rotation.order = 'YXZ';
      this.vrPlaque.root.rotation.set(Math.atan2(plaqueUp, plaqueHoriz), yaw, 0);
    }
  }

  private positionVrOverheadCards(cfg = AIRCRAFT_CONFIGS[this.settings.aircraftId]): void {
    this.orientVrOverheadCards(
      cfg.eyeOffset[0],
      cfg.eyeOffset[1] + this.settings.seatHeightOffsetM,
      cfg.eyeOffset[2],
      this.vrHudFollowYaw
    );
  }

  private clearGuideAndPins(): void {
    this.guideRequestSeq++;
    this.audio.stopTourGuide();
    this.guideSpeaking = false;
    this.btnGuideSpeak.textContent = '🔊 Read';
    this.voiceNav.setSuppressed(false);
    this.activeGuideLandmarks = [];
    this.activeGuideIndex = 0;
    this.activeGuideSpokenText = '';
    this.guideBannerHint = '';
    this.landmarkPins.clear();
    this.guideCard.classList.add('hidden');
    this.vrGuideCard.hide();
    this.positionVrOverheadCards();
  }

  private async handleWhereAmI(): Promise<void> {
    const seq = ++this.guideRequestSeq;
    const geo = this.getCurrentWorldLatLon();
    const altM = Math.max(0, this.physics.state.position.y - geo.baseElevationM);
    const headingDeg = this.physics.state.headingDeg;

    if (!this.pureMapView && !this.renderer.xr.isPresenting) {
      this.guideBadge.textContent = '📍 WHERE AM I';
      this.guideTitle.textContent = 'Locating…';
      this.guideMeta.textContent = '';
      this.guideText.textContent = 'Checking your coordinates and nearby landmarks…';
      this.guideThumb.classList.add('hidden');
      this.btnGuideNext.classList.add('hidden');
      this.btnGuideFly.classList.add('hidden');
      this.linkGuideWiki.classList.add('hidden');
      this.btnGuideClearPins.classList.add('hidden');
      this.guideCard.classList.remove('hidden');
    }

    const result = await this.placeGuide.whereAmI(
      geo.lat,
      geo.lon,
      altM,
      headingDeg,
      this.settings.celestialBody
    );
    if (seq !== this.guideRequestSeq) return;

    this.activeGuideLandmarks = result.landmarks;
    this.activeGuideIndex = 0;
    if (result.landmarks.length > 0) {
      this.landmarkPins.setVisible(!this.pureMapView);
      this.landmarkPins.setLandmarks(result.landmarks, 0);
    } else {
      this.landmarkPins.clear();
    }

    const locLine = [result.cityOrRegion, result.country].filter(Boolean).join(', ');
    this.guideBannerHint = `${result.shortPlace}${locLine ? ` · ${locLine}` : ''}`;

    if (!this.pureMapView && !this.renderer.xr.isPresenting) {
      this.guideBadge.textContent = '📍 WHERE AM I';
      this.guideTitle.textContent = result.shortPlace;
      this.guideMeta.textContent = locLine ? `· ${locLine}` : '';
      this.guideText.textContent = result.spokenSummary;
      this.guideThumb.classList.add('hidden');
      this.btnGuideNext.classList.toggle('hidden', result.landmarks.length === 0);
      this.btnGuideNext.textContent = '💡 Facts Here';
      this.btnGuideFly.classList.add('hidden');
      this.linkGuideWiki.classList.add('hidden');
      this.btnGuideClearPins.classList.toggle('hidden', result.landmarks.length === 0);
      this.guideCard.classList.remove('hidden');
    } else if (!this.pureMapView) {
      this.vrGuideCard.show(
        '📍 WHERE AM I',
        result.shortPlace,
        locLine,
        result.spokenSummary,
        result.landmarks.length > 0,
        'FACTS HERE ▶'
      );
      this.positionVrOverheadCards();
    }

    this.speakGuideText(result.spokenSummary);
  }

  private async handleInterestingFacts(): Promise<void> {
    const seq = ++this.guideRequestSeq;
    const geo = this.getCurrentWorldLatLon();

    if (!this.pureMapView && !this.renderer.xr.isPresenting) {
      this.guideBadge.textContent = '💡 FACTS';
      this.guideTitle.textContent = 'Exploring Nearby…';
      this.guideMeta.textContent = '';
      this.guideText.textContent = 'Gathering Wikipedia facts and placing 3D landmark pins…';
      this.guideThumb.classList.add('hidden');
      this.btnGuideNext.classList.add('hidden');
      this.btnGuideFly.classList.add('hidden');
      this.linkGuideWiki.classList.add('hidden');
      this.btnGuideClearPins.classList.add('hidden');
      this.guideCard.classList.remove('hidden');
    }

    const result = await this.placeGuide.getInterestingFacts(
      geo.lat,
      geo.lon,
      this.settings.celestialBody
    );
    if (seq !== this.guideRequestSeq) return;

    if (!result.landmarks.length) {
      const msg = `I couldn't find Wikipedia landmarks near ${result.areaName} right now. Try flying closer to a town or city!`;
      this.guideBannerHint = 'No nearby facts found';
      if (!this.pureMapView && !this.renderer.xr.isPresenting) {
        this.guideBadge.textContent = '💡 FACTS';
        this.guideTitle.textContent = result.areaName;
        this.guideMeta.textContent = '';
        this.guideText.textContent = msg;
        this.guideCard.classList.remove('hidden');
      } else if (!this.pureMapView) {
        this.vrGuideCard.show('💡 FACTS', result.areaName, '', msg, false);
        this.positionVrOverheadCards();
      }
      this.speakGuideText(msg);
      return;
    }

    this.activeGuideLandmarks = result.landmarks;
    this.activeGuideIndex = 0;
    this.landmarkPins.setVisible(!this.pureMapView);
    this.landmarkPins.setLandmarks(result.landmarks, 0);
    this.showAndSpeakFact(0);
  }

  private advanceFactOrFetch(): void {
    const hasSummaries = this.activeGuideLandmarks.some((lm) => Boolean(lm.summary));
    if (!hasSummaries) {
      void this.handleInterestingFacts();
      return;
    }
    const nextIdx = (this.activeGuideIndex + 1) % this.activeGuideLandmarks.length;
    this.showAndSpeakFact(nextIdx);
  }

  private async handleLandmarkPinClicked(index: number): Promise<void> {
    const lm = this.activeGuideLandmarks[index];
    if (!lm) return;
    this.activeGuideIndex = index;
    this.landmarkPins.setActiveIndex(index);

    if (lm.summary) {
      this.showAndSpeakFact(index);
      return;
    }

    const seq = ++this.guideRequestSeq;
    const distPart = lm.distM >= 20 ? `${formatDistance(lm.distM)} ${lm.cardinal}` : 'right below';
    if (!this.pureMapView && !this.renderer.xr.isPresenting) {
      this.guideBadge.textContent = '💡 LOADING FACT';
      this.guideTitle.textContent = lm.title;
      this.guideMeta.textContent = `· ${distPart}`;
      this.guideText.textContent = 'Fetching Wikipedia summary…';
      this.guideThumb.classList.add('hidden');
      this.btnGuideNext.classList.add('hidden');
      this.btnGuideFly.classList.toggle('hidden', lm.distM < 120);
      this.linkGuideWiki.classList.add('hidden');
      this.btnGuideClearPins.classList.remove('hidden');
      this.guideCard.classList.remove('hidden');
    }

    const enriched = await this.placeGuide.ensureLandmarkSummary(lm);
    if (seq !== this.guideRequestSeq || !this.activeGuideLandmarks[index]) return;
    this.activeGuideLandmarks[index] = enriched;
    this.showAndSpeakFact(index);
  }

  private showAndSpeakFact(index: number): void {
    const total = this.activeGuideLandmarks.length;
    if (!total) return;
    const idx = ((index % total) + total) % total;
    this.activeGuideIndex = idx;
    const lm = this.activeGuideLandmarks[idx];
    this.landmarkPins.setActiveIndex(idx);

    const distPart = lm.distM >= 20 ? `${formatDistance(lm.distM)} ${lm.cardinal}` : 'right below';
    this.guideBannerHint = `★ ${lm.title} (${distPart})`;

    if (!this.pureMapView && !this.renderer.xr.isPresenting) {
      this.guideBadge.textContent = `💡 FACT ${idx + 1} / ${total}`;
      this.guideTitle.textContent = lm.title;
      this.guideMeta.textContent = `· ${distPart}`;
      this.guideText.textContent = lm.summary || lm.description || 'Pinned on the 3D map below.';

      if (lm.thumbnailUrl) {
        this.guideThumb.src = lm.thumbnailUrl;
        this.guideThumb.alt = lm.title;
        this.guideThumb.classList.remove('hidden');
      } else {
        this.guideThumb.classList.add('hidden');
      }

      this.btnGuideNext.classList.toggle('hidden', total <= 1);
      this.btnGuideNext.textContent = 'Next Fact ▶';
      this.btnGuideFly.classList.toggle('hidden', lm.distM < 120);
      if (lm.url) {
        this.linkGuideWiki.href = lm.url;
        this.linkGuideWiki.classList.remove('hidden');
      } else {
        this.linkGuideWiki.classList.add('hidden');
      }
      this.btnGuideClearPins.classList.remove('hidden');
      this.guideCard.classList.remove('hidden');
    } else if (!this.pureMapView) {
      this.vrGuideCard.show(
        `💡 FACT ${idx + 1} / ${total}`,
        lm.title,
        distPart,
        lm.summary || lm.description || 'Pinned on the 3D map below.',
        total > 1,
        'NEXT FACT ▶'
      );
      this.positionVrOverheadCards();
    }

    const spokenLoc = lm.distM >= 40 ? `, ${formatDistance(lm.distM)} to the ${lm.cardinal}` : ', right below you';
    this.speakGuideText(`${lm.title}${spokenLoc}. ${lm.summary || ''}`);
  }

  private async startSuperTravelTo(query: string): Promise<void> {
    const q = query.trim();
    if (!q) return;
    this.clearGuideAndPins();
    const seq = ++this.travelSeq;
    this.fallbackBannerText = `🌍 Searching for "${q}"...`;
    this.fallbackBannerTimer = 4.0;
    sendVrLog('super_travel_lookup', { query: q });

    const dest = await resolveDestination(q);
    if (seq !== this.travelSeq) return;
    if (!dest) {
      this.fallbackBannerText = `Could not find "${q}" — try a city, landmark, or full address`;
      this.fallbackBannerTimer = 5.0;
      this.speakTravelVoice(`Unable to locate ${q}.`);
      return;
    }

    const curGeo = this.getCurrentWorldLatLon();
    const inVr = this.renderer.xr.isPresenting;
    const startAglM = THREE.MathUtils.clamp(
      this.physics.state.aglM > 15 ? this.physics.state.aglM : this.physics.state.position.y,
      120,
      2000
    );
    const startInfo = this.superTravel.start({
      fromLat: curGeo.lat,
      fromLon: curGeo.lon,
      fromAltM: startAglM,
      fromSpeedMps: this.physics.state.airspeedMps,
      fromHeadingDeg: this.physics.state.headingDeg,
      fromBaseElevM: curGeo.baseElevationM,
      fromBody: this.settings.celestialBody,
      dest,
      inVr
    });

    this.lastTravelFrame = null;
    this.plaidAudioTriggered = false;
    this.travelSolarAccum = 1;
    // Hide AI air traffic while Super-Supermanning so planes never follow you across continents!
    this.airTraffic.setEnabled(false);

    this.audio.init();
    const isInterplanetary = (dest.body ?? 'earth') !== this.settings.celestialBody;
    const isHog = this.settings.aircraftId === 'heart_of_gold';
    if (isHog) {
      this.audio.playImprobabilityJump();
      this.audio.speakMarvin(pickMarvinRemark('jump'), true);
    } else {
      if (startInfo.totalKm >= 40) {
        this.audio.playSonicBoom();
      }
      this.speakTravelVoice(
        isInterplanetary
          ? `Engaging Ludicrous Speed to ${dest.name}! Hang on!`
          : `Course locked for ${dest.name}, ${Math.round(startInfo.totalKm)} kilometres. Hold on!`
      );
    }
    this.fallbackBannerText = isHog
      ? `🛸 Infinite Improbability Drive → ${dest.name} (2^276,709 : 1)`
      : isInterplanetary
      ? `🚀 Launching toward ${dest.name} — Preparing for Ludicrous Speed!`
      : `🚀 Super-Superman → ${dest.name} (${Math.round(startInfo.totalKm)} km)`;
    this.fallbackBannerTimer = 2.8;
    sendVrLog('super_travel_start', { dest: dest.name, totalKm: Math.round(startInfo.totalKm) });
  }

  private abortSuperTravel(): void {
    if (!this.superTravel.active) return;
    const dest = this.superTravel.dest;
    const aborted = this.superTravel.abort();
    this.finishSuperTravel(
      aborted.lat,
      aborted.lon,
      {
        name: dest ? `En route to ${dest.name}` : 'Current Position',
        lat: aborted.lat,
        lon: aborted.lon,
        baseElevationM: aborted.baseElevationM
      },
      aborted.altM,
      aborted.speedMps,
      aborted.headingDeg,
      true
    );
  }

  private finishSuperTravel(
    lat: number,
    lon: number,
    dest: ResolvedDestination,
    arrivalAltM: number,
    arrivalSpeedMps: number,
    headingDeg: number,
    aborted = false
  ): void {
    this.lastTravelFrame = null;
    this.plaidAudioTriggered = false;
    this.warpCutscene.hide();
    const inVr = this.renderer.xr.isPresenting;

    // Sync selected location settings & Hangar dropdowns
    const destBody = dest.body ?? this.settings.celestialBody;
    if (destBody !== this.settings.celestialBody) {
      this.setCelestialBody(destBody, true);
    }
    if (!aborted && dest.presetId && LOCATION_PRESETS[dest.presetId]) {
      this.settings.locationId = dest.presetId;
    } else if (destBody === 'earth') {
      this.settings.locationId = 'custom';
      this.settings.customLat = Math.round(lat * 10000) / 10000;
      this.settings.customLon = Math.round(lon * 10000) / 10000;
      this.settings.customAltM = Math.round(arrivalAltM);
    }
    this.syncUiFromSettings();
    this.saveSettings();

    // Zero-quota globe recenter at destination!
    this.world.recenterGoogleOrigin(lat, lon, dest.baseElevationM);
    this.world.resetGroundSample();
    this.improbabilityEvents.clear();
    this.audio.cancelWhaleSpeech();
    this.hudMiniMap.resetTrail();

    const isHogArrival = !aborted && this.settings.aircraftId === 'heart_of_gold';
    const s = this.physics.state;
    s.position.set(0, arrivalAltM, 0);
    this._travelEuler.set(0, THREE.MathUtils.degToRad(-headingDeg), 0, 'YXZ');
    s.quaternion.setFromEuler(this._travelEuler);
    this._travelFwd.set(0, 0, -1).applyQuaternion(s.quaternion);
    s.velocity.copy(this._travelFwd).multiplyScalar(arrivalSpeedMps);
    s.airspeedMps = arrivalSpeedMps;
    s.airspeedKts = arrivalSpeedMps * 1.943844;
    s.altitudeM = arrivalAltM;
    s.altitudeFt = arrivalAltM * 3.28084;
    s.headingDeg = (headingDeg + 360) % 360;
    s.verticalSpeedFpm = 0;
    s.mach = arrivalSpeedMps / 340.3;

    this.postTravelGroundGuardTimer = 4.0;
    this.postTravelTargetAglM = Math.max(120, arrivalAltM);

    const preset = this.settings.locationId !== 'custom' ? LOCATION_PRESETS[this.settings.locationId] : undefined;
    const isAustralia = Boolean(preset?.isAustralia);
    const isUk = Boolean(preset?.isUk);
    this.audio.setLocationContext(this.settings.locationId, isAustralia, isUk);

    const locConfig = {
      locationId: this.settings.locationId,
      locationName: preset?.name || dest.name,
      startAltM: arrivalAltM,
      isAustralia,
      isUk,
      isGoogleTiles: this.world.isUsingGoogleTiles,
      originLat: lat,
      originLon: lon,
      baseElevationM: dest.baseElevationM
    };
    this.skyCourse.buildForLocation(locConfig);
    this.bushfire.configureForLocation({
      isGoogleTiles: this.world.isUsingGoogleTiles,
      originLat: lat,
      originLon: lon,
      baseElevationM: dest.baseElevationM,
      getProceduralHeight: (x, z) => this.world.proceduralTerrainHeight(x, z, false)
    });
    this.specialOps.configureForLocation(locConfig);
    this.airTraffic.configureForLocation(locConfig);
    this.airTraffic.setEnabled(destBody === 'earth' && !this.pureMapView && this.settings.enableAirTraffic);
    this.placeLabels.setCustomSceneLabels(this.world.getCustomSceneLabels());
    this.syncScenarioWorldObjects();
    if (this.settings.launchScenario === 'bushfire') {
      this.bushfire.resetMission(s.position, s.headingDeg, (x, z) => this.world.sampleSurfaceAt(x, z));
    }
    this.refreshEnvironment(true);

    if (!aborted) {
      if (isHogArrival) {
        this.audio.playImprobabilityJump();
        if (Math.random() < 0.1) {
          this.triggerImprobabilityWhaleDrop(false);
          this.fallbackBannerText = `🐋 Arrived at ${dest.name}! Wait... what is THAT falling?!`;
          this.fallbackBannerTimer = 5.0;
        } else {
          this.fallbackBannerText = `✨ Normality restored at ${dest.name}!`;
          this.fallbackBannerTimer = 4.0;
        }
      } else {
        this.audio.playGateChime(4, true);
        this.speakTravelVoice(`Arrived at ${dest.name}.`);
        this.fallbackBannerText = `✅ Arrived at ${dest.name}!`;
        this.fallbackBannerTimer = 4.0;
      }
    } else {
      this.fallbackBannerText = 'Travel stopped — resuming free flight';
      this.fallbackBannerTimer = 3.0;
    }
    this.syncVoiceNavUi(this.voiceNav.enabled, this.voiceNav.enabled ? 'Listening...' : this.voiceNav.statusText);
    sendVrLog(aborted ? 'super_travel_abort' : 'super_travel_arrived', {
      dest: dest.name,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      altM: Math.round(arrivalAltM)
    });
  }

  private triggerMarvinChat(context: MarvinContext, force = true): void {
    const line = pickMarvinRemark(context);
    this.audio.speakMarvin(line, force);
    this.fallbackBannerText = `🤖 Marvin: "${line}"`;
    this.fallbackBannerTimer = 5.5;
  }

  private triggerImprobabilityWhaleDrop(playJumpSfx = true): void {
    this.audio.beginWhaleEvent();
    this.marvinFollowupTimer = 0;
    this.marvinFollowupContext = null;
    if (playJumpSfx) {
      this.audio.playImprobabilityJump();
    }
    const groundFallback = this.world.sampleSurfaceAt(
      this.physics.state.position.x,
      this.physics.state.position.z
    ) ?? 0;
    this.improbabilityEvents.triggerWhaleAndPetunias(
      this.physics.state.position,
      this.physics.state.quaternion,
      this.physics.state.velocity,
      this.settings.celestialBody,
      (x, z) => this.world.sampleSurfaceAt(x, z) ?? groundFallback
    );
    this.audio.playWhaleSpawnMoan();
    this.fallbackBannerText = '🐋 Improbability Anomaly! A Sperm Whale & Bowl of Petunias just materialized!';
    this.fallbackBannerTimer = 4.5;
  }

  private resetFlight(launchVr = false): void {
    this.clearGuideAndPins();
    this.warpCutscene.hide();
    this.improbabilityEvents.clear();
    this.audio.cancelWhaleSpeech();
    this.hudMiniMap.resetTrail();
    this.marvinFollowupTimer = 0;
    this.marvinFollowupContext = null;
    this.plaidAudioTriggered = false;
    if (this.superTravel.active) {
      this.superTravel.abort();
      this.lastTravelFrame = null;
      this.camera.near = 0.08;
      this.camera.far = 25000;
      if (!this.renderer.xr.isPresenting) this.camera.updateProjectionMatrix();
    }
    this.syncScenarioWorldObjects();
    const cfg = AIRCRAFT_CONFIGS[this.settings.aircraftId];
    const coords = this.getSelectedCoords();
    const scenario = this.settings.launchScenario;
    const isPlanetary = this.settings.celestialBody !== 'earth';
    const useOrigin = this.world.isUsingGoogleTiles || isPlanetary;
    const isColdStrict =
      this.settings.coldAndDark && this.settings.flightMode === 'cockpit_strict';

    let startPos: THREE.Vector3;
    let headingDeg = coords.headingDeg;
    let startOnGround = false;
    let startCold = false;

    if (scenario === 'lunar_lander' && isPlanetary) {
      const groundHere = this.world.sampleSurfaceAt(0, 0) ?? 0;
      startPos = new THREE.Vector3(0, groundHere + 180, 0);
      headingDeg = 0;
    } else if (scenario === 'carrier') {
      const cSpawn = this.specialOps.getCarrierCatapultSpawn(cfg.gearHeightM);
      if (this.settings.flightMode === 'arms_out') {
        startPos = cSpawn.position.clone().add(new THREE.Vector3(0, 14, 95));
        headingDeg = cSpawn.headingDeg;
      } else {
        startPos = cSpawn.position;
        headingDeg = cSpawn.headingDeg;
        startOnGround = true;
        startCold = isColdStrict;
      }
    } else if (scenario === 'bush_strip') {
      const bSpawn = this.specialOps.getBushStripSpawn(cfg.gearHeightM);
      if (this.settings.flightMode === 'arms_out') {
        startPos = bSpawn.position.clone().add(new THREE.Vector3(0, 18, 80));
        headingDeg = bSpawn.headingDeg;
      } else {
        startPos = bSpawn.position;
        headingDeg = bSpawn.headingDeg;
        startOnGround = true;
        startCold = isColdStrict;
      }
    } else if (scenario === 'runway' || (scenario !== 'free_flight' && isColdStrict)) {
      if (this.settings.flightMode === 'arms_out') {
        startPos = new THREE.Vector3(
          0,
          this.world.isUsingGoogleTiles ? coords.startAltM : 360,
          this.world.isUsingGoogleTiles ? 0 : 450
        );
        headingDeg = this.world.isUsingGoogleTiles ? coords.headingDeg : 345;
      } else {
        startOnGround = true;
        startCold = isColdStrict;
        this.world.setProceduralRunwayVisible(true);
        // Spawn solidly lined up on Runway 36 tarmac in BOTH Google 3D Maps & Procedural Bay!
        startPos = new THREE.Vector3(0, this.world.getRunwaySurfaceY() + cfg.gearHeightM, 190);
        headingDeg = 0;
      }
    } else {
      // Airborne scenic launch facing the bay/city/bridge & first Sky-Ring!
      startPos = new THREE.Vector3(
        0,
        useOrigin ? coords.startAltM : 360,
        useOrigin ? 0 : 450
      );
      headingDeg = useOrigin ? coords.headingDeg : 345;
    }

    this.world.resetGroundSample();
    this.interactor.hotas.resetThrottleLatch();
    this.skyCourse.resetRace();
    this.specialOps.resetOpsState();
    this.bushfire.setAircraftCapacity(this.settings.aircraftId, this.isSupermanActive());
    if (scenario === 'pathway') {
      this.pathwayAutopilot.loadPathway(this.settings.pathwayId);
      const pose = this.pathwayAutopilot.getStartPose();
      startPos = new THREE.Vector3(0, pose.startAltM, 0);
      headingDeg = pose.headingDeg;
      this.lastPathwayTel = null;
    } else {
      this.lastPathwayTel = null;
    }
    if (scenario === 'bushfire') {
      this.bushfire.configureForLocation({
        isGoogleTiles: this.world.isUsingGoogleTiles,
        originLat: coords.lat,
        originLon: coords.lon,
        baseElevationM: coords.baseElevationM,
        getProceduralHeight: (x, z) => this.world.proceduralTerrainHeight(x, z, false)
      });
      this.bushfire.resetMission(
        startPos,
        headingDeg,
        (x, z) => this.world.sampleSurfaceAt(x, z)
      );
      const firstFireBearing = this.bushfire.getFirstFireBearingDeg();
      if (firstFireBearing !== null) {
        headingDeg = firstFireBearing;
      }
      this.lastFireTel = null;
    } else {
      this.lastFireTel = null;
    }
    if (!this.renderer.xr.isPresenting) {
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
    }
    this.interactor.resetDesktopLook();
    this.interactor.requestSeatRecenter();

    const startHovering = this.isSupermanActive();
    void launchVr;
    this.physics.reset({
      startPos,
      headingDeg,
      coldAndDark: startCold,
      startOnGround,
      supermanMode: this.isSupermanActive(),
      startHovering,
      controls: this.controls
    });
    if (isPlanetary && this.settings.flightMode !== 'arms_out') {
      const isVacuumBody = !PLANET_CONFIGS[this.settings.celestialBody].hasAtmosphere;
      if (scenario === 'lunar_lander' || isVacuumBody) {
        const approachQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(0, THREE.MathUtils.degToRad(-headingDeg), 0, 'YXZ')
        );
        const initVel =
          scenario === 'lunar_lander'
            ? new THREE.Vector3(0, -1.5, -14)
            : new THREE.Vector3(0, 0, -24);
        initVel.applyQuaternion(approachQuat);
        this.physics.state.velocity.copy(initVel);
        this.physics.state.airspeedMps = initVel.length();
        this.physics.state.airspeedKts = initVel.length() * 1.943844;
        this.controls.throttle = isVacuumBody ? 0.37 : 0.62;
      }
    }
    this.interactor.setInitialSupermanPose(startHovering ? 'hover' : 'superman');
    this.lastSupermanPose = startHovering ? 'hover' : 'superman';
    this.lastSupermanBoost = false;
    this.lastSupermanBoostNorm = 0;
    this.lastSupermanSpeedKmh = this.isSupermanActive() && !startHovering ? 1000 : 0;

    if (this.aircraftRig) {
      this.aircraftRig.root.position.copy(this.physics.state.position);
      this.aircraftRig.root.quaternion.copy(this.physics.state.quaternion);
    }
    if (this.settings.aircraftId === 'heart_of_gold' && this.simRunning) {
      const b = this.settings.celestialBody;
      this.triggerMarvinChat(b === 'earth' ? 'launch' : b, false);
    }
  }

  private tick(_time?: number, xrFrame?: XRFrame): void {
    const now = performance.now();
    const rawDt = Math.max((now - this.prevTime) / 1000, 0.001);
    const dt = Math.min(rawDt, 0.05);
    this.prevTime = now;

    const cfg = AIRCRAFT_CONFIGS[this.settings.aircraftId];
    const micLevel = this.voiceMic.update(dt);

    // Keep Web Gamepad API polled even on the Hangar / HOTAS Setup modal so plug-in & live axis bars work immediately!
    if (!this.hotasModal.classList.contains('hidden')) {
      this.interactor.hotas.poll();
      this.updateHotasModalUi(false);
    } else if (
      !this.menuModal.classList.contains('hidden') ||
      !this.pathwayBuilderModal.classList.contains('hidden') ||
      !this.helpModal.classList.contains('hidden')
    ) {
      this.interactor.hotas.poll();
    }

    try {
      // Lock Quest 2 VR viewpoint cleanly into the pilot's seat (auto-calibrate + seated tether!)
      const recentered = this.interactor.updateSeatedVrPose(xrFrame);
      if (recentered) {
        sendVrLog('vr_seat_recentered', { aircraft: this.settings.aircraftId });
      }

      if (
        this.simRunning &&
        !this.enteringVr &&
        this.menuModal.classList.contains('hidden') &&
        this.pathwayBuilderModal.classList.contains('hidden') &&
        this.helpModal.classList.contains('hidden')
      ) {
        if (this.superTravel.active) {
          this.interactor.updateDesktopLookOnly(dt);
          const tf = this.superTravel.update(dt);
          this.lastTravelFrame = tf;
          if (tf.bodySwitched) {
            this.setCelestialBody(tf.targetBody, true);
            this.loadSelectedWorld(false);
            this.refreshEnvironment(true);
          }
          this.world.recenterGoogleOrigin(tf.lat, tf.lon, tf.baseElevationM);

          const s = this.physics.state;
          const prevAlt = s.position.y;
          const clampedTravelAlt = Math.max(8, tf.altitudeM);
          s.position.set(0, clampedTravelAlt, 0);
          this._travelEuler.set(tf.pitchRad, THREE.MathUtils.degToRad(-tf.bearingDeg), 0, 'YXZ');
          s.quaternion.setFromEuler(this._travelEuler);
          this._travelFwd.set(0, 0, -1).applyQuaternion(s.quaternion);
          s.velocity.copy(this._travelFwd).multiplyScalar(tf.speedMps);
          s.airspeedMps = tf.speedMps;
          s.airspeedKts = tf.speedMps * 1.943844;
          s.altitudeM = tf.altitudeM;
          s.altitudeFt = tf.altitudeM * 3.28084;
          s.aglM = Math.max(0, tf.altitudeM);
          s.headingDeg = tf.bearingDeg;
          s.verticalSpeedFpm = ((tf.altitudeM - prevAlt) / Math.max(0.001, dt)) * 196.8504;
          s.mach = tf.speedMps / 340.3;
          s.warnings.length = 0;
          s.cautions.length = 0;

          // Watch time zones shift live solar lighting across continents!
          this.travelSolarAccum += dt;
          if (this.travelSolarAccum >= 0.45 && this.settings.lightingMode === 'live') {
            this.travelSolarAccum = 0;
            this.currentSolar = computeSolarState(tf.lat, tf.lon, 'live', this.settings.customTimeHour);
            this.world.applyEnvironment(this.currentSolar, this.currentWeather);
          }

          if (!this.pureMapView) {
            this._vSpeedDir.set(0, 0, -1);
            this.speedLines.root.quaternion.identity();
            this.speedLines.root.position.copy(this.camera.position);
          }
          const travelBoost = THREE.MathUtils.clamp(
            Math.log10(Math.max(150, tf.speedMps * 3.6) / 150) / 3.2,
            0,
            1
          );
          const isHogWarp = this.settings.aircraftId === 'heart_of_gold';
          this.speedLines.update(dt, tf.speedMps, !this.pureMapView && !tf.isInterplanetary, travelBoost);
          const samePlanetHogFlash =
            !tf.isInterplanetary && isHogWarp && (tf.progress < 0.18 || tf.progress > 0.86);
          if (tf.isInterplanetary) {
            this.warpCutscene.update(dt, this.camera.position, {
              active: !this.pureMapView && tf.warpIntensity > 0.005,
              intensity: tf.warpIntensity,
              plaidMix: tf.plaidMix,
              flash: tf.warpFlash,
              fromBody: tf.fromBody,
              targetBody: tf.targetBody,
              improbabilityMode: isHogWarp
            });
            if (tf.plaidMix > 0.25 && !this.plaidAudioTriggered) {
              this.plaidAudioTriggered = true;
              if (isHogWarp) this.audio.playImprobabilityJump();
              else this.audio.playLudicrousPlaidWarp();
            }
            if (tf.cutsceneBanner) {
              this.fallbackBannerText = isHogWarp
                ? '🛸 INFINITE IMPROBABILITY DRIVE · 2^276,709 : 1'
                : tf.cutsceneBanner;
              this.fallbackBannerTimer = 0.5;
            }
          } else if (samePlanetHogFlash) {
            const flashAmt =
              tf.progress < 0.18
                ? Math.sin((tf.progress / 0.18) * Math.PI)
                : Math.sin(((tf.progress - 0.86) / 0.14) * Math.PI);
            this.warpCutscene.update(dt, this.camera.position, {
              active: !this.pureMapView && flashAmt > 0.04,
              intensity: flashAmt * 0.72,
              plaidMix: flashAmt * 0.88,
              flash: flashAmt * 0.35,
              fromBody: tf.fromBody,
              targetBody: tf.targetBody,
              improbabilityMode: true
            });
          } else {
            this.warpCutscene.hide();
          }
          this.audio.update(
            s,
            false,
            false,
            this.currentWeather.rainIntensity,
            true,
            tf.phase === 'cruising'
          );

          if (tf.arrived && this.superTravel.dest) {
            this.finishSuperTravel(
              tf.lat,
              tf.lon,
              this.superTravel.dest,
              tf.altitudeM,
              this.superTravel.fromSpeedMps,
              tf.bearingDeg,
              false
            );
          }
        } else {
        this.warpCutscene.hide();
        const catapultKey = this.interactor.consumeOneShotKey('KeyC');
        const supermanActive = this.isSupermanActive();
        this.interactor.setPathwayAutopilotActive(
          this.settings.launchScenario === 'pathway' && !this.pathwayAutopilot.isPaused()
        );
        const { armsInput } = this.interactor.update(
          dt,
          this.settings.flightMode,
          cfg,
          this.controls,
          this.physics.state,
          micLevel,
          this.voiceMic.enabled,
          supermanActive,
          this.pureMapView
        );

        const opsSurfaceY = this.specialOps.sampleSurfaceHeight(
          this.physics.state.position.x,
          this.physics.state.position.z,
          this.physics.state.position.y
        );
        const groundY = this.world.getGroundHeight(
          this.physics.state.position.x,
          this.physics.state.position.z,
          this.physics.state.position.y,
          dt,
          opsSurfaceY
        );

        this.physics.step(dt, this.controls, groundY, armsInput, rawDt, this.currentWeather);

        // Hard anti-underground floor guard across ALL worlds & modes (Earth, Moon, Mars, Titan, Enceladus, Europa, Magrathea)
        const hardFloorY = groundY + (supermanActive ? 4.0 : cfg.gearHeightM);
        if (this.physics.state.position.y < hardFloorY) {
          this.physics.state.position.y = hardFloorY;
          if (this.physics.state.velocity.y < 0) {
            this.physics.state.velocity.y = 0;
          }
        }

        if (this.settings.launchScenario === 'pathway') {
          this.lastPathwayTel = this.pathwayAutopilot.update(
            dt,
            this.physics.state,
            this.controls,
            armsInput,
            supermanActive,
            this.renderer.xr.isPresenting,
            groundY,
            (x, z) => this.world.sampleSurfaceAt(x, z)
          );
        } else {
          this.lastPathwayTel = null;
        }

        // Live 3D-Tiles ground guard after Super-Superman arrival so sharp peaks (e.g. Yakushima) never clip underground
        if (this.postTravelGroundGuardTimer > 0) {
          this.postTravelGroundGuardTimer = Math.max(0, this.postTravelGroundGuardTimer - dt);
          const surfY = this.world.sampleSurfaceAt(
            this.physics.state.position.x,
            this.physics.state.position.z
          );
          if (
            surfY !== null &&
            this.physics.state.position.y < surfY + Math.max(80, this.postTravelTargetAglM * 0.45)
          ) {
            const safeY = surfY + this.postTravelTargetAglM;
            this.physics.state.position.y = THREE.MathUtils.lerp(
              this.physics.state.position.y,
              safeY,
              1 - Math.exp(-dt * 8)
            );
            if (this.physics.state.velocity.y < 0) {
              this.physics.state.velocity.y = 0;
            }
          }
        }

        // Seamless zero-quota floating-origin globe recentering (12 km on smaller Moon/Mars, 20 km on Earth!)
        const recenterDistM =
          this.settings.celestialBody === 'earth'
            ? 20000
            : Math.max(4000, Math.min(12000, Math.round(getPlanetRadiusM(this.settings.celestialBody) * 0.015)));
        if (
          (this.world.isUsingGoogleTiles || this.settings.celestialBody !== 'earth') &&
          !this.lastTravelFrame &&
          Math.hypot(this.physics.state.position.x, this.physics.state.position.z) > recenterDistM
        ) {
          const curGeo = this.getCurrentWorldLatLon();
          const lat = curGeo.lat;
          const lon = curGeo.lon;
          const d2 =
            this.physics.state.position.x * this.physics.state.position.x +
            this.physics.state.position.z * this.physics.state.position.z;
          const rBody = getPlanetRadiusM(this.settings.celestialBody);
          if (this.settings.celestialBody !== 'earth') {
            this.physics.state.position.y += d2 / (2 * rBody);
          }
          // Parallel-transport heading & velocity across meridian convergence / pole crossings
          // so the nose stays locked on the exact same physical terrain straight ahead!
          if (Math.abs(curGeo.deltaYawRad) > 1e-5) {
            const yAxis = new THREE.Vector3(0, 1, 0);
            const qRot = new THREE.Quaternion().setFromAxisAngle(yAxis, curGeo.deltaYawRad);
            this.physics.state.quaternion.premultiply(qRot).normalize();
            this.physics.state.velocity.applyAxisAngle(yAxis, curGeo.deltaYawRad);
          }
          this.world.recenterGoogleOrigin(lat, lon, curGeo.baseElevationM);
          this.world.shiftCloudScroll(this.physics.state.position.x, this.physics.state.position.z);
          this.physics.state.position.x = 0;
          this.physics.state.position.z = 0;
          this.world.resetGroundSample();
          if (this.settings.launchScenario === 'pathway') {
            this.pathwayAutopilot.onOriginRecentered(lat, lon, curGeo.baseElevationM);
          }
          if (this.settings.lightingMode === 'live') {
            this.currentSolar = computeSolarState(lat, lon, 'live', this.settings.customTimeHour);
            this.world.applyEnvironment(this.currentSolar, this.currentWeather);
          }
        }

        const sm = armsInput?.superman;
        const smBoostNorm = supermanActive && sm ? sm.boostNorm : 0;
        const smBoostActive = supermanActive && smBoostNorm > 0.65;
        if (supermanActive && sm) {
          if (smBoostActive && !this.lastSupermanBoost) {
            this.audio.playSonicBoom();
          }
          if (
            sm.pose === 'hover' &&
            this.lastSupermanPose !== 'hover' &&
            this.physics.state.airspeedMps > 38
          ) {
            this.audio.playHoverBrake();
          }
          this.lastSupermanPose = sm.pose;
          this.lastSupermanBoost = smBoostActive;
          this.lastSupermanBoostNorm = smBoostNorm;
          this.lastSupermanSpeedKmh = this.physics.state.airspeedMps * 3.6;
        } else {
          this.lastSupermanBoost = false;
          this.lastSupermanBoostNorm = 0;
        }

        if (supermanActive && !this.pureMapView && this.physics.state.airspeedMps >= 50) {
          this._vSpeedDir.copy(this.physics.state.velocity).normalize();
          if (this.aircraftRig) {
            this._invRigQuat.copy(this.aircraftRig.root.quaternion).invert();
            this._vSpeedDir.applyQuaternion(this._invRigQuat);
          }
          this._invRigQuat.copy(this.interactor.xrRig.quaternion).invert();
          this._vSpeedDir.applyQuaternion(this._invRigQuat).normalize();
          if (this._vSpeedDir.dot(this._zNeg) < -0.999) {
            this.speedLines.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
          } else {
            this.speedLines.root.quaternion.setFromUnitVectors(this._zNeg, this._vSpeedDir);
          }
          this.speedLines.root.position.copy(this.camera.position);
        }
        this.speedLines.update(dt, this.physics.state.airspeedMps, supermanActive && !this.pureMapView, smBoostNorm);

        if (catapultKey && this.lastOpsStatus?.onCatapult) {
          this.fireCarrierCatapult();
        } else if (catapultKey && this.settings.launchScenario === 'bushfire' && !this.pureMapView) {
          this.bushfire.togglePayload();
          this.syncFirePayloadBtn();
        }
        this.lastOpsStatus = this.specialOps.update(
          dt,
          this.physics.state.position,
          this.physics.state.velocity,
          this.physics.state.onGround,
          this.controls.throttle,
          this.controls.parkingBrake,
          this.physics.state.engineRunning,
          catapultKey,
          this.currentWeather.windDirDeg,
          this.currentWeather.windSpeedMps
        );
        this.lastCourseTel = this.skyCourse.update(dt, this.physics.state.position);
        if (this.settings.launchScenario === 'bushfire' && !this.pureMapView) {
          this.bushfire.setAircraftCapacity(this.settings.aircraftId, supermanActive);
          const dropHeld =
            this.interactor.isKeyHeld('KeyZ') ||
            (this.settings.flightMode !== 'arms_out' && this.interactor.isKeyHeld('Space')) ||
            this.vrFireDropHeld ||
            this.interactor.isHotasWaterDropHeld();
          this.lastFireTel = this.bushfire.update(
            dt,
            this.physics.state.position,
            this.physics.state.velocity,
            this.physics.state.aglM,
            groundY,
            this.currentWeather.windDirDeg,
            this.currentWeather.windSpeedMps,
            dropHeld,
            (x, z) => this.world.sampleSurfaceAt(x, z)
          );
        } else {
          this.lastFireTel = null;
        }
        if (this.settings.launchScenario === 'lunar_lander' && this.settings.celestialBody !== 'earth') {
          const padGroundY = this.world.sampleSurfaceAt(0, -240) ?? groundY;
          this.lastPlanetaryTel = this.planetaryOps.update(
            dt,
            this.physics.state,
            this.controls.throttle,
            padGroundY,
            this.physics.justTouchedDown,
            this.physics.lastTouchdownVSpeedMps,
            this.physics.lastTouchdownHSpeedMps
          );
        } else {
          this.lastPlanetaryTel = null;
        }
        this.lastTrafficSummary = this.airTraffic.update(
          dt,
          this.physics.state.position,
          this.world.isUsingGoogleTiles
        );

        if (this.physics.justTouchedDown) {
          this.audio.playTouchdown();
        }
        this.audio.update(
          this.physics.state,
          this.settings.flightMode === 'arms_out' && this.voiceMic.enabled,
          this.physics.isCranking,
          this.currentWeather.rainIntensity,
          supermanActive,
          smBoostActive
        );
        const activePreset = LOCATION_PRESETS[this.settings.locationId];
        this.audio.tickAmbientAtc(dt, {
          locationId: this.settings.locationId,
          cityLabel: this.getCityDisplayName(),
          celestialBody: this.settings.celestialBody,
          isHeartOfGold: this.settings.aircraftId === 'heart_of_gold',
          isAustralia: Boolean(activePreset?.isAustralia),
          isUk: Boolean(activePreset?.isUk),
          isGoogleTiles: this.world.isUsingGoogleTiles,
          windDirDeg: this.currentWeather.windDirDeg,
          windKts: Math.round(this.currentWeather.windSpeedMps * 1.94384),
          weatherLabel: this.currentWeather.label,
          altitudeFt: this.physics.state.altitudeFt,
          callsigns: this.lastTrafficSummary.callsigns,
          onCarrier: this.lastOpsStatus.onCarrierDeck
        });

        // Update falling Sperm Whale & Bowl of Petunias graphic event!
        const impRes = this.improbabilityEvents.update(
          dt,
          this.physics.state.position,
          this.physics.state.quaternion,
          this.physics.state.velocity,
          (x, z) => this.world.sampleSurfaceAt(x, z) ?? groundY
        );
        if (impRes.whaleDiveJustStarted) {
          this.audio.playWhaleDiveWhistle(2.6);
        }
        if (impRes.speakRequest) {
          const req = impRes.speakRequest;
          this.audio.speakWhaleLine(
            req.text,
            req.isPetunia,
            () => this.improbabilityEvents.notifySpeechFinished(req.token),
            { rate: req.rate, pitch: req.pitch }
          );
        }
        if (impRes.bannerText) {
          this.fallbackBannerText = impRes.bannerText;
          this.fallbackBannerTimer = 4.5;
        }
        if (impRes.whaleImpactJustHappened) {
          this.audio.playWhaleImpactSplat();
          this.fallbackBannerText = '💥 WHALE IMPACT! Ground did NOT want to be friends.';
          this.fallbackBannerTimer = 4.5;
        }
        if (impRes.petuniaImpactJustHappened) {
          this.audio.playPetuniaShatter();
          this.fallbackBannerText = '🪴 *CRASH!* Poor Bowl of Petunias... not again.';
          this.fallbackBannerTimer = 4.5;
          this.marvinFollowupTimer = 1.35;
          this.marvinFollowupContext = 'whale_splat';
        }
        if (impRes.cameraShake > 0.01 && !this.renderer.xr.isPresenting) {
          const amp = impRes.cameraShake * 0.14;
          this.interactor.xrRig.position.x += (Math.random() - 0.5) * amp;
          this.interactor.xrRig.position.y += (Math.random() - 0.5) * amp;
        }
        if (this.marvinFollowupTimer > 0 && this.marvinFollowupContext) {
          this.marvinFollowupTimer -= dt;
          if (this.marvinFollowupTimer <= 0) {
            const ctx = this.marvinFollowupContext;
            this.marvinFollowupContext = null;
            this.audio.endWhaleEvent();
            this.triggerMarvinChat(ctx, false);
          }
        }
        }
      }

      if (this.fallbackBannerTimer > 0) {
        this.fallbackBannerTimer = Math.max(0, this.fallbackBannerTimer - dt);
        if (this.fallbackBannerTimer === 0) this.fallbackBannerText = '';
      }

      // Periodically keep live local sun synced during long flights
      if (this.settings.lightingMode === 'live') {
        this.liveSunAccum += dt;
        if (this.liveSunAccum >= 15) {
          this.liveSunAccum = 0;
          this.refreshEnvironment(false);
        }
      }

      const inVr = this.renderer.xr.isPresenting;

      if (this.aircraftRig) {
        this.aircraftRig.root.position.copy(this.physics.state.position);
        this.aircraftRig.root.quaternion.copy(this.physics.state.quaternion);
        this.aircraftRig.updateVisuals(
          dt,
          this.physics.state,
          this.controls,
          this.settings.flightMode,
          inVr,
          this.world.getNightFactor()
        );

        this.vrPlaque.root.visible = inVr && !this.pureMapView;
        this.vrGuideCard.root.visible = inVr && !this.pureMapView && this.vrGuideCard.active;

        // Left-wrist launcher badge (glows & becomes zappable when palm faces eyes!)
        if (inVr && !this.pureMapView && !this.vrQuickPalette.visible) {
          const leftCtrl = this.interactor.getControllerByHand('left');
          if (leftCtrl && this.vrWristMountedOn !== leftCtrl) {
            this.vrWristMountedOn?.remove(this.vrQuickPalette.wristBadgeMesh);
            leftCtrl.add(this.vrQuickPalette.wristBadgeMesh);
            this.vrQuickPalette.wristBadgeMesh.position.set(0.06, 0.055, 0.03);
            this.vrQuickPalette.wristBadgeMesh.rotation.set(-0.55, 0.3, 0);
            this.vrWristMountedOn = leftCtrl;
          }
          if (this.interactor.getLeftControllerWorldPose(this._wristPos, this._wristQuat)) {
            this.camera.getWorldPosition(this._camWorldPos);
            this._wristUp.set(0, 1, 0).applyQuaternion(this._wristQuat);
            this._toCam.subVectors(this._camWorldPos, this._wristPos).normalize();
            const lookingAtWrist = this._wristUp.dot(this._toCam) > 0.35;
            this.vrQuickPalette.wristBadgeMesh.visible = true;
            this.vrQuickPalette.drawWristBadge(lookingAtWrist);
          }
        } else {
          this.vrQuickPalette.wristBadgeMesh.visible = false;
        }
        if (inVr && this.vrQuickPalette.visible) {
          this.syncVrQuickPaletteState();
        }
        if (inVr && !this.pureMapView) {
          const headPose = this.interactor.getVrHeadRigPose();
          if (!this.vrHudFollowInitialized) {
            this.vrHudFollowYaw = headPose.yaw;
            this.vrHudFollowInitialized = true;
          } else {
            let yawDiff = headPose.yaw - this.vrHudFollowYaw;
            yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
            this.vrHudFollowYaw += yawDiff * (1 - Math.exp(-dt * 6.5));
          }
          this.orientVrOverheadCards(
            headPose.eyePos.x,
            headPose.eyePos.y,
            headPose.eyePos.z,
            this.vrHudFollowYaw,
            headPose.panelHorizDist,
            headPose.panelUpOffset,
            headPose.draggingPanel
          );
          const tInfo = this.world.getTilesLoadProgress();
          const units = this.settings.unitSystem;
          const courseHint =
            this.lastCourseTel?.active && !this.lastCourseTel.finished
              ? `Gate ${this.lastCourseTel.currentGate + 1}/${this.lastCourseTel.totalGates} · ${formatDistanceKm(
                  this.lastCourseTel.distToNextM / 1000,
                  units,
                  1
                )} HDG ${Math.round(this.lastCourseTel.bearingDeg)}°`
              : '';
          const tileHint = tInfo.active
            ? `3D: ${tInfo.visibleCount} vis · ${tInfo.cachedMb}MB${
                tInfo.downloading > 0 ? ` · ${tInfo.downloading} dl` : ''
              }`
            : 'Procedural Bay Scenery';
          const envShort = `${this.currentWeather.label} · ${this.currentSolar.timeLabel}`;
          const tf = this.lastTravelFrame;
          const travelHint = tf
            ? `TO ${tf.destName.toUpperCase()} · ${formatDistanceKm(
                tf.remainingKm,
                units,
                0
              )} · ${formatHighSpeed(tf.speedMps, units)}`
            : '';
          const pttHint = this.voiceNav.isListening
            ? '🎙️ LISTENING… (Release Grip to Send)'
            : '';
          const fireHint =
            this.lastFireTel?.active
              ? this.lastFireTel.allContained
                ? `ALL ${this.lastFireTel.totalFires} FIRES CONTAINED!`
                : `🔥 ${this.lastFireTel.containedCount}/${this.lastFireTel.totalFires} · ${Math.round(
                    this.lastFireTel.tankLitres
                  ).toLocaleString()}/${this.lastFireTel.tankCapacityL.toLocaleString()}L ${
                    this.lastFireTel.payloadType === 'retardant' ? 'RET' : 'H2O'
                  }${
                    this.lastFireTel.tankLitres <= 5
                      ? ` · REFILL ${Math.round(this.lastFireTel.refillBearingDeg)}°`
                      : ` · ${this.lastFireTel.nearestFireName} ${Math.round(
                          this.lastFireTel.nearestFireBearingDeg
                        )}°`
                  }`
              : '';
          const pwHint =
            this.lastPathwayTel?.active
              ? `🗺️ ${this.lastPathwayTel.pathwayName.slice(0, 22).toUpperCase()} · ${
                  this.lastPathwayTel.isLoop ? `🔁 L${this.lastPathwayTel.lapCount} · ` : ''
                }${this.lastPathwayTel.progressPct}% · ${formatSpeed(
                  this.lastPathwayTel.targetSpeedKmh / 3.6,
                  units
                )} · AGL ${formatAltitude(this.lastPathwayTel.targetAglM, units)} · ${this.lastPathwayTel.status
                  .replace('_', ' ')
                  .toUpperCase()}`
              : '';
          const bannerHint =
            pttHint ||
            travelHint ||
            this.fallbackBannerText ||
            this.guideBannerHint ||
            this.lastPathwayTel?.bannerText ||
            this.lastFireTel?.bannerText ||
            this.lastOpsStatus?.bannerText ||
            this.lastCourseTel?.lastEventText ||
            '';
          this.vrPlaque.update(
            dt,
            this.settings.flightMode,
            bannerHint || this.interactor.activeStatusHint || pwHint || fireHint || courseHint || tileHint,
            this.voiceMic.enabled,
            micLevel,
            this.physics.state.warnings[0] || this.physics.state.cautions[0] || '',
            Math.round(this.settings.seatHeightOffsetM * 100),
            envShort,
            {
              active: this.isSupermanActive(),
              pose: this.lastSupermanPose,
              speedKmh: this.physics.state.airspeedMps * 3.6,
              boostNorm: this.lastSupermanBoostNorm,
              units,
              altitudeM: this.physics.state.altitudeM,
              headingDeg: this.physics.state.headingDeg,
              verticalSpeedMps: this.physics.state.velocity.y
            },
            this.settings.launchScenario === 'pathway' && !this.pathwayAutopilot.isPaused()
          );
        }
      }

      // In-VR High-G blackout / redout feedback
      if (inVr && !this.pureMapView) {
        const s = this.physics.state;
        if (s.blackoutAlpha > 0.02) {
          this.vrVignetteMesh.visible = true;
          this.vrVignetteMat.color.setHex(0x000000);
          this.vrVignetteMat.opacity = s.blackoutAlpha * 0.85;
        } else if (s.redoutAlpha > 0.02) {
          this.vrVignetteMesh.visible = true;
          this.vrVignetteMat.color.setHex(0x990000);
          this.vrVignetteMat.opacity = s.redoutAlpha * 0.7;
        } else {
          this.vrVignetteMesh.visible = false;
        }
      } else {
        this.vrVignetteMesh.visible = false;
      }

      this.landmarkPins.update(
        dt,
        this.physics.state.position,
        this.world.getOriginCoords(),
        (x, z) => this.world.sampleSurfaceAt(x, z)
      );
      this.placeLabels.update(
        dt,
        this.camera,
        this.world.getOriginCoords(),
        this.physics.state.position,
        (x, z) => this.world.sampleSurfaceAt(x, z)
      );
      const planetR = getPlanetRadiusM(this.settings.celestialBody);
      const altM = Math.max(0, this.physics.state.position.y);
      const horizonDist = Math.sqrt(altM * altM + 2 * planetR * altM);
      const desiredFar = Math.min(
        2500000,
        Math.max(200000, Math.ceil((horizonDist * 1.35) / 25000) * 25000)
      );
      const desiredNear = this.settings.hideAircraft
        ? inVr
          ? altM > 8000
            ? 0.22
            : 0.15
          : Math.min(8.0, 0.15 + altM * 0.00012)
        : 0.12;
      if (this.camera.far !== desiredFar || Math.abs(this.camera.near - desiredNear) > 0.005) {
        this.camera.near = desiredNear;
        this.camera.far = desiredFar;
        this.camera.updateProjectionMatrix();
      }
      this.world.update(
        dt,
        this.physics.state.position,
        this.physics.state.velocity,
        Boolean(this.lastTravelFrame?.highAltCruise),
        this.lastTravelFrame ? this.lastTravelFrame.speedMps : 0,
        this.isSupermanActive() ? this.physics.state.airspeedMps : 0
      );
      if (!inVr) {
        this.hudAccum += dt;
        if (this.hudAccum >= 0.065) {
          this.hudAccum = 0;
          this.updateHudDom(micLevel);
        }
      }
    } catch (err) {
      console.error('Sim tick error:', err);
      sendVrLog('tick_error', { error: err instanceof Error ? err.message : String(err) });
    }

    this.renderer.render(this.scene, this.camera);

    if (xrFrame) {
      this.xrFrameCount++;
      if (this.xrFrameCount === 1 || this.xrFrameCount === 60 || this.xrFrameCount === 240 || this.xrFrameCount === 500) {
        const gl = this.renderer.getContext();
        const refSpace = this.renderer.xr.getReferenceSpace();
        const pose = refSpace ? xrFrame.getViewerPose(refSpace) : null;
        sendVrLog('xr_frame', {
          frame: this.xrFrameCount,
          hasPose: Boolean(pose),
          views: pose ? pose.views.length : 0,
          glError: gl.getError(),
          acPos: this.physics.state.position.toArray().map((n) => Math.round(n)),
          tiles: this.world.getDebugStats()
        });
      }
    }
  }

  private updateHudDom(micLevel: number): void {
    const s = this.physics.state;
    const ops = this.lastOpsStatus;

    // Contextual Catapult Launch button works even in Pure 3D mode when latched on Catapult #1
    this.btnCatapult.classList.toggle('hidden', !Boolean(ops?.onCatapult && !ops.catapultActive));
    const fireTel = this.lastFireTel;
    const showFireControls = Boolean(fireTel && fireTel.active && !this.pureMapView);
    this.btnFireDrop.classList.toggle('hidden', !showFireControls || fireTel!.allContained);
    this.btnFirePayload.classList.toggle('hidden', !showFireControls || fireTel!.allContained);
    this.btnFireNextWave.classList.toggle('hidden', !showFireControls || !fireTel!.allContained);
    if (showFireControls && fireTel) {
      const isRet = fireTel.payloadType === 'retardant';
      const empty = fireTel.tankLitres <= 5;
      this.btnFireDrop.classList.toggle('empty', empty);
      this.btnFireDrop.classList.toggle('retardant', isRet && !empty);
      this.btnFireDrop.textContent = empty
        ? '⚠️ REFILL TANK'
        : isRet
        ? '🟥 DROP RET (Z)'
        : '💧 DROP (Z)';
      this.btnFirePayload.classList.toggle('retardant', isRet);
      this.btnFirePayload.textContent = isRet ? '🟥 Retardant' : '💧 Water';
    }

    // G-Force blackout / redout vignette applies even in Pure 3D Cockpit mode
    if (s.blackoutAlpha > 0.02) {
      this.gforceOverlay.style.background = `radial-gradient(circle, rgba(0,0,0,${(
        s.blackoutAlpha * 0.45
      ).toFixed(2)}) 25%, rgba(0,0,0,${s.blackoutAlpha.toFixed(2)}) 100%)`;
    } else if (s.redoutAlpha > 0.02) {
      this.gforceOverlay.style.background = `radial-gradient(circle, rgba(180,0,0,${(
        s.redoutAlpha * 0.35
      ).toFixed(2)}) 30%, rgba(160,0,0,${s.redoutAlpha.toFixed(2)}) 100%)`;
    } else {
      this.gforceOverlay.style.background = 'none';
    }

    if (this.hudOverlay.classList.contains('hidden')) {
      // Only show critical quota fallback notice in Pure 3D mode
      if (this.fallbackBannerText) {
        this.eventBanner.textContent = this.fallbackBannerText;
        this.eventBanner.classList.remove('hidden');
      } else {
        this.eventBanner.classList.add('hidden');
      }
      return;
    }

    const units = this.settings.unitSystem;
    const superman = this.isSupermanActive();
    const tf = this.lastTravelFrame;
    if (tf) {
      this.hudIas.textContent = formatHighSpeed(tf.speedMps, units);
      this.hudThr.textContent = tf.phase.toUpperCase();
    } else if (superman) {
      const kmh = Math.round(s.airspeedMps * 3.6);
      this.hudIas.textContent = formatSpeed(s.airspeedMps, units);
      this.hudThr.textContent =
        this.lastSupermanPose === 'hover'
          ? 'HOVER'
          : this.lastSupermanBoost
          ? kmh >= 90000
            ? 'WARP 100K'
            : kmh >= 6000
            ? 'HYPERSONIC'
            : 'BOOST RAMP'
          : this.lastSupermanPose === 'glide'
          ? 'GLIDE'
          : '1000 CRUISE';
    } else {
      this.hudIas.textContent = formatSpeed(s.airspeedMps, units);
      this.hudThr.textContent = `${Math.round(this.controls.throttle * 100)}%${s.afterburnerActive ? ' AB' : ''}`;
    }
    this.hudAlt.textContent = formatAltitude(s.altitudeM, units);
    this.hudHdg.textContent = `${Math.round(s.headingDeg).toString().padStart(3, '0')}°`;
    this.hudVsi.textContent = formatVsi(s.velocity.y, units);
    this.hudG.textContent = `${s.gForce.toFixed(1)}G · ${s.aoaDeg.toFixed(0)}°`;

    const tileInfo = this.world.getTilesLoadProgress();
    if (tileInfo.active) {
      const pct = Math.round(tileInfo.progress * 100);
      this.hudSceneryBadge.textContent =
        pct < 99 ? `GOOGLE 3D · ${pct}%` : `GOOGLE 3D (${this.settings.tilesQuality.toUpperCase()})`;
    }

    // Warnings & Cautions pills
    const pills: string[] = [];
    for (const w of s.warnings) pills.push(`<span class="warn-pill">${w}</span>`);
    for (const c of s.cautions) pills.push(`<span class="warn-pill caution">${c}</span>`);
    const html = pills.join('');
    if (this.hudWarnings.innerHTML !== html) {
      this.hudWarnings.innerHTML = html;
    }

    // Arms-Out / Superman HUD bar
    if (superman) {
      const kmh = Math.round(s.airspeedMps * 3.6);
      const speedText = formatSpeed(s.airspeedMps, units);
      const machStr = kmh >= 1225 ? ` (M${(kmh / 1225).toFixed(1)})` : '';
      const zoomFactor =
        Math.tan(THREE.MathUtils.degToRad(36)) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
      const zoomTag = Math.abs(this.camera.fov - 72) > 2.5 ? ` · 👁 ${zoomFactor.toFixed(1)}×` : '';
      this.armsHudTitle.textContent =
        (this.lastSupermanPose === 'hover'
          ? `HOVERING · ${speedText}`
          : this.lastSupermanPose === 'glide'
          ? `EAGLE GLIDE · ${speedText}`
          : this.lastSupermanBoost
          ? kmh >= 6000
            ? `HYPERSONIC · ${speedText}${machStr}`
            : `SUPERSONIC · ${speedText}${machStr}`
          : `SUPERMAN · ${speedText}${machStr}`) + zoomTag;
      const pct = this.voiceMic.enabled ? micLevel : supermanSpeedBarFrac(kmh);
      this.micBarFill.style.width = `${Math.round(pct * 100)}%`;
    } else if (this.settings.flightMode === 'arms_out') {
      this.micBarFill.style.width = `${Math.round(micLevel * 100)}%`;
    }

    // Traffic badge
    if (this.lastTrafficSummary) {
      this.hudTrafficBadge.textContent = this.lastTrafficSummary.label;
    }

    // Sky-Rings Race Card + Bushfire Season + Lunar/Mars Lander + Carrier / Bush Ops Status
    const course = this.lastCourseTel;
    const fire = this.lastFireTel;
    const lander = this.lastPlanetaryTel;
    const showFireCard = Boolean(fire && fire.active);
    const showLanderCard = Boolean(lander && lander.active);
    const showMission = Boolean(
      showLanderCard ||
        showFireCard ||
        (course && course.active) ||
        ops?.catapultReadyHint ||
        ops?.meatballStatus ||
        ops?.onBushStrip
    );
    this.missionHudCard.classList.toggle('hidden', !showMission);
    if (showMission) {
      if (showLanderCard && lander) {
        const gradeBadge = lander.grade ? ` · ${lander.grade}` : '';
        this.hudRaceGate.textContent = `${PLANET_CONFIGS[lander.body]?.emoji ?? '🌙'} LANDER · ${lander.siteName}${gradeBadge}`;
        this.hudRaceTimer.textContent = `${lander.vSpeedMps.toFixed(1)} m/s`;
        this.hudRaceNext.textContent = `PAD ${lander.targetDistM} m · HDG ${String(lander.targetBearingDeg).padStart(3, '0')}° · H-SPD ${lander.hSpeedMps.toFixed(1)} m/s · AGL ${Math.round(lander.aglM)} m`;
        this.hudOpsStatus.textContent = lander.statusLine;
        this.hudOpsStatus.classList.remove('hidden');
      } else if (showFireCard && fire) {
        const tankPct =
          fire.tankCapacityL > 0 ? Math.round((fire.tankLitres / fire.tankCapacityL) * 100) : 0;
        const payloadTag = fire.payloadType === 'retardant' ? 'RETARDANT' : 'WATER';
        this.hudRaceGate.textContent = fire.allContained
          ? `🏆 WAVE ${fire.waveNumber} CLEAR (${fire.totalFires}/${fire.totalFires})`
          : `🔥 ${fire.containedCount}/${fire.totalFires} CONTAINED · W${fire.waveNumber}`;
        this.hudRaceTimer.textContent = `${Math.round(fire.tankLitres).toLocaleString()} L (${tankPct}%)`;
        if (fire.isRefilling) {
          this.hudRaceNext.textContent =
            fire.payloadType === 'retardant'
              ? '🟥 REFILLING PHOS-CHEK RETARDANT...'
              : '💧 SCOOPING WATER...';
        } else if (fire.allContained) {
          this.hudRaceNext.textContent = `Dropped ${fire.totalLitresDropped.toLocaleString()} L total · Click Next Outbreak!`;
        } else if (fire.tankLitres <= 5) {
          this.hudRaceNext.textContent = `⚠️ TANK EMPTY · Refill Zone ${formatDistanceKm(
            fire.refillDistM / 1000,
            units,
            2
          )} · HDG ${Math.round(fire.refillBearingDeg).toString().padStart(3, '0')}° (or skim water!)`;
        } else {
          this.hudRaceNext.textContent = `${fire.nearestFireName} (${fire.nearestFireIntensityPct}%) · ${formatDistanceKm(
            fire.nearestFireDistM / 1000,
            units,
            2
          )} · HDG ${Math.round(fire.nearestFireBearingDeg).toString().padStart(3, '0')}° · ${payloadTag}`;
        }
        const fireOpsMsg = fire.isDropping
          ? fire.payloadType === 'retardant'
            ? '🟥 DROPPING PHOS-CHEK RETARDANT!'
            : '💧 DROPPING WATER + WETTING AGENT!'
          : `Refill Zone: ${formatDistanceKm(
              fire.refillDistM / 1000,
              units,
              2
            )} · HDG ${Math.round(fire.refillBearingDeg).toString().padStart(3, '0')}° · Z=Drop · C=Switch`;
        this.hudOpsStatus.textContent = fireOpsMsg;
        this.hudOpsStatus.classList.remove('hidden');
      } else if (course && course.active) {
        const bestStr = course.bestSec ? ` · BEST ${this.skyCourse.formatTime(course.bestSec)}` : '';
        this.hudRaceGate.textContent = course.finished
          ? `COURSE FINISHED${bestStr}`
          : `RING ${course.currentGate + 1}/${course.totalGates} · ${course.courseName}`;
        this.hudRaceTimer.textContent = this.skyCourse.formatTime(course.elapsedSec);
        this.hudRaceNext.textContent = course.finished
          ? 'Reset Flight to race again!'
          : `Next Ring: ${formatDistanceKm(course.distToNextM / 1000, units, 2)} · Bearing ${Math.round(course.bearingDeg)
              .toString()
              .padStart(3, '0')}°${bestStr}`;
        const opsMsg =
          ops?.catapultReadyHint ||
          ops?.meatballStatus ||
          (ops?.onBushStrip ? 'BACKCOUNTRY STOL STRIP · Short-Field Landing Zone' : '');
        this.hudOpsStatus.textContent = opsMsg;
        this.hudOpsStatus.classList.toggle('hidden', !opsMsg);
      } else {
        this.hudRaceGate.textContent = ops?.onCarrierDeck ? 'USS FSZOOM CVN-78' : 'STOL BUSH OPS';
        this.hudRaceTimer.textContent = '';
        this.hudRaceNext.textContent = '';
        const opsMsg =
          ops?.catapultReadyHint ||
          ops?.meatballStatus ||
          (ops?.onBushStrip ? 'BACKCOUNTRY STOL STRIP · Short-Field Landing Zone' : '');
        this.hudOpsStatus.textContent = opsMsg;
        this.hudOpsStatus.classList.toggle('hidden', !opsMsg);
      }
    }

    // Famous Pathways Autopilot live HUD card
    const pwTel = this.lastPathwayTel;
    const showPwCard = Boolean(pwTel && pwTel.active);
    this.pathwayHudCard.classList.toggle('hidden', !showPwCard);
    if (showPwCard && pwTel) {
      this.pathwayHudTitle.textContent = `🗺️ ${pwTel.pathwayName}`;
      this.pathwayStatusPill.textContent = pwTel.status.replace('_', ' ').toUpperCase();
      this.pathwayStatusPill.className = `pathway-status-pill ${pwTel.status}`;
      this.pathwayProgressFill.style.width = `${pwTel.progressPct}%`;
      const nextStr = pwTel.nextLandmark
        ? ` · Next: ${pwTel.nextLandmark} (${formatDistanceKm(pwTel.distToNextLandmarkM / 1000, units, 1)})`
        : '';
      const lapPrefix = pwTel.isLoop ? `🔁 Lap ${pwTel.lapCount} · ` : '';
      this.pathwayHudMeta.textContent = `${lapPrefix}${pwTel.progressPct}% · ${formatDistanceKm(
        pwTel.flownKm,
        units,
        1
      )} / ${formatDistanceKm(pwTel.totalKm, units, 1)}${nextStr}`;
      this.valApSpeed.textContent = formatSpeed(pwTel.targetSpeedKmh / 3.6, units);
      this.valApAlt.textContent = formatAltitude(pwTel.targetAglM, units);
      this.btnApPause.textContent = pwTel.paused ? '▶' : '⏸';
      if (this.hudSelectPathway.value !== pwTel.pathwayId) {
        this.hudSelectPathway.value = pwTel.pathwayId;
      }
    }

    // Center-top celebration / Super-Superman travel / fallback banner
    const tfBanner = this.lastTravelFrame
      ? `🚀 ${this.lastTravelFrame.destName} · ${formatDistanceKm(
          this.lastTravelFrame.remainingKm,
          units,
          0
        )} left · ${formatHighSpeed(this.lastTravelFrame.speedMps, units)} · Alt ${formatAltitude(
          this.lastTravelFrame.altitudeM,
          units
        )}`
      : '';
    const banner =
      tfBanner ||
      this.fallbackBannerText ||
      pwTel?.bannerText ||
      fire?.bannerText ||
      ops?.bannerText ||
      course?.lastEventText ||
      '';
    if (banner) {
      this.eventBanner.textContent = banner;
      this.eventBanner.classList.remove('hidden');
    } else {
      this.eventBanner.classList.add('hidden');
    }

    // Live Top-Left HUD Local / Route Mini-Map (auto-scales by AGL height or active Pathway)
    const liveGeo = this.getCurrentWorldLatLon();
    const isPwActive = this.settings.launchScenario === 'pathway';
    const pwObj = isPwActive ? this.pathwayAutopilot.getPathway() : null;
    this.hudMiniMap.update({
      lat: liveGeo.lat,
      lon: liveGeo.lon,
      headingDeg: s.headingDeg,
      aglM: s.aglM,
      altM: s.altitudeM,
      body: this.settings.celestialBody,
      units,
      pathwayWaypoints: pwObj ? pwObj.waypoints : null,
      pathwayIsLoop: Boolean(this.lastPathwayTel?.isLoop),
      pathwayId: pwObj ? pwObj.id : null
    });

    // Cockpit hover/grab tooltip
    if (this.interactor.activeStatusHint) {
      this.cockpitTooltip.textContent = this.interactor.activeStatusHint;
      this.cockpitTooltip.classList.remove('hidden');
    } else {
      this.cockpitTooltip.classList.add('hidden');
    }
  }
}

new FszoomApp();
