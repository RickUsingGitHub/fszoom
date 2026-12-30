import { CelestialBody, LocationPreset, PlanetaryBody } from '../types';
import type { FamousPathway } from './FamousPathways';

export const PLANETARY_BODIES: readonly PlanetaryBody[] = [
  'moon',
  'mars',
  'titan',
  'enceladus',
  'europa'
];

export interface PlanetConfig {
  id: CelestialBody;
  label: string;
  shortLabel: string;
  emoji: string;
  radiusM: number;
  gravityMps2: number;
  airDensityRatio: number;
  mPerDegLat: number;
  defaultLocationId: string;
  landerLocationId: string;
  imageryUrlTemplate: string;
  imageryMaxZoom: number;
  imageryInnerZoom: number;
  imageryMidZoom: number;
  imageryGlobalZoom: number;
  demUrlTemplate: string;
  demMaxZoom: number;
  demInnerZoom: number;
  demMidZoom: number;
  demMinM: number;
  demMaxM: number;
  demByteOffset: number;
  hasAtmosphere: boolean;
  skyTopHex: number;
  skyHorizonHex: number;
  fogHex: number;
  baseColorHex: number;
  sunHex: number;
  sunIntensity: number;
  ambientHex: number;
  ambientIntensity: number;
  attribution: string;
}

export const PLANET_CONFIGS: Record<CelestialBody, PlanetConfig> = {
  earth: {
    id: 'earth',
    label: 'Earth',
    shortLabel: 'Earth',
    emoji: '🌍',
    radiusM: 6371000,
    gravityMps2: 9.81,
    airDensityRatio: 1.0,
    mPerDegLat: 111320,
    defaultLocationId: 'sydney',
    landerLocationId: 'sydney',
    imageryUrlTemplate: '',
    imageryMaxZoom: 0,
    imageryInnerZoom: 0,
    imageryMidZoom: 0,
    imageryGlobalZoom: 0,
    demUrlTemplate: '',
    demMaxZoom: 0,
    demInnerZoom: 0,
    demMidZoom: 0,
    demMinM: -500,
    demMaxM: 9000,
    demByteOffset: 0,
    hasAtmosphere: true,
    skyTopHex: 0x0b4f9c,
    skyHorizonHex: 0xaed4f2,
    fogHex: 0x9ec8eb,
    baseColorHex: 0x2c5c8f,
    sunHex: 0xfff5e4,
    sunIntensity: 2.3,
    ambientHex: 0x9ec2ea,
    ambientIntensity: 0.72,
    attribution: 'Google Maps Photorealistic 3D Tiles'
  },
  moon: {
    id: 'moon',
    label: 'Moon (Luna)',
    shortLabel: 'Moon',
    emoji: '🌙',
    radiusM: 1737400,
    gravityMps2: 1.62,
    airDensityRatio: 0.0,
    mPerDegLat: 30323.35,
    defaultLocationId: 'apollo_11',
    landerLocationId: 'apollo_11',
    imageryUrlTemplate:
      'https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm/{z}/{row}/{col}.jpg',
    imageryMaxZoom: 8,
    imageryInnerZoom: 7,
    imageryMidZoom: 4,
    imageryGlobalZoom: 1,
    demUrlTemplate:
      'https://trek.nasa.gov/tiles/Moon/EQ/LRO_LOLA_DEM_Global_128ppd_v04/1.0.0/default/default028mm/{z}/{row}/{col}.png',
    demMaxZoom: 5,
    demInnerZoom: 5,
    demMidZoom: 4,
    demMinM: -9100,
    demMaxM: 10700,
    demByteOffset: 0,
    hasAtmosphere: false,
    skyTopHex: 0x010206,
    skyHorizonHex: 0x03050c,
    fogHex: 0x000000,
    baseColorHex: 0x7c7e82,
    sunHex: 0xffffff,
    sunIntensity: 3.1,
    ambientHex: 0x5f6b80,
    ambientIntensity: 0.34,
    attribution: 'NASA LRO WAC & LOLA DEM (Solar System Treks)'
  },
  mars: {
    id: 'mars',
    label: 'Mars',
    shortLabel: 'Mars',
    emoji: '🔴',
    radiusM: 3389500,
    gravityMps2: 3.72,
    airDensityRatio: 0.18,
    mPerDegLat: 59157.93,
    defaultLocationId: 'valles_marineris',
    landerLocationId: 'jezero_crater',
    imageryUrlTemplate:
      'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/{z}/{row}/{col}.jpg',
    imageryMaxZoom: 7,
    imageryInnerZoom: 6,
    imageryMidZoom: 5,
    imageryGlobalZoom: 2,
    demUrlTemplate:
      'https://trek.nasa.gov/tiles/Mars/EQ/Mars_MGS_MOLA_DEM_mosaic_global_463m_8/1.0.0/default/default028mm/{z}/{row}/{col}.png',
    demMaxZoom: 5,
    demInnerZoom: 5,
    demMidZoom: 4,
    demMinM: -8200,
    demMaxM: 21229,
    demByteOffset: 0,
    hasAtmosphere: true,
    skyTopHex: 0x6b4530,
    skyHorizonHex: 0xd99b6a,
    fogHex: 0xc9885a,
    baseColorHex: 0xb1623d,
    sunHex: 0xffe4c4,
    sunIntensity: 2.35,
    ambientHex: 0xc89a78,
    ambientIntensity: 0.52,
    attribution: 'NASA Viking MDIM 2.1 & MGS MOLA DEM (Solar System Treks)'
  },
  titan: {
    id: 'titan',
    label: 'Titan (Saturn)',
    shortLabel: 'Titan',
    emoji: '🪐',
    radiusM: 2574700,
    gravityMps2: 1.35,
    airDensityRatio: 2.6,
    mPerDegLat: 44937,
    defaultLocationId: 'huygens_site',
    landerLocationId: 'huygens_site',
    imageryUrlTemplate:
      'https://trek.nasa.gov/tiles/Titan/EQ/Titan_ISS_Globe_65Sto45N_450M_AvgMos/1.0.0/default/default028mm/{z}/{row}/{col}.png',
    imageryMaxZoom: 6,
    imageryInnerZoom: 6,
    imageryMidZoom: 4,
    imageryGlobalZoom: 1,
    demUrlTemplate: '',
    demMaxZoom: 0,
    demInnerZoom: 0,
    demMidZoom: 0,
    demMinM: -600,
    demMaxM: 1200,
    demByteOffset: 0,
    hasAtmosphere: true,
    skyTopHex: 0x5e3610,
    skyHorizonHex: 0xd99b38,
    fogHex: 0xc98a2c,
    baseColorHex: 0xc58e42,
    sunHex: 0xffd58a,
    sunIntensity: 1.9,
    ambientHex: 0xe3a857,
    ambientIntensity: 0.65,
    attribution: 'NASA Cassini ISS Titan Mosaic (450 m)'
  },
  enceladus: {
    id: 'enceladus',
    label: 'Enceladus (Saturn)',
    shortLabel: 'Enceladus',
    emoji: '❄️',
    radiusM: 252100,
    gravityMps2: 0.113,
    airDensityRatio: 0.0,
    mPerDegLat: 4400,
    defaultLocationId: 'tiger_stripes',
    landerLocationId: 'tiger_stripes',
    imageryUrlTemplate:
      'https://trek.nasa.gov/tiles/Enceladus/EQ/Enceladus_Cassini_ISS_Global_Mosaic_100m_HPF/1.0.0/default/default028mm/{z}/{row}/{col}.png',
    imageryMaxZoom: 5,
    imageryInnerZoom: 5,
    imageryMidZoom: 3,
    imageryGlobalZoom: 1,
    demUrlTemplate: '',
    demMaxZoom: 0,
    demInnerZoom: 0,
    demMidZoom: 0,
    demMinM: -600,
    demMaxM: 800,
    demByteOffset: 0,
    hasAtmosphere: false,
    skyTopHex: 0x010205,
    skyHorizonHex: 0x03050c,
    fogHex: 0x000000,
    baseColorHex: 0xdbeafe,
    sunHex: 0xf8fbff,
    sunIntensity: 2.8,
    ambientHex: 0x7dd3fc,
    ambientIntensity: 0.42,
    attribution: 'NASA Cassini ISS Enceladus Mosaic (100 m)'
  },
  europa: {
    id: 'europa',
    label: 'Europa (Jupiter)',
    shortLabel: 'Europa',
    emoji: '🧊',
    radiusM: 1560800,
    gravityMps2: 1.315,
    airDensityRatio: 0.0,
    mPerDegLat: 27241,
    defaultLocationId: 'conamara_chaos',
    landerLocationId: 'conamara_chaos',
    imageryUrlTemplate:
      'https://trek.nasa.gov/tiles/Europa/EQ/Europa_Voyager_GalileoSSI_global_mosaic_500m/1.0.0/default/default028mm/{z}/{row}/{col}.png',
    imageryMaxZoom: 5,
    imageryInnerZoom: 5,
    imageryMidZoom: 3,
    imageryGlobalZoom: 1,
    demUrlTemplate: '',
    demMaxZoom: 0,
    demInnerZoom: 0,
    demMidZoom: 0,
    demMinM: -500,
    demMaxM: 700,
    demByteOffset: 0,
    hasAtmosphere: false,
    skyTopHex: 0x010205,
    skyHorizonHex: 0x03050c,
    fogHex: 0x000000,
    baseColorHex: 0xe6ddd0,
    sunHex: 0xfff8eb,
    sunIntensity: 2.7,
    ambientHex: 0xc4b5a0,
    ambientIntensity: 0.38,
    attribution: 'NASA Voyager & Galileo Europa Mosaic (500 m)'
  }
};

