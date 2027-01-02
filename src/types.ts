import * as THREE from 'three';

export type AircraftId = 'cessna172' | 'fighter' | 'bushplane' | 'spitfire' | 'heart_of_gold';

export type AircraftModelStyle = 'pbr' | 'glb';

export type FlightMode = 'arms_out' | 'cockpit_forgiving' | 'cockpit_strict';

export type CelestialBody = 'earth' | 'moon' | 'mars' | 'titan' | 'enceladus' | 'europa';

export type PlanetaryBody = Exclude<CelestialBody, 'earth'>;

export type LocationRegionId =
  | 'nsw'
  | 'vic'
  | 'qld'
  | 'wa'
  | 'sa'
  | 'tas'
  | 'nt'
  | 'act'
  | 'uk'
  | 'intl'
  | 'solar_system'
  | 'custom';

export interface LocationPreset {
  id: string;
  region: Exclude<LocationRegionId, 'custom'>;
  body?: CelestialBody;
  name: string;
  subtitle: string;
  atcName: string;
  isAustralia?: boolean;
  isUk?: boolean;
  lat: number;
  lon: number;
  baseElevationM: number;
  startAltM: number;
  headingDeg: number;
}

export interface AircraftConfig {
  id: AircraftId;
  name: string;
  shortName: string;
  category: string;
  controlType: 'yoke' | 'hotas' | 'stick';
  massKg: number;
  wingAreaM2: number;
  maxThrustN: number;
  afterburnerThrustN: number;
  cruiseSpeedKts: number;
  stallSpeedKts: number;
  stallSpeedFlapsKts: number;
  vneKts: number;
  flapMaxKts: number;
  gearMaxKts: number;
  cl0: number;
  clAlpha: number;
  clMax: number;
  flapClBonus: number;
  cd0: number;
  inducedDragK: number;
  flapDragBonus: number;
  gearDragBonus: number;
  airbrakeDragBonus: number;
  criticalAoaDeg: number;
  pitchAuthority: number;
  rollAuthority: number;
  yawAuthority: number;
  adverseYaw: number;
  torqueRoll: number;
  maxG: number;
  minG: number;
  hasRetractableGear: boolean;
  hasAfterburner: boolean;
  hasMixture: boolean;
  hasHud: boolean;
  hasAirbrake: boolean;
  propeller: boolean;
  eyeOffset: [number, number, number];
  gearHeightM: number;
  armsCruiseSpeedMps: number;
  armsMaxSpeedMps: number;
  accentColor: number;
}

export interface ControlInputs {
  pitch: number;         // -1 (nose down) .. +1 (nose up)
  roll: number;          // -1 (bank left) .. +1 (bank right)
  yaw: number;           // -1 (yaw left)  .. +1 (yaw right)
  throttle: number;      // 0 .. 1
  mixture: number;       // 0 .. 1 (props)
  flaps: number;         // 0, 1, 2, 3 notches
  gearDown: boolean;
  trim: number;          // -1 .. +1
  brakes: number;        // 0 .. 1
  parkingBrake: boolean;
  masterSwitch: boolean;
  avionicsSwitch: boolean;
  starterHeld: boolean;
  airbrake: boolean;
}

export interface FlightState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  velocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  airspeedMps: number;
  airspeedKts: number;
  mach: number;
  altitudeM: number;
  altitudeFt: number;
  aglM: number;
  headingDeg: number;
  verticalSpeedFpm: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  slipDeg: number;
  gForce: number;
  onGround: boolean;
  stalled: boolean;
  overspeed: boolean;
  flapOverspeed: boolean;
  gearWarning: boolean;
  crashed: boolean;
  blackoutAlpha: number;
  redoutAlpha: number;
  engineRunning: boolean;
  engineCranking: boolean;
  engineRpmNorm: number; // 0..1 (or up to 1.25 in afterburner)
  afterburnerActive: boolean;
  fuelPct: number;
  warnings: string[];
  cautions: string[];
}

export type InteractiveControlKind = 'axes2d' | 'slider' | 'detent' | 'toggle' | 'momentary' | 'draggable_panel';

export interface InteractiveControl {
  id:
    | 'flight_stick'
    | 'throttle'
    | 'mixture'
    | 'flaps'
    | 'gear'
    | 'trim'
    | 'master_switch'
    | 'avionics_switch'
    | 'starter_switch'
    | 'parking_brake'
    | 'airbrake'
    | 'seat_up'
    | 'seat_down'
    | 'vr_panel_drag'
    | 'vr_panel_shrink'
    | 'vr_seat_up'
    | 'vr_seat_down'
    | 'vr_guide_next'
    | 'vr_guide_close'
    | 'improbability_btn'
    | 'marvin_copilot';
  label: string;
  kind: InteractiveControlKind;
  mesh: THREE.Object3D;
  highlightMeshes: THREE.Mesh[];
  detents?: number;
  getStatus: (controls: ControlInputs, state: FlightState) => string;
}

export type TilesQuality = 'ultra' | 'high' | 'balanced';

export type UnitSystem = 'metric' | 'aviation' | 'imperial';

export type ScenicCamMode = 'cockpit' | 'wingman' | 'orbit';

export type WeatherMode = 'live' | 'clear' | 'partly_cloudy' | 'overcast' | 'rain' | 'storm';

export type LightingMode = 'live' | 'sunrise' | 'day' | 'golden' | 'night' | 'custom';

export type LaunchScenario =
  | 'free_flight'
  | 'airborne'
  | 'pathway'
  | 'bushfire'
  | 'lunar_lander'
  | 'carrier'
  | 'bush_strip'
  | 'runway';

export interface LiveWeatherState {
  mode: WeatherMode;
  condition: Exclude<WeatherMode, 'live'>;
  label: string;
  cloudCover: number;      // 0..1
  rainIntensity: number;   // 0..1
  fogDensity: number;      // FogExp2 density
  windSpeedMps: number;    // m/s
  windDirDeg: number;      // degrees FROM which wind blows
  turbulence: number;      // 0..1
  hasLightning: boolean;
  tempC: number | null;
  isLive: boolean;
}

export interface SimSettings {
  aircraftId: AircraftId;
  aircraftModelStyle: AircraftModelStyle;
  flightMode: FlightMode;
  launchScenario: LaunchScenario;
  coldAndDark: boolean;
  armsMicAutoEnable: boolean;
  enableSkyRings: boolean;
  enableAirTraffic: boolean;
  enableAtcRadio: boolean;
  enableGuideVoice: boolean;
  enablePlaceLabels: boolean;
  enableAnimatedWater: boolean;
  hudDrawerPinned: boolean;
  hide2dHud: boolean;
  hideAircraft: boolean;
  engineVolume: number;      // 0..1 (ANC headset engine noise level)
  seatHeightOffsetM: number; // -0.10 .. +0.30 meters
  unitSystem: UnitSystem;
  weatherMode: WeatherMode;
  lightingMode: LightingMode;
  customTimeHour: number;    // 0 .. 24 hours (used when lightingMode === 'custom')
  googleMapsApiKey: string;  // Optional user-entered override key (never stores bundled env key)
  celestialBody: CelestialBody;
  cesiumIonToken: string;    // Optional Cesium ion token for Moon 3D Tiles (asset 2684829)
  useProceduralBay: boolean; // Force built-in procedural bay even when bundled key is present
  tilesQuality: TilesQuality;
  locationId: string;
  pathwayId: string;
  pathwayAutoAtmosphere: boolean;
  customLat: number;
  customLon: number;
  customAltM: number;
  customBaseElevM?: number;
  customLabel?: string;
}