export function getPlanetRadiusM(body: CelestialBody = 'earth'): number {
  return (PLANET_CONFIGS[body] ?? PLANET_CONFIGS.earth).radiusM;
}

export function getMetersPerDegLat(body: CelestialBody = 'earth'): number {
  return (PLANET_CONFIGS[body] ?? PLANET_CONFIGS.earth).mPerDegLat;
}

export function getMetersPerDegLon(body: CelestialBody = 'earth', latDeg = 0): number {
  const cosLat = Math.max(0.15, Math.cos((latDeg * Math.PI) / 180));
  return getMetersPerDegLat(body) * cosLat;
}

/**
 * Exact 3D great-circle step from a tangent-plane origin (+X East, -Z North)
 * with parallel-transport heading delta so flying straight over the North or
 * South Pole is mathematically seamless with zero clamping or backward jerks!
 */
export function geodesicStepFromOrigin(
  originLatDeg: number,
  originLonDeg: number,
  localX: number,
  localZ: number,
  radiusM: number
): { lat: number; lon: number; deltaYawRad: number } {
  const dist = Math.hypot(localX, localZ);
  if (dist < 1e-4) {
    return { lat: originLatDeg, lon: originLonDeg, deltaYawRad: 0 };
  }

  const d2r = Math.PI / 180;
  const r2d = 180 / Math.PI;
  const oLat = originLatDeg * d2r;
  const oLon = originLonDeg * d2r;
  const cosOLat = Math.cos(oLat);
  const sinOLat = Math.sin(oLat);
  const cosOLon = Math.cos(oLon);
  const sinOLon = Math.sin(oLon);

  // Planet-fixed orthonormal basis (U0 = Up, E0 = East, N0 = North)
  const u0x = cosOLat * cosOLon;
  const u0y = cosOLat * sinOLon;
  const u0z = sinOLat;
  const e0x = -sinOLon;
  const e0y = cosOLon;
  const n0x = -sinOLat * cosOLon;
  const n0y = -sinOLat * sinOLon;
  const n0z = cosOLat;

  const ex = localX / dist;
  const nz = -localZ / dist;
  const t0x = e0x * ex + n0x * nz;
  const t0y = e0y * ex + n0y * nz;
  const t0z = n0z * nz;

  const ang = dist / Math.max(1000, radiusM);
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);

  const u1x = u0x * cosA + t0x * sinA;
  const u1y = u0y * cosA + t0y * sinA;
  const u1z = u0z * cosA + t0z * sinA;

  const t1x = -u0x * sinA + t0x * cosA;
  const t1y = -u0y * sinA + t0y * cosA;
  const t1z = -u0z * sinA + t0z * cosA;

  let newLat = Math.asin(Math.max(-1, Math.min(1, u1z))) * r2d;
  newLat = Math.max(-89.98, Math.min(89.98, newLat));
  const xyLen = Math.hypot(u1x, u1y);
  const newLon =
    xyLen < 1e-6
      ? ((((originLonDeg + 180) % 360) + 360) % 360) - 180
      : Math.atan2(u1y, u1x) * r2d;

  const nLat = newLat * d2r;
  const nLon = newLon * d2r;
  const cosNLat = Math.cos(nLat);
  const sinNLat = Math.sin(nLat);
  const cosNLon = Math.cos(nLon);
  const sinNLon = Math.sin(nLon);

  const e1x = -sinNLon;
  const e1y = cosNLon;
  const n1x = -sinNLat * cosNLon;
  const n1y = -sinNLat * sinNLon;
  const n1z = cosNLat;

  const ex1 = t1x * e1x + t1y * e1y;
  const nz1 = t1x * n1x + t1y * n1y + t1z * n1z;

  const alpha0 = Math.atan2(ex, nz);
  const alpha1 = Math.atan2(ex1, nz1);
  let deltaYawRad = -(alpha1 - alpha0);
  deltaYawRad = Math.atan2(Math.sin(deltaYawRad), Math.cos(deltaYawRad));

  return { lat: newLat, lon: newLon, deltaYawRad };
}

export function isPlanetaryBody(body: CelestialBody | undefined | null): body is PlanetaryBody {
  return Boolean(body && body !== 'earth');
}

export interface PlanetaryLandmark {
  id: string;
  body: PlanetaryBody;
  name: string;
  shortLabel: string;
  category: 'landing_site' | 'crater' | 'volcano' | 'canyon' | 'mare' | 'basin' | 'ridge';
  mission?: string;
  year?: string;
  lat: number;
  lon: number;
  elevM: number;
  summary: string;
  aliases?: string[];
  minShowAltM?: number;
}

export const PLANETARY_LOCATIONS: Record<string, LocationPreset> = {
  // ==================== MOON (LUNA) ====================
  apollo_11: {
    id: 'apollo_11',
    region: 'solar_system',
    body: 'moon',
    name: '🌙 Moon — Apollo 11 (Tranquility Base)',
    subtitle: 'Sea of Tranquility · First Human Moon Landing (1969)',
    atcName: 'Houston CAPCOM',
    lat: 0.6741,
    lon: 23.4730,
    baseElevationM: -1900,
    startAltM: 220,
    headingDeg: 270
  },
  hadley_rille: {
    id: 'hadley_rille',
    region: 'solar_system',
    body: 'moon',
    name: '🌙 Moon — Hadley Rille (Apollo 15)',
    subtitle: 'Apennine Mountains & Sinuous Lunar Channel',
    atcName: 'Houston CAPCOM',
    lat: 26.1322,
    lon: 3.6339,
    baseElevationM: -1650,
    startAltM: 650,
    headingDeg: 25
  },
  tycho_crater: {
    id: 'tycho_crater',
    region: 'solar_system',
    body: 'moon',
    name: '🌙 Moon — Tycho Crater',
    subtitle: '85 km Ray Crater & Central Peak',
    atcName: 'Houston CAPCOM',
    lat: -43.3100,
    lon: -11.3600,
    baseElevationM: 200,
    startAltM: 1800,
    headingDeg: 350
  },
  copernicus_crater: {
    id: 'copernicus_crater',
    region: 'solar_system',
    body: 'moon',
    name: '🌙 Moon — Copernicus Crater',
    subtitle: 'Oceanus Procellarum Terraced Rim Walls',
    atcName: 'Houston CAPCOM',
    lat: 9.6200,
    lon: -20.0800,
    baseElevationM: -1100,
    startAltM: 1600,
    headingDeg: 295
  },
  taurus_littrow: {
    id: 'taurus_littrow',
    region: 'solar_system',
    body: 'moon',
    name: '🌙 Moon — Taurus–Littrow (Apollo 17)',
    subtitle: 'Deep Lunar Valley & Last Apollo Landing',
    atcName: 'Houston CAPCOM',
    lat: 20.1908,
    lon: 30.7717,
    baseElevationM: -2500,
    startAltM: 900,
    headingDeg: 290
  },
  shackleton_crater: {
    id: 'shackleton_crater',
    region: 'solar_system',
    body: 'moon',
    name: '🌙 Moon — Shackleton Rim (South Pole)',
    subtitle: 'Artemis Region · Peaks of Eternal Light',
    atcName: 'Houston CAPCOM',
    lat: -89.5400,
    lon: 129.7800,
    baseElevationM: 1800,
    startAltM: 1400,
    headingDeg: 180
  },

  // ==================== MARS ====================
  valles_marineris: {
    id: 'valles_marineris',
    region: 'solar_system',
    body: 'mars',
    name: '🔴 Mars — Valles Marineris',
    subtitle: '4,000 km Grand Canyon of Mars · 7 km Deep',
    atcName: 'Mars Control',
    lat: -13.9000,
    lon: -59.2000,
    baseElevationM: -2600,
    startAltM: 2200,
    headingDeg: 95
  },
  olympus_mons: {
    id: 'olympus_mons',
    region: 'solar_system',
    body: 'mars',
    name: '🔴 Mars — Olympus Mons',
    subtitle: 'Solar System’s Tallest Volcano (21.9 km)',
    atcName: 'Mars Control',
    lat: 18.6500,
    lon: -133.8000,
    baseElevationM: 15000,
    startAltM: 3800,
    headingDeg: 45
  },
  jezero_crater: {
    id: 'jezero_crater',
    region: 'solar_system',
    body: 'mars',
    name: '🔴 Mars — Jezero Crater (Perseverance)',
    subtitle: 'Ancient River Delta & Ingenuity Airfield',
    atcName: 'Mars Control',
    lat: 18.3800,
    lon: 77.5800,
    baseElevationM: -2550,
    startAltM: 480,
    headingDeg: 300
  },
  gale_crater: {
    id: 'gale_crater',
    region: 'solar_system',
    body: 'mars',
    name: '🔴 Mars — Gale Crater (Curiosity)',
    subtitle: 'Mount Sharp (Aeolis Mons) Layered Peaks',
    atcName: 'Mars Control',
    lat: -5.4000,
    lon: 137.8000,
    baseElevationM: -4400,
    startAltM: 1200,
    headingDeg: 195
  },
  hellas_basin: {
    id: 'hellas_basin',
    region: 'solar_system',
    body: 'mars',
    name: '🔴 Mars — Hellas Planitia',
    subtitle: 'Deepest Impact Basin on Mars (−7.2 km)',
    atcName: 'Mars Control',
    lat: -42.4000,
    lon: 70.5000,
    baseElevationM: -7100,
    startAltM: 1600,
    headingDeg: 30
  },
  viking_1: {
    id: 'viking_1',
    region: 'solar_system',
    body: 'mars',
    name: '🔴 Mars — Chryse Planitia (Viking 1)',
    subtitle: 'First Successful Mars Lander (1976)',
    atcName: 'Mars Control',
    lat: 22.4800,
    lon: -47.9500,
    baseElevationM: -3600,
    startAltM: 650,
    headingDeg: 245
  },

  // ==================== TITAN (SATURN) ====================
  huygens_site: {
    id: 'huygens_site',
    region: 'solar_system',
    body: 'titan',
    name: '🪐 Titan — Huygens Landing Site',
    subtitle: 'Adiri Dunes & River Channels (2005 ESA Lander)',
    atcName: 'Titan Relay',
    lat: -10.2,
    lon: 167.9,
    baseElevationM: 0,
    startAltM: 380,
    headingDeg: 260
  },
  xanadu_titan: {
    id: 'xanadu_titan',
    region: 'solar_system',
    body: 'titan',
    name: '🪐 Titan — Xanadu Highlands',
    subtitle: 'Bright Continent-Sized Water-Ice Plateau',
    atcName: 'Titan Relay',
    lat: -15.0,
    lon: -100.0,
    baseElevationM: 180,
    startAltM: 520,
    headingDeg: 90
  },
  menrva_crater: {
    id: 'menrva_crater',
    region: 'solar_system',
    body: 'titan',
    name: '🪐 Titan — Menrva Basin',
    subtitle: '425 km Ancient Multi-Ring Impact Crater',
    atcName: 'Titan Relay',
    lat: 20.1,
    lon: -87.2,
    baseElevationM: -120,
    startAltM: 700,
    headingDeg: 210
  },
  sotra_patera: {
    id: 'sotra_patera',
    region: 'solar_system',
    body: 'titan',
    name: '🪐 Titan — Sotra Patera',
    subtitle: 'Suspected 1,500 m Cryo-Volcano & Deep Pit',
    atcName: 'Titan Relay',
    lat: -12.5,
    lon: -40.0,
    baseElevationM: 220,
    startAltM: 640,
    headingDeg: 320
  },

  // ==================== ENCELADUS (SATURN) ====================
  tiger_stripes: {
    id: 'tiger_stripes',
    region: 'solar_system',
    body: 'enceladus',
    name: '❄️ Enceladus — Tiger Stripe Cryo-Geysers',
    subtitle: 'South Polar Ice Plumes & Giant Ringed Saturn',
    atcName: 'Saturn Cryo Ops',
    lat: -74.0,
    lon: -18.0,
    baseElevationM: 0,
    startAltM: 420,
    headingDeg: 0
  },
  samarkand_sulci: {
    id: 'samarkand_sulci',
    region: 'solar_system',
    body: 'enceladus',
    name: '❄️ Enceladus — Samarkand Sulci',
    subtitle: '350 km Parallel Fractured Ice Ridges',
    atcName: 'Saturn Cryo Ops',
    lat: 30.0,
    lon: 148.0,
    baseElevationM: 0,
    startAltM: 460,
    headingDeg: 25
  },
  ali_baba_crater: {
    id: 'ali_baba_crater',
    region: 'solar_system',
    body: 'enceladus',
    name: '❄️ Enceladus — Ali Baba & Aladdin',
    subtitle: 'Dome-Floored Twin Craters on Ice Plains',
    atcName: 'Saturn Cryo Ops',
    lat: 55.1,
    lon: -22.3,
    baseElevationM: 0,
    startAltM: 520,
    headingDeg: 300
  },
  cairo_sulcus: {
    id: 'cairo_sulcus',
    region: 'solar_system',
    body: 'enceladus',
    name: '❄️ Enceladus — Cairo Sulcus',
    subtitle: 'Active Ice-Jet Fracture Canyon',
    atcName: 'Saturn Cryo Ops',
    lat: -81.5,
    lon: -154.0,
    baseElevationM: 0,
    startAltM: 380,
    headingDeg: 65
  },

  // ==================== EUROPA (JUPITER) ====================
  conamara_chaos: {
    id: 'conamara_chaos',
    region: 'solar_system',
    body: 'europa',
    name: '🧊 Europa — Conamara Chaos',
    subtitle: 'Rafted Icebergs Beneath Giant Swirling Jupiter',
    atcName: 'Clipper Control',
    lat: 9.7,
    lon: 87.3,
    baseElevationM: 0,
    startAltM: 460,
    headingDeg: 270
  },
  pwyll_crater: {
    id: 'pwyll_crater',
    region: 'solar_system',
    body: 'europa',
    name: '🧊 Europa — Pwyll Ray Crater',
    subtitle: '1,000 km Bright White Fresh-Ice Splash Rays',
    atcName: 'Clipper Control',
    lat: -25.2,
    lon: 88.6,
    baseElevationM: 0,
    startAltM: 760,
    headingDeg: 15
  },
  thera_macula: {
    id: 'thera_macula',
    region: 'solar_system',
    body: 'europa',
    name: '🧊 Europa — Thera Macula',
    subtitle: 'Dark Reddish Chaos Terrain Over Hidden Lakes',
    atcName: 'Clipper Control',
    lat: -46.7,
    lon: 178.8,
    baseElevationM: 0,
    startAltM: 680,
    headingDeg: 120
  },
  tyre_basin: {
    id: 'tyre_basin',
    region: 'solar_system',
    body: 'europa',
    name: '🧊 Europa — Tyre Multi-Ring Basin',
    subtitle: 'Concentric Fractures Over Subsurface Ocean',
    atcName: 'Clipper Control',
    lat: 33.6,
    lon: -146.6,
    baseElevationM: 0,
    startAltM: 720,
    headingDeg: 295
  }
};

export const PLANETARY_LANDMARKS: Record<PlanetaryBody, PlanetaryLandmark[]> = {
  moon: [
    {
      id: 'moon_apollo_11',
      body: 'moon',
      name: 'Apollo 11 — Tranquility Base',
      shortLabel: 'Apollo 11',
      category: 'landing_site',
      mission: 'Apollo 11',
      year: '1969',
      lat: 0.6741,
      lon: 23.4730,
      elevM: -1900,
      summary:
        'On July 20, 1969, Neil Armstrong and Buzz Aldrin landed Lunar Module Eagle on the flat basalt plains of Mare Tranquillitatis—humanity’s first steps on another world.',
      aliases: ['tranquility base', 'sea of tranquility', 'mare tranquillitatis', 'apollo 11', 'eagle']
    },
    {
      id: 'moon_apollo_12',
      body: 'moon',
      name: 'Apollo 12 — Ocean of Storms',
      shortLabel: 'Apollo 12',
      category: 'landing_site',
      mission: 'Apollo 12',
      year: '1969',
      lat: -3.0124,
      lon: -23.4216,
      elevM: -1400,
      summary:
        'Pinpoint landing by Pete Conrad and Alan Bean just 163 metres from the Surveyor 3 probe inside Oceanus Procellarum.',
      aliases: ['apollo 12', 'oceanus procellarum', 'ocean of storms']
    },
    {
      id: 'moon_apollo_14',
      body: 'moon',
      name: 'Apollo 14 — Fra Mauro',
      shortLabel: 'Apollo 14',
      category: 'landing_site',
      mission: 'Apollo 14',
      year: '1971',
      lat: -3.6453,
      lon: -17.4714,
      elevM: -1000,
      summary:
        'Alan Shepard and Edgar Mitchell sampled ejecta thrown out by the giant Imbrium Basin impact—and Shepard famously hit two golf balls.',
      aliases: ['apollo 14', 'fra mauro']
    },
    {
      id: 'moon_apollo_15',
      body: 'moon',
      name: 'Apollo 15 — Hadley Rille',
      shortLabel: 'Apollo 15',
      category: 'landing_site',
      mission: 'Apollo 15',
      year: '1971',
      lat: 26.1322,
      lon: 3.6339,
      elevM: -1650,
      summary:
        'First mission with the Lunar Roving Vehicle, nestled beside the 300 m deep sinuous lava channel of Hadley Rille and towering Mons Hadley.',
      aliases: ['apollo 15', 'hadley rille', 'hadley', 'mons hadley']
    },
    {
      id: 'moon_apollo_16',
      body: 'moon',
      name: 'Apollo 16 — Descartes Highlands',
      shortLabel: 'Apollo 16',
      category: 'landing_site',
      mission: 'Apollo 16',
      year: '1972',
      lat: -8.9730,
      lon: 15.5002,
      elevM: -200,
      summary:
        'First exploration of the rugged lunar highlands, proving the terrain was carved by ancient impact breccias rather than volcanic lava.',
      aliases: ['apollo 16', 'descartes']
    },
    {
      id: 'moon_apollo_17',
      body: 'moon',
      name: 'Apollo 17 — Taurus–Littrow',
      shortLabel: 'Apollo 17',
      category: 'landing_site',
      mission: 'Apollo 17',
      year: '1972',
      lat: 20.1908,
      lon: 30.7717,
      elevM: -2500,
      summary:
        'Final Apollo landing in a dramatic mountain-walled valley; geologist Harrison Schmitt discovered bright orange volcanic glass beads at Shorty Crater.',
      aliases: ['apollo 17', 'taurus littrow', 'taurus-littrow']
    },
    {
      id: 'moon_change_4',
      body: 'moon',
      name: "Chang'e 4 — Von Kármán Crater",
      shortLabel: "Chang'e 4",
      category: 'landing_site',
      mission: "Chang'e 4",
      year: '2019',
      lat: -45.4561,
      lon: 177.5885,
      elevM: -5920,
      summary:
        'First spacecraft ever to soft-land on the far side of the Moon, exploring the deep South Pole–Aitken Basin with the Yutu-2 rover.',
      aliases: ["chang'e 4", 'change 4', 'von karman', 'far side']
    },
    {
      id: 'moon_tycho',
      body: 'moon',
      name: 'Tycho Crater',
      shortLabel: 'Tycho',
      category: 'crater',
      lat: -43.31,
      lon: -11.36,
      elevM: 200,
      summary:
        'A young, strikingly bright 85 km impact crater whose ray system stretches more than 1,500 km across the southern lunar nearside.',
      aliases: ['tycho', 'tycho crater']
    },
    {
      id: 'moon_copernicus',
      body: 'moon',
      name: 'Copernicus Crater',
      shortLabel: 'Copernicus',
      category: 'crater',
      lat: 9.62,
      lon: -20.08,
      elevM: -1100,
      summary:
        'Called the "Monarch of the Moon," this 93 km terraced crater features dramatic central peaks rising 1,200 m above its flat floor.',
      aliases: ['copernicus', 'copernicus crater']
    },
    {
      id: 'moon_clavius',
      body: 'moon',
      name: 'Clavius Crater',
      shortLabel: 'Clavius',
      category: 'crater',
      lat: -58.8,
      lon: -14.1,
      elevM: 1200,
      summary:
        'One of the Moon’s oldest and largest crater formations (231 km wide), where NASA’s SOFIA telescope confirmed sunlit water molecules.',
      aliases: ['clavius']
    },
    {
      id: 'moon_plato',
      body: 'moon',
      name: 'Plato Crater',
      shortLabel: 'Plato',
      category: 'crater',
      lat: 51.6,
      lon: -9.3,
      elevM: -1800,
      summary:
        'A stark, lava-flooded 101 km dark crater sitting on the northern edge of Mare Imbrium.',
      aliases: ['plato crater', 'plato']
    },
    {
      id: 'moon_mare_imbrium',
      body: 'moon',
      name: 'Mare Imbrium (Sea of Rains)',
      shortLabel: 'Mare Imbrium',
      category: 'mare',
      lat: 32.8,
      lon: -15.6,
      elevM: -2400,
      summary:
        'Vast basalt lava sea filling a 1,145 km impact basin ringed by the Lunar Alps, Caucasus, and Apennine mountain chains.',
      aliases: ['mare imbrium', 'sea of rains']
    },
    {
      id: 'moon_mare_tranquillitatis',
      body: 'moon',
      name: 'Mare Tranquillitatis',
      shortLabel: 'Tranquility',
      category: 'mare',
      lat: 8.5,
      lon: 31.4,
      elevM: -1950,
      summary:
        'An ancient dark basaltic plain rich in titanium, famous as the landing basin for Apollo 11.',
      aliases: ['mare tranquillitatis', 'tranquility']
    },
    {
      id: 'moon_shackleton',
      body: 'moon',
      name: 'Shackleton Crater (South Pole)',
      shortLabel: 'Shackleton',
      category: 'crater',
      lat: -89.54,
      lon: 129.78,
      elevM: 1800,
      summary:
        'Permanently shadowed polar floor likely harboring ancient water ice, bordered by sunlit ridges ideal for future Artemis lunar bases.',
      aliases: ['shackleton', 'lunar south pole', 'artemis']
    }
  ],
  mars: [
    {
      id: 'mars_olympus_mons',
      body: 'mars',
      name: 'Olympus Mons',
      shortLabel: 'Olympus Mons',
      category: 'volcano',
      lat: 18.65,
      lon: -133.8,
      elevM: 21229,
      summary:
        'The largest volcano in the Solar System—nearly 22 km high (2.5× Mount Everest) and 600 km wide, roughly the size of France.',
      aliases: ['olympus mons', 'olympus']
    },
    {
      id: 'mars_valles_marineris',
      body: 'mars',
      name: 'Valles Marineris',
      shortLabel: 'Valles Marineris',
      category: 'canyon',
      lat: -13.9,
      lon: -59.2,
      elevM: -4200,
      summary:
        'A colossal tectonic canyon stretching over 4,000 km—wide enough to span Australia—and plunging up to 7 km below the Martian plateau.',
      aliases: ['valles marineris', 'mariner valley', 'mars canyon']
    },
    {
      id: 'mars_jezero',
      body: 'mars',
      name: 'Perseverance — Jezero Crater',
      shortLabel: 'Perseverance',
      category: 'landing_site',
      mission: 'Mars 2020',
      year: '2021',
      lat: 18.38,
      lon: 77.58,
      elevM: -2550,
      summary:
        'NASA’s Perseverance rover and Ingenuity helicopter explored a 3.5-billion-year-old river delta searching for biosignatures of ancient Martian life.',
      aliases: ['jezero', 'jezero crater', 'perseverance', 'ingenuity']
    },
    {
      id: 'mars_gale',
      body: 'mars',
      name: 'Curiosity — Gale Crater',
      shortLabel: 'Curiosity',
      category: 'landing_site',
      mission: 'MSL Curiosity',
      year: '2012',
      lat: -5.4,
      lon: 137.8,
      elevM: -4400,
      summary:
        'Curiosity landed in Gale Crater and climbed the lower slopes of Mount Sharp (Aeolis Mons), uncovering evidence of ancient freshwater lakes.',
      aliases: ['gale crater', 'curiosity', 'mount sharp', 'aeolis mons']
    },
    {
      id: 'mars_viking_1',
      body: 'mars',
      name: 'Viking 1 — Chryse Planitia',
      shortLabel: 'Viking 1',
      category: 'landing_site',
      mission: 'Viking 1',
      year: '1976',
      lat: 22.48,
      lon: -47.95,
      elevM: -3600,
      summary:
        'First spacecraft to transmit color surface panoramas from Mars, operating on the Golden Plain of Chryse Planitia for more than six Earth years.',
      aliases: ['viking 1', 'chryse planitia', 'chryse']
    },
    {
      id: 'mars_opportunity',
      body: 'mars',
      name: 'Opportunity — Meridiani Planum',
      shortLabel: 'Opportunity',
      category: 'landing_site',
      mission: 'MER-B Opportunity',
      year: '2004',
      lat: -1.9462,
      lon: -5.5256,
      elevM: -1400,
      summary:
        'Designed for 90 sols, Opportunity roved 45 km across Mars for 15 years, discovering hematite "blueberries" formed in ancient liquid water.',
      aliases: ['opportunity', 'meridiani planum', 'meridiani']
    },
    {
      id: 'mars_spirit',
      body: 'mars',
      name: 'Spirit — Gusev Crater',
      shortLabel: 'Spirit',
      category: 'landing_site',
      mission: 'MER-A Spirit',
      year: '2004',
      lat: -14.57,
      lon: 175.47,
      elevM: -1950,
      summary:
        'Twin rover to Opportunity that explored the Columbia Hills inside Gusev Crater and uncovered silica deposits indicative of ancient hot springs.',
      aliases: ['spirit', 'gusev crater', 'gusev']
    },
    {
      id: 'mars_insight',
      body: 'mars',
      name: 'InSight — Elysium Planitia',
      shortLabel: 'InSight',
      category: 'landing_site',
      mission: 'InSight',
      year: '2018',
      lat: 4.5,
      lon: 135.62,
      elevM: -2600,
      summary:
        'Stationary geophysical lander that recorded over 1,300 marsquakes and measured the size of Mars’s liquid metallic core.',
      aliases: ['insight', 'elysium planitia']
    },
    {
      id: 'mars_pathfinder',
      body: 'mars',
      name: 'Pathfinder — Ares Vallis',
      shortLabel: 'Pathfinder',
      category: 'landing_site',
      mission: 'Mars Pathfinder',
      year: '1997',
      lat: 19.33,
      lon: -33.55,
      elevM: -3650,
      summary:
        'Carried Sojourner, the first wheeled rover to drive on another planet, landing in an ancient catastrophic outflow floodplain.',
      aliases: ['pathfinder', 'sojourner', 'ares vallis']
    },
    {
      id: 'mars_ascraeus',
      body: 'mars',
      name: 'Ascraeus Mons',
      shortLabel: 'Ascraeus Mons',
      category: 'volcano',
      lat: 11.9,
      lon: -104.1,
      elevM: 18200,
      summary:
        'Northernmost and tallest of the three Tharsis Montes shield volcanoes, rising 18.2 km above the Martian datum.',
      aliases: ['ascraeus mons', 'tharsis']
    },
    {
      id: 'mars_pavonis',
      body: 'mars',
      name: 'Pavonis Mons',
      shortLabel: 'Pavonis Mons',
      category: 'volcano',
      lat: 1.5,
      lon: -112.9,
      elevM: 14050,
      summary:
        'Middle giant shield volcano sitting right on the Martian equator with dramatic collapsed caldera pits on its summit.',
      aliases: ['pavonis mons']
    },
    {
      id: 'mars_arsia',
      body: 'mars',
      name: 'Arsia Mons',
      shortLabel: 'Arsia Mons',
      category: 'volcano',
      lat: -8.3,
      lon: -120.1,
      elevM: 17700,
      summary:
        'Southernmost Tharsis volcano featuring a massive 110 km wide summit caldera and seasonal elongated ice clouds.',
      aliases: ['arsia mons']
    },
    {
      id: 'mars_hellas',
      body: 'mars',
      name: 'Hellas Planitia',
      shortLabel: 'Hellas Basin',
      category: 'basin',
      lat: -42.4,
      lon: 70.5,
      elevM: -7152,
      summary:
        'A 2,300 km wide ancient impact basin whose deep floor experiences almost double the surface air pressure of average Mars.',
      aliases: ['hellas', 'hellas basin', 'hellas planitia']
    },
    {
      id: 'mars_syrtis',
      body: 'mars',
      name: 'Syrtis Major Planum',
      shortLabel: 'Syrtis Major',
      category: 'volcano',
      lat: 8.4,
      lon: 69.5,
      elevM: 1200,
      summary:
        'Dark basaltic shield volcano region—the first surface feature ever mapped on another planet by Christiaan Huygens in 1659.',
      aliases: ['syrtis major']
    },
    {
      id: 'mars_elysium',
      body: 'mars',
      name: 'Elysium Mons',
      shortLabel: 'Elysium Mons',
      category: 'volcano',
      lat: 25.0,
      lon: 147.2,
      elevM: 13860,
      summary:
        'A steep-sided volcanic cone dominating Mars’s second largest volcanic province, rising 12.6 km above surrounding plains.',
      aliases: ['elysium mons']
    }
  ],
  titan: [
    {
      id: 'titan_huygens',
      body: 'titan',
      name: 'Huygens Landing Site',
      shortLabel: 'Huygens',
      category: 'landing_site',
      mission: 'ESA Huygens',
      year: '2005',
      lat: -10.2,
      lon: 167.9,
      elevM: 0,
      summary:
        'Most distant landing in human history—ESA’s Huygens probe parachuted through Titan’s thick orange nitrogen haze onto a frozen water-ice pebble plain.',
      aliases: ['huygens', 'huygens site', 'adiri']
    },
    {
      id: 'titan_xanadu',
      body: 'titan',
      name: 'Xanadu Highlands',
      shortLabel: 'Xanadu',
      category: 'ridge',
      lat: -15.0,
      lon: -100.0,
      elevM: 180,
      summary:
        'A reflective continent-sized highland carved by dark dendritic river networks fed by liquid methane rainfall.',
      aliases: ['xanadu']
    },
    {
      id: 'titan_menrva',
      body: 'titan',
      name: 'Menrva Impact Basin',
      shortLabel: 'Menrva',
      category: 'basin',
      lat: 20.1,
      lon: -87.2,
      elevM: -120,
      summary:
        'Titan’s largest recognized impact crater (425 km wide), eroded by hydrocarbon rains and braided channels.',
      aliases: ['menrva']
    },
    {
      id: 'titan_sotra',
      body: 'titan',
      name: 'Sotra Patera',
      shortLabel: 'Sotra Patera',
      category: 'volcano',
      lat: -12.5,
      lon: -40.0,
      elevM: 220,
      summary:
        'Twin 1,000–1,500 m peaks beside a 1,500 m deep depression—considered the strongest candidate for an active ice volcano on Titan.',
      aliases: ['sotra', 'sotra patera']
    },
    {
      id: 'titan_shangri_la',
      body: 'titan',
      name: 'Shangri-La Dune Sea',
      shortLabel: 'Shangri-La',
      category: 'mare',
      lat: -10.0,
      lon: 165.0,
      elevM: -40,
      summary:
        'Vast equatorial belt of dark hydrocarbon sand dunes rising up to 100 m high, stretching thousands of kilometres.',
      aliases: ['shangri la', 'shangri-la']
    },
    {
      id: 'titan_belet',
      body: 'titan',
      name: 'Belet Dark Sea',
      shortLabel: 'Belet Dunes',
      category: 'mare',
      lat: -5.0,
      lon: -105.0,
      elevM: -60,
      summary:
        'A sweeping dark region of organic tholin dunes framing the western border of bright Xanadu.',
      aliases: ['belet']
    }
  ],
  enceladus: [
    {
      id: 'enc_tiger_stripes',
      body: 'enceladus',
      name: 'Tiger Stripe Cryo-Geysers',
      shortLabel: 'Tiger Stripes',
      category: 'canyon',
      lat: -74.0,
      lon: -120.0,
      elevM: 0,
      summary:
        'Four 130 km long parallel fissures near the south pole venting supersonic water-ice plumes straight into Saturn’s E-ring.',
      aliases: ['tiger stripes', 'enceladus plumes', 'baghdad sulcus']
    },
    {
      id: 'enc_cairo',
      body: 'enceladus',
      name: 'Cairo Sulcus',
      shortLabel: 'Cairo Sulcus',
      category: 'canyon',
      lat: -81.5,
      lon: -154.0,
      elevM: 0,
      summary:
        'Westernmost active south polar rift blasting organic molecules and tiny ice grains hundreds of kilometres into space.',
      aliases: ['cairo sulcus']
    },
    {
      id: 'enc_samarkand',
      body: 'enceladus',
      name: 'Samarkand Sulci',
      shortLabel: 'Samarkand',
      category: 'ridge',
      lat: 30.0,
      lon: 148.0,
      elevM: 0,
      summary:
        'Dramatic 350 km belt of parallel tectonic grooves separating smooth icy plains from cratered northern highlands.',
      aliases: ['samarkand', 'samarkand sulci']
    },
    {
      id: 'enc_ali_baba',
      body: 'enceladus',
      name: 'Ali Baba Crater',
      shortLabel: 'Ali Baba',
      category: 'crater',
      lat: 55.1,
      lon: -22.3,
      elevM: 0,
      summary:
        'A 39 km northern crater whose floor has bounced upward into a smooth ice dome powered by warm subsurface ice.',
      aliases: ['ali baba']
    },
    {
      id: 'enc_aladdin',
      body: 'enceladus',
      name: 'Aladdin Crater',
      shortLabel: 'Aladdin',
      category: 'crater',
      lat: 60.7,
      lon: -26.7,
      elevM: 0,
      summary:
        'Twin domed impact crater right beside Ali Baba, named after characters from One Thousand and One Nights.',
      aliases: ['aladdin']
    },
    {
      id: 'enc_damascus',
      body: 'enceladus',
      name: 'Damascus Sulcus',
      shortLabel: 'Damascus',
      category: 'canyon',
      lat: -80.2,
      lon: -70.0,
      elevM: 0,
      summary:
        'Deep glowing icy trench feeding active cryo-volcanic jets above Enceladus’s global salty liquid ocean.',
      aliases: ['damascus sulcus']
    }
  ],
  europa: [
    {
      id: 'eur_conamara',
      body: 'europa',
      name: 'Conamara Chaos',
      shortLabel: 'Conamara',
      category: 'basin',
      lat: 9.7,
      lon: 87.3,
      elevM: 0,
      summary:
        'Iconic region where Europa’s ice crust shattered and drifted like pack ice over warm salty slush before refreezing.',
      aliases: ['conamara', 'conamara chaos']
    },
    {
      id: 'eur_pwyll',
      body: 'europa',
      name: 'Pwyll Ray Crater',
      shortLabel: 'Pwyll',
      category: 'crater',
      lat: -25.2,
      lon: 88.6,
      elevM: 0,
      summary:
        'A remarkably young 26 km impact crater that flung bright white fresh water-ice rays over 1,000 km across Europa.',
      aliases: ['pwyll', 'pwyll crater']
    },
    {
      id: 'eur_thera',
      body: 'europa',
      name: 'Thera Macula',
      shortLabel: 'Thera Macula',
      category: 'basin',
      lat: -46.7,
      lon: 178.8,
      elevM: 0,
      summary:
        'Reddish-brown chaos zone hiding a suspected giant subsurface liquid water lake the size of the North American Great Lakes.',
      aliases: ['thera macula']
    },
    {
      id: 'eur_tyre',
      body: 'europa',
      name: 'Tyre Multi-Ring Basin',
      shortLabel: 'Tyre Basin',
      category: 'crater',
      lat: 33.6,
      lon: -146.6,
      elevM: 0,
      summary:
        'Concentric ring structure formed when a large asteroid punched nearly straight through the brittle ice shell into the ocean below.',
      aliases: ['tyre basin']
    },
    {
      id: 'eur_agenor',
      body: 'europa',
      name: 'Agenor Linea',
      shortLabel: 'Agenor Linea',
      category: 'canyon',
      lat: -43.5,
      lon: 150.0,
      elevM: 0,
      summary:
        'One of the longest bright icy strike-slip fractures on Europa, stretching over 1,300 km under Jupiter’s tidal tug.',
      aliases: ['agenor linea']
    },
    {
      id: 'eur_callanish',
      body: 'europa',
      name: 'Callanish Basin',
      shortLabel: 'Callanish',
      category: 'basin',
      lat: -16.7,
      lon: 25.5,
      elevM: 0,
      summary:
        'Multi-ring impact scar crossed by sweeping reddish-brown ridges rich in hydrated salts brought up from the deep ocean.',
      aliases: ['callanish']
    }
  ]
};

export const PLANETARY_PATHWAYS: FamousPathway[] = [
  {
    id: 'valles_marineris_run',
    name: 'Valles Marineris Canyon Run',
    country: 'Mars · Coprates Chasma',
    group: 'Solar System',
    body: 'mars',
    description:
      'Sweep east through the towering 7 km red rock walls of Mars’s grand canyon system from Melas Chasma toward Eos Chasma.',
    defaultSpeedKmh: 980,
    defaultAglM: 1800,
    baseElevationM: -3200,
    recommendedWeather: 'clear',
    recommendedLighting: 'golden',
    recommendedHour: 16.5,
    atmosphereTag: 'Amber Canyon Low Sun',
    waypoints: [
      { lat: -10.8, lon: -74.0, elevM: -3400, label: 'Melas Chasma' },
      { lat: -12.4, lon: -68.5, elevM: -3600, label: 'West Coprates' },
      { lat: -13.9, lon: -61.5, elevM: -3800, label: 'Coprates Chasma' },
      { lat: -14.8, lon: -55.2, elevM: -3600, label: 'East Coprates' },
      { lat: -13.4, lon: -48.5, elevM: -3200, label: 'Eos Chasma' },
      { lat: -11.5, lon: -42.5, elevM: -2900, label: 'Capri Chasma' }
    ]
  },
  {
    id: 'olympus_mons_rim',
    name: 'Olympus Mons Caldera Climb',
    country: 'Mars · Tharsis Rise',
    group: 'Solar System',
    body: 'mars',
    description:
      'Ascend the towering basaltic flanks of the Solar System’s tallest volcano and circle its 80 km wide nested summit caldera.',
    defaultSpeedKmh: 1200,
    defaultAglM: 3200,
    baseElevationM: 16000,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 10.5,
    atmosphereTag: 'High-Altitude Stratosphere',
    waypoints: [
      { lat: 15.8, lon: -137.0, elevM: 6000, label: 'Basal Scarp' },
      { lat: 17.5, lon: -135.2, elevM: 14500, label: 'SW Flank' },
      { lat: 18.65, lon: -134.1, elevM: 21000, label: 'West Caldera Rim' },
      { lat: 19.3, lon: -133.2, elevM: 20800, label: 'North Summit' },
      { lat: 18.4, lon: -132.4, elevM: 19500, label: 'East Rim' },
      { lat: 17.2, lon: -133.6, elevM: 15200, label: 'South Flank' }
    ]
  },
  {
    id: 'jezero_delta_survey',
    name: 'Jezero Crater Delta Survey',
    country: 'Mars · Isidis Planitia',
    group: 'Solar System',
    body: 'mars',
    description:
      'Trace Perseverance & Ingenuity’s flight corridor over the ancient western river delta and fractured crater floor.',
    defaultSpeedKmh: 420,
    defaultAglM: 520,
    baseElevationM: -2550,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 14.0,
    atmosphereTag: 'Clear Martian Noon',
    waypoints: [
      { lat: 18.55, lon: 77.22, elevM: -2420, label: 'Neretva Vallis' },
      { lat: 18.46, lon: 77.38, elevM: -2480, label: 'Western Delta' },
      { lat: 18.38, lon: 77.52, elevM: -2550, label: 'Octavia E. Butler' },
      { lat: 18.34, lon: 77.66, elevM: -2560, label: 'Seitah Dunes' },
      { lat: 18.28, lon: 77.82, elevM: -2500, label: 'East Rim Slope' }
    ]
  },
  {
    id: 'hadley_rille_apollo15',
    name: 'Hadley Rille (Apollo 15)',
    country: 'Moon · Apennine Range',
    group: 'Solar System',
    body: 'moon',
    description:
      'Follow the winding 300 m lava gorge past the Apollo 15 landing plain under the towering shadow of Mons Hadley.',
    defaultSpeedKmh: 360,
    defaultAglM: 650,
    baseElevationM: -1650,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 10.0,
    atmosphereTag: 'Crisp Vacuum Sunlight',
    waypoints: [
      { lat: 25.45, lon: 3.30, elevM: -1680, label: 'South Rille' },
      { lat: 25.82, lon: 3.48, elevM: -1650, label: 'St. George Bend' },
      { lat: 26.13, lon: 3.63, elevM: -1620, label: 'Apollo 15 Site' },
      { lat: 26.48, lon: 3.75, elevM: -1640, label: 'North Rille' },
      { lat: 26.82, lon: 4.10, elevM: -1450, label: 'Mons Hadley' }
    ]
  },
  {
    id: 'tycho_crater_sweep',
    name: 'Tycho Crater Rim & Central Peak',
    country: 'Moon · Southern Highlands',
    group: 'Solar System',
    body: 'moon',
    description:
      'Glide across the sunlit terraces of Tycho Crater straight past its jagged 1.6 km central mountain peak.',
    defaultSpeedKmh: 620,
    defaultAglM: 1400,
    baseElevationM: 200,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 11.0,
    atmosphereTag: 'Long Lunar Shadows',
    waypoints: [
      { lat: -43.95, lon: -12.10, elevM: 1600, label: 'SW Rim Wall' },
      { lat: -43.55, lon: -11.65, elevM: -650, label: 'Crater Floor' },
      { lat: -43.31, lon: -11.36, elevM: 950, label: 'Central Peak' },
      { lat: -43.02, lon: -10.95, elevM: -600, label: 'NE Floor' },
      { lat: -42.68, lon: -10.60, elevM: 1450, label: 'NE Terraces' }
    ]
  },
  {
    id: 'apollo_11_approach',
    name: 'Apollo 11 Descent Corridor',
    country: 'Moon · Mare Tranquillitatis',
    group: 'Solar System',
    body: 'moon',
    description:
      'Trace Neil Armstrong and Buzz Aldrin’s iconic final approach across West Crater right onto Tranquility Base.',
    defaultSpeedKmh: 310,
    defaultAglM: 380,
    baseElevationM: -1900,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 9.0,
    atmosphereTag: 'Historic Eagle Approach',
    waypoints: [
      { lat: 0.72, lon: 24.45, elevM: -1880, label: 'High Gate' },
      { lat: 0.70, lon: 24.08, elevM: -1890, label: 'Low Gate' },
      { lat: 0.68, lon: 23.76, elevM: -1900, label: 'West Crater' },
      { lat: 0.6741, lon: 23.473, elevM: -1900, label: 'Tranquility Base' },
      { lat: 0.66, lon: 23.15, elevM: -1905, label: 'Mare Departure' }
    ]
  },
  {
    id: 'titan_huygens_drift',
    name: 'Titan — Huygens Descent & Adiri Dunes',
    country: 'Titan · Saturn System',
    group: 'Solar System',
    body: 'titan',
    description:
      'Glide effortlessly through Titan’s thick golden nitrogen air across sweeping hydrocarbon dune seas toward Huygens’s landing site.',
    defaultSpeedKmh: 240,
    defaultAglM: 420,
    baseElevationM: 0,
    recommendedWeather: 'clear',
    recommendedLighting: 'golden',
    recommendedHour: 15.0,
    atmosphereTag: 'Golden Methane Haze',
    waypoints: [
      { lat: -8.6, lon: 166.2, elevM: 20, label: 'Shangri-La Dunes' },
      { lat: -9.4, lon: 167.0, elevM: 10, label: 'Bright Escarpment' },
      { lat: -10.2, lon: 167.9, elevM: 0, label: 'Huygens Site' },
      { lat: -11.4, lon: 169.1, elevM: 35, label: 'Adiri Riverbeds' },
      { lat: -12.6, lon: 170.3, elevM: 60, label: 'Adiri Highlands' }
    ]
  },
  {
    id: 'enceladus_tiger_stripes',
    name: 'Enceladus — Tiger Stripe Cryo-Geyser Run',
    country: 'Enceladus · Saturn System',
    group: 'Solar System',
    body: 'enceladus',
    description:
      'Skim along blazing white south-polar fissures blasting icy plumes into black space directly beneath ringed Saturn.',
    defaultSpeedKmh: 190,
    defaultAglM: 380,
    baseElevationM: 0,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 11.0,
    atmosphereTag: 'Cryo-Plumes & Ringed Saturn',
    waypoints: [
      { lat: -72.0, lon: -126.0, elevM: 0, label: 'North Rift Gate' },
      { lat: -73.8, lon: -121.0, elevM: 0, label: 'Baghdad Jets' },
      { lat: -75.5, lon: -116.0, elevM: 0, label: 'Tiger Stripe Core' },
      { lat: -77.6, lon: -112.0, elevM: 0, label: 'Ice Curtain' },
      { lat: -79.4, lon: -108.0, elevM: 0, label: 'Damascus Ridge' }
    ]
  },
  {
    id: 'europa_conamara_rift',
    name: 'Europa — Conamara Chaos & Pwyll Rays',
    country: 'Europa · Jupiter System',
    group: 'Solar System',
    body: 'europa',
    description:
      'Trace shattered icebergs and bright white impact rays curving beneath a colossal swirling Jupiter in pitch-black space.',
    defaultSpeedKmh: 460,
    defaultAglM: 580,
    baseElevationM: 0,
    recommendedWeather: 'clear',
    recommendedLighting: 'day',
    recommendedHour: 10.5,
    atmosphereTag: 'Jovian Ice Horizon',
    waypoints: [
      { lat: 12.2, lon: 84.5, elevM: 0, label: 'North Linea' },
      { lat: 9.7, lon: 87.3, elevM: 0, label: 'Conamara Chaos' },
      { lat: 2.0, lon: 87.8, elevM: 0, label: 'Red Rift Plains' },
      { lat: -12.5, lon: 88.2, elevM: 0, label: 'Pwyll Ejecta' },
      { lat: -25.2, lon: 88.6, elevM: 0, label: 'Pwyll Crater' }
    ]
  }
];
