import * as THREE from 'three';
import { LOCATION_PRESETS } from '../aircraft/aircraftConfigs';
import { CelestialBody } from '../types';
import { getPlanetRadiusM, PLANETARY_BODIES, PLANETARY_LANDMARKS, PLANETARY_LOCATIONS } from './PlanetaryData';

export interface ResolvedDestination {
  name: string;
  lat: number;
  lon: number;
  baseElevationM: number;
  body?: CelestialBody;
  presetId?: string;
  headingDeg?: number;
}

export interface SuperTravelStartParams {
  fromLat: number;
  fromLon: number;
  fromAltM: number;
  fromSpeedMps: number;
  fromHeadingDeg: number;
  fromBaseElevM: number;
  fromBody?: CelestialBody;
  dest: ResolvedDestination;
  inVr: boolean;
}

export interface SuperTravelFrame {
  active: boolean;
  arrived: boolean;
  phase: 'climbing' | 'cruising' | 'descending';
  destName: string;
  lat: number;
  lon: number;
  baseElevationM: number;
  altitudeM: number;
  speedMps: number;
  speedKmPerMin: number;
  bearingDeg: number;
  pitchRad: number;
  remainingKm: number;
  totalKm: number;
  progress: number;
  highAltCruise: boolean;
  activeBody: CelestialBody;
  targetBody: CelestialBody;
  fromBody: CelestialBody;
  bodySwitched: boolean;
  isInterplanetary: boolean;
  warpIntensity: number;
  plaidMix: number;
  warpFlash: number;
  cutsceneBanner: string;
}

const EARTH_RADIUS_KM = 6371.0;
const MAX_SUPER_SPEED_MPS = (130000 * 1000) / 60; // 130,000 km/min = 2,166,666.67 m/s
const LUT_SAMPLES = 256;

const PRESET_ALIASES: Record<string, string> = {
  'big ben': 'london',
  'london eye': 'london',
  'tower bridge': 'london',
  'buckingham palace': 'london',
  'westminster': 'london',
  'opera house': 'sydney',
  'sydney opera house': 'sydney',
  'harbour bridge': 'sydney',
  'sydney harbour bridge': 'sydney',
  'circular quay': 'sydney',
  'blue mountains': 'katoomba',
  'three sisters': 'katoomba',
  'ayers rock': 'uluru',
  'manhattan': 'nyc',
  'statue of liberty': 'nyc',
  'times square': 'nyc',
  'new york city': 'nyc',
  'golden gate': 'sfo',
  'golden gate bridge': 'sfo',
  'white cliffs': 'dover',
  'dover cliffs': 'dover',
  'surfers paradise': 'goldcoast',
  'great barrier reef': 'whitsundays',
  'mount matterhorn': 'matterhorn',
  'mt matterhorn': 'matterhorn',
  'tokyo tower': 'tokyo'
};

export async function fetchTerrainElevationM(lat: number, lon: number): Promise<number> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(5)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return 0;
    const json = (await res.json()) as { elevation?: number[] };
    const val = Array.isArray(json.elevation) ? Number(json.elevation[0]) : NaN;
    return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  } catch {
    return 0;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function formatCoordLabel(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${ns}, ${Math.abs(lon).toFixed(4)}°${ew}`;
}

export function parseCoordinateString(raw: string): { lat: number; lon: number } | null {
  const s = raw.trim();
  if (!s) return null;

  const valid = (lat: number, lon: number): { lat: number; lon: number } | null => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat, lon };
  };

  // 1. Google Maps / OSM / Apple Maps URLs
  const gPin = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (gPin) {
    const res = valid(parseFloat(gPin[1]), parseFloat(gPin[2]));
    if (res) return res;
  }
  const gAt = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (gAt) {
    const res = valid(parseFloat(gAt[1]), parseFloat(gAt[2]));
    if (res) return res;
  }
  const qParam = s.match(/[?&](?:q|ll|query)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
  if (qParam) {
    const res = valid(parseFloat(qParam[1]), parseFloat(qParam[2]));
    if (res) return res;
  }
  const osmHash = s.match(/#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/i);
  if (osmHash) {
    const res = valid(parseFloat(osmHash[1]), parseFloat(osmHash[2]));
    if (res) return res;
  }

  // Strip surrounding parens/brackets/quotes for plain coordinate strings
  const cleaned = s.replace(/^[\s(\["'`]+|[\s)\]"'`]+$/g, '').trim();

  // 2. DMS: e.g. 35°58'56.9"N 140°13'13.3"E or 33° 51' 24.5" S, 151° 12' 55.1" E
  const dmsRe =
    /^([NS])?\s*(\d{1,3})\s*[°d:\s]\s*(\d{1,2})\s*['m′:\s]\s*(\d{1,2}(?:\.\d+)?)\s*["s″]?\s*([NS])?[\s,;/]+([EW])?\s*(\d{1,3})\s*[°d:\s]\s*(\d{1,2})\s*['m′:\s]\s*(\d{1,2}(?:\.\d+)?)\s*["s″]?\s*([EW])?$/i;
  const dms = cleaned.match(dmsRe);
  if (dms) {
    const latHemi = (dms[1] || dms[5] || '').toUpperCase();
    const lonHemi = (dms[6] || dms[10] || '').toUpperCase();
    const latMag = Number(dms[2]) + Number(dms[3]) / 60 + Number(dms[4]) / 3600;
    const lonMag = Number(dms[7]) + Number(dms[8]) / 60 + Number(dms[9]) / 3600;
    if (Number(dms[3]) < 60 && Number(dms[4]) < 60 && Number(dms[8]) < 60 && Number(dms[9]) < 60) {
      const lat = latHemi === 'S' ? -latMag : latMag;
      const lon = lonHemi === 'W' ? -lonMag : lonMag;
      const res = valid(lat, lon);
      if (res) return res;
    }
  }

  // 3. Decimal degrees with optional cardinal letters & symbols:
  //    e.g. "35.98248651206596, 140.2203711408657", "-33.8568 151.2153", "35.9825° N, 140.2204° E", "S33.8568 E151.2153"
  const decRe =
    /^([NS])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([NS])?(?:\s*[,;/]\s*|\s+)([EW])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i;
  const dec = cleaned.match(decRe);
  if (dec) {
    const latHemi = (dec[1] || dec[3] || '').toUpperCase();
    const lonHemi = (dec[4] || dec[6] || '').toUpperCase();
    let lat = parseFloat(dec[2]);
    let lon = parseFloat(dec[5]);
    if (latHemi === 'S') lat = -Math.abs(lat);
    else if (latHemi === 'N') lat = Math.abs(lat);
    if (lonHemi === 'W') lon = -Math.abs(lon);
    else if (lonHemi === 'E') lon = Math.abs(lon);
    return valid(lat, lon);
  }

  return null;
}

export async function resolveDestination(rawQuery: string): Promise<ResolvedDestination | null> {
  const cleaned = rawQuery
    .trim()
    .replace(/[.!?,;]+$/g, '')
    .replace(/^the\s+/i, '')
    .trim();
  if (!cleaned) return null;

  // -1. Direct GPS coordinates / DMS / Google Maps or OSM URL
  const parsedCoords = parseCoordinateString(rawQuery);
  if (parsedCoords) {
    const baseElevationM = await fetchTerrainElevationM(parsedCoords.lat, parsedCoords.lon);
    return {
      name: formatCoordLabel(parsedCoords.lat, parsedCoords.lon),
      lat: parsedCoords.lat,
      lon: parsedCoords.lon,
      baseElevationM,
      body: 'earth'
    };
  }

  const qLower = cleaned.toLowerCase();

  // 0. Interplanetary shortcuts ("Go to the Moon", "Go to Mars", "Back to Earth", Apollo/Olympus/Jezero!)
  if (qLower === 'earth' || qLower === 'back to earth' || qLower === 'home planet') {
    const p = LOCATION_PRESETS.sydney;
    return {
      name: `Earth — ${p.name}`,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      body: 'earth',
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }
  if (qLower === 'moon' || qLower === 'luna' || qLower === 'the moon') {
    const p = PLANETARY_LOCATIONS.apollo_11;
    return {
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      body: 'moon',
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }
  if (qLower === 'mars' || qLower === 'red planet') {
    const p = PLANETARY_LOCATIONS.valles_marineris;
    return {
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      body: 'mars',
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }
  if (qLower === 'titan' || qLower === 'saturn') {
    const p = PLANETARY_LOCATIONS.huygens_site;
    return {
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      body: 'titan',
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }
  if (qLower === 'enceladus') {
    const p = PLANETARY_LOCATIONS.tiger_stripes;
    return {
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      body: 'enceladus',
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }
  if (qLower === 'europa' || qLower === 'jupiter') {
    const p = PLANETARY_LOCATIONS.conamara_chaos;
    return {
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      body: 'europa',
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }

  for (const body of PLANETARY_BODIES) {
    const hit = PLANETARY_LANDMARKS[body].find(
      (lm) =>
        lm.name.toLowerCase() === qLower ||
        lm.shortLabel.toLowerCase() === qLower ||
        (lm.aliases ?? []).some((a) => a === qLower || (qLower.length >= 4 && a.includes(qLower)))
    );
    if (hit) {
      return {
        name: hit.name,
        lat: hit.lat,
        lon: hit.lon,
        baseElevationM: hit.elevM,
        body,
        headingDeg: 270
      };
    }
  }

  // 1. Helpful landmark aliases -> built-in presets
  const aliasId = PRESET_ALIASES[qLower];
  if (aliasId && LOCATION_PRESETS[aliasId]) {
    const p = LOCATION_PRESETS[aliasId];
    return {
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      baseElevationM: p.baseElevationM,
      presetId: p.id,
      headingDeg: p.headingDeg
    };
  }

  // 2. Built-in 51 location presets (exact id, exact name, or strong substring match)
  const presets = Object.values(LOCATION_PRESETS);
  const exactMatch = presets.find(
    (p) =>
      p.id.toLowerCase() === qLower ||
      p.name.toLowerCase() === qLower ||
      p.atcName.toLowerCase() === qLower
  );
  if (exactMatch) {
    return {
      name: exactMatch.name,
      lat: exactMatch.lat,
      lon: exactMatch.lon,
      baseElevationM: exactMatch.baseElevationM,
      body: exactMatch.body ?? 'earth',
      presetId: exactMatch.id,
      headingDeg: exactMatch.headingDeg
    };
  }

  if (qLower.length >= 4) {
    const subMatch = presets.find(
      (p) =>
        p.name.toLowerCase().includes(qLower) ||
        p.atcName.toLowerCase() === qLower ||
        (qLower.length >= 6 && p.subtitle.toLowerCase().includes(qLower))
    );
    if (subMatch && !qLower.includes(',')) {
      return {
        name: subMatch.name,
        lat: subMatch.lat,
        lon: subMatch.lon,
        baseElevationM: subMatch.baseElevationM,
        body: subMatch.body ?? 'earth',
        presetId: subMatch.id,
        headingDeg: subMatch.headingDeg
      };
    }
  }

  // 3. Free CORS-enabled OpenStreetMap Nominatim lookup for ANY address, city, or landmark on Earth
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(
      cleaned
    )}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json'
      }
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string; name?: string }>;
    if (!Array.isArray(data) || data.length === 0) return null;
    const item = data[0];
    const lat = parseFloat(item.lat ?? '');
    const lon = parseFloat(item.lon ?? '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const shortName = item.display_name
      ? item.display_name
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(', ')
      : item.name || cleaned;
    const baseElevationM = await fetchTerrainElevationM(lat, lon);
    return {
      name: shortName,
      lat,
      lon,
      baseElevationM
    };
  } catch {
    return null;
  }
}

function latLonToUnitVec(latDeg: number, lonDeg: number, out: THREE.Vector3): THREE.Vector3 {
  const lat = THREE.MathUtils.degToRad(latDeg);
  const lon = THREE.MathUtils.degToRad(lonDeg);
  const cosLat = Math.cos(lat);
  out.set(cosLat * Math.cos(lon), Math.sin(lat), cosLat * Math.sin(lon));
  return out;
}

function unitVecToLatLon(v: THREE.Vector3): { lat: number; lon: number } {
  const n = v.length() || 1;
  const lat = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(v.y / n, -1, 1)));
  const lon = THREE.MathUtils.radToDeg(Math.atan2(v.z, v.x));
  return { lat, lon };
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  radiusKm = EARTH_RADIUS_KM
): number {
  const dLat = THREE.MathUtils.degToRad(lat2 - lat1);
  const dLon = THREE.MathUtils.degToRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(THREE.MathUtils.degToRad(lat1)) *
      Math.cos(THREE.MathUtils.degToRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return radiusKm * c;
}

function greatCircleBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = THREE.MathUtils.degToRad(lat1);
  const p2 = THREE.MathUtils.degToRad(lat2);
  const dLon = THREE.MathUtils.degToRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return (THREE.MathUtils.radToDeg(Math.atan2(y, x)) + 360) % 360;
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

function smootherstep(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Scenic geodesic travel controller with exponential (log-space) velocity & altitude easing,
 * distance-scaled altitude arch (450 m local -> 100 km max intercontinental),
 * a 256-sample pre-integrated cumulative-distance LUT, and continuous great-circle
 * approach tracking so arrival glides smoothly with zero snap or sideways strafe.
 */
export class SuperTravelController {
  public active = false;
  public dest: ResolvedDestination | null = null;
  public fromAltM = 280;
  public fromSpeedMps = 55;
  public targetAltM = 280;
  public totalKm = 0;

  private readonly uStart = new THREE.Vector3();
  private readonly uEnd = new THREE.Vector3();
  private readonly uCur = new THREE.Vector3();
  private omega = 0;

  private fromBaseElevM = 0;
  private fromBody: CelestialBody = 'earth';
  private targetBody: CelestialBody = 'earth';
  private bodyDidSwitch = false;
  private isInterplanetary = false;
  private fromHeadingDeg = 0;
  private finalApproachBearingDeg = 0;
  private curPitchRad = 0;
  private peakAltM = 100000;
  private peakSpeedMps = MAX_SUPER_SPEED_MPS;
  private vFloorMps = 75;
  private climbDur = 8.0;
  private cruiseDur = 0;
  private descentDur = 10.5;
  private totalDur = 18.5;
  private elapsed = 0;
  private inVr = false;

  private readonly cumFrac = new Float64Array(LUT_SAMPLES + 1);
  private totalIntegralM = 1;

  private curLat = 0;
  private curLon = 0;
  private curAltM = 280;
  private curSpeedMps = 0;
  private curHeadingDeg = 0;

  public start(params: SuperTravelStartParams): { totalKm: number; estSeconds: number } {
    const {
      fromLat,
      fromLon,
      fromAltM,
      fromSpeedMps,
      fromHeadingDeg,
      fromBaseElevM,
      fromBody = 'earth',
      dest,
      inVr
    } = params;

    this.active = true;
    this.dest = dest;
    this.fromBody = fromBody;
    this.targetBody = dest.body ?? 'earth';
    this.bodyDidSwitch = false;
    this.isInterplanetary = this.fromBody !== this.targetBody;
    this.fromAltM = Math.max(20, fromAltM);
    this.fromSpeedMps = Math.max(0, fromSpeedMps);
    this.fromHeadingDeg = fromHeadingDeg;
    this.fromBaseElevM = fromBaseElevM;
    this.inVr = inVr;

    this.targetAltM = THREE.MathUtils.clamp(this.fromAltM, 180, 2200);
    latLonToUnitVec(fromLat, fromLon, this.uStart);
    latLonToUnitVec(dest.lat, dest.lon, this.uEnd);
    const dot = THREE.MathUtils.clamp(this.uStart.dot(this.uEnd), -1, 1);
    this.omega = Math.acos(dot);

    const activeRadiusKm = getPlanetRadiusM(this.targetBody) / 1000;
    this.totalKm = this.isInterplanetary
      ? 14500
      : Math.max(0.1, haversineKm(fromLat, fromLon, dest.lat, dest.lon, activeRadiusKm));
    const totalM = this.totalKm * 1000;

    // Distance-scaled scenic peak altitude (450 m local -> 120 km interplanetary orbital leap!)
    let arcPeak: number;
    if (this.isInterplanetary) {
      arcPeak = 120000;
    } else if (this.totalKm <= 15) {
      arcPeak = THREE.MathUtils.lerp(450, 800, this.totalKm / 15);
    } else if (this.totalKm <= 120) {
      arcPeak = THREE.MathUtils.lerp(800, 2600, (this.totalKm - 15) / 105);
    } else if (this.totalKm <= 1000) {
      arcPeak = THREE.MathUtils.lerp(2600, 14000, (this.totalKm - 120) / 880);
    } else if (this.totalKm <= 6000) {
      arcPeak = THREE.MathUtils.lerp(14000, 58000, (this.totalKm - 1000) / 5000);
    } else {
      arcPeak = THREE.MathUtils.lerp(
        58000,
        100000,
        THREE.MathUtils.clamp((this.totalKm - 6000) / 10000, 0, 1)
      );
    }
    this.peakAltM = Math.max(arcPeak, this.fromAltM + 250, this.targetAltM + 250);

    // Consistent punchy 10.8s interplanetary cutscene with ~2.6s of full Spaceballs Plaid Mode!
    if (this.isInterplanetary) {
      this.climbDur = 3.2;
      this.cruiseDur = 3.8;
      this.descentDur = 3.8;
      this.vFloorMps = Math.max(this.fromSpeedMps, 120);
      this.peakSpeedMps = MAX_SUPER_SPEED_MPS;
    } else {
      // Snappy long-haul climbs with silky 5.0–5.8s landing glides so Google 3D Tiles sharpen smoothly
      if (this.totalKm <= 15) {
        this.climbDur = 3.5;
        this.descentDur = 5.0;
      } else if (this.totalKm <= 85) {
        const t = (this.totalKm - 15) / 70;
        this.climbDur = THREE.MathUtils.lerp(3.5, 4.0, t);
        this.descentDur = THREE.MathUtils.lerp(5.0, 5.5, t);
      } else if (this.totalKm <= 500) {
        const t = (this.totalKm - 85) / 415;
        this.climbDur = THREE.MathUtils.lerp(4.0, 4.2, t);
        this.descentDur = THREE.MathUtils.lerp(5.5, 5.8, t);
      } else {
        const t = THREE.MathUtils.clamp((this.totalKm - 500) / 3500, 0, 1);
        this.climbDur = THREE.MathUtils.lerp(4.2, 3.8, t);
        this.descentDur = THREE.MathUtils.lerp(5.8, 5.5, t);
      }

      this.vFloorMps = Math.max(this.fromSpeedMps, 75);

      // Add a gentle scenic cruise plateau on shorter/medium hops (< 600 km)
      const minScenicCruise =
        this.totalKm < 600 ? THREE.MathUtils.lerp(3.5, 6.0, THREE.MathUtils.clamp(this.totalKm / 600, 0, 1)) : 0;

      const maxRampDist = this.integrateRampDist(MAX_SUPER_SPEED_MPS);
      if (totalM >= maxRampDist) {
        this.peakSpeedMps = MAX_SUPER_SPEED_MPS;
        this.cruiseDur = Math.max(0, (totalM - maxRampDist) / MAX_SUPER_SPEED_MPS);
      } else {
        // Binary-search peakSpeedMps so ramp + scenic cruise integral equals totalM cleanly
        this.cruiseDur = minScenicCruise;
        let lo = this.vFloorMps;
        let hi = MAX_SUPER_SPEED_MPS;
        for (let i = 0; i < 18; i++) {
          const mid = (lo + hi) * 0.5;
          const distAtMid = this.integrateRampDist(mid) + mid * this.cruiseDur;
          if (distAtMid < totalM) lo = mid;
          else hi = mid;
        }
        this.peakSpeedMps = THREE.MathUtils.clamp((lo + hi) * 0.5, this.vFloorMps, MAX_SUPER_SPEED_MPS);
        // If even at vFloor the scenic cruise overshoots a tiny hop, shrink cruiseDur gracefully
        const actualAtMin = this.integrateRampDist(this.peakSpeedMps) + this.peakSpeedMps * this.cruiseDur;
        if (actualAtMin > totalM) {
          this.cruiseDur = Math.max(0, (totalM - this.integrateRampDist(this.peakSpeedMps)) / this.peakSpeedMps);
        }
      }
    }

    this.totalDur = this.climbDur + this.cruiseDur + this.descentDur;
    this.buildCumulativeLut();

    this.elapsed = 0;
    this.curLat = fromLat;
    this.curLon = fromLon;
    this.curAltM = this.fromAltM;
    this.curSpeedMps = this.fromSpeedMps;
    this.curHeadingDeg = fromHeadingDeg;
    this.curPitchRad = 0;

    if (this.omega > 1e-5) {
      const sinO = Math.sin(this.omega);
      const fracPrev = 0.999;
      const w0 = Math.sin((1 - fracPrev) * this.omega) / sinO;
      const w1 = Math.sin(fracPrev * this.omega) / sinO;
      this.uCur.set(
        this.uStart.x * w0 + this.uEnd.x * w1,
        this.uStart.y * w0 + this.uEnd.y * w1,
        this.uStart.z * w0 + this.uEnd.z * w1
      );
      const prevLL = unitVecToLatLon(this.uCur);
      this.finalApproachBearingDeg = greatCircleBearingDeg(
        prevLL.lat,
        prevLL.lon,
        dest.lat,
        dest.lon
      );
    } else {
      this.finalApproachBearingDeg = fromHeadingDeg;
    }

    return { totalKm: this.totalKm, estSeconds: this.totalDur };
  }

  private evalSpeed(t: number, vp: number): { speedMps: number; phase: 'climbing' | 'cruising' | 'descending' } {
    const tc = this.climbDur;
    const tk = this.cruiseDur;
    const td = this.descentDur;
    const v0 = this.fromSpeedMps;
    const vf = this.vFloorMps;
    const ratio = Math.max(1, vp / vf);

    if (t <= tc) {
      const u = tc > 0 ? THREE.MathUtils.clamp(t / tc, 0, 1) : 1;
      const expSpeed = vf * Math.pow(ratio, smootherstep(u));
      const blendStart = t < 1.0 ? smootherstep(t / 1.0) : 1;
      return { speedMps: THREE.MathUtils.lerp(v0, expSpeed, blendStart), phase: 'climbing' };
    }

    if (t <= tc + tk) {
      return { speedMps: vp, phase: 'cruising' };
    }

    const tDesc = Math.min(td, t - tc - tk);
    const u = td > 0 ? THREE.MathUtils.clamp(tDesc / td, 0, 1) : 1;
    const expSpeed = vf * Math.pow(ratio, smootherstep(1 - u));
    const remain = Math.max(0, td - tDesc);
    const blendEnd = remain < 2.2 ? smootherstep(remain / 2.2) : 1;
    return { speedMps: THREE.MathUtils.lerp(v0, expSpeed, blendEnd), phase: 'descending' };
  }

  private integrateRampDist(vp: number): number {
    const steps = 64;
    let dist = 0;

    if (this.climbDur > 0) {
      const dt = this.climbDur / steps;
      let prev = this.evalSpeed(0, vp).speedMps;
      for (let i = 1; i <= steps; i++) {
        const cur = this.evalSpeed(i * dt, vp).speedMps;
        dist += 0.5 * (prev + cur) * dt;
        prev = cur;
      }
    }

    if (this.descentDur > 0) {
      const dt = this.descentDur / steps;
      const tStart = this.climbDur + this.cruiseDur;
      let prev = this.evalSpeed(tStart, vp).speedMps;
      for (let i = 1; i <= steps; i++) {
        const cur = this.evalSpeed(tStart + i * dt, vp).speedMps;
        dist += 0.5 * (prev + cur) * dt;
        prev = cur;
      }
    }

    return dist;
  }

  private buildCumulativeLut(): void {
    const dt = this.totalDur / LUT_SAMPLES;
    let acc = 0;
    this.cumFrac[0] = 0;
    let prevSpeed = this.evalSpeed(0, this.peakSpeedMps).speedMps;
    for (let i = 1; i <= LUT_SAMPLES; i++) {
      const curSpeed = this.evalSpeed(i * dt, this.peakSpeedMps).speedMps;
      acc += 0.5 * (prevSpeed + curSpeed) * dt;
      this.cumFrac[i] = acc;
      prevSpeed = curSpeed;
    }
    this.totalIntegralM = Math.max(1, acc);
    for (let i = 1; i <= LUT_SAMPLES; i++) {
      this.cumFrac[i] /= this.totalIntegralM;
    }
  }

  private sampleProgress(t: number): number {
    if (this.totalDur <= 0) return 1;
    const fIdx = THREE.MathUtils.clamp((t / this.totalDur) * LUT_SAMPLES, 0, LUT_SAMPLES);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(LUT_SAMPLES, i0 + 1);
    const alpha = fIdx - i0;
    return THREE.MathUtils.lerp(this.cumFrac[i0], this.cumFrac[i1], alpha);
  }

  private evalAltitude(t: number): number {
    const tc = this.climbDur;
    const tk = this.cruiseDur;
    const td = this.descentDur;
    const archBase = Math.max(this.fromAltM, this.targetAltM, this.peakAltM * 0.92);

    if (t <= tc) {
      const u = tc > 0 ? THREE.MathUtils.clamp(t / tc, 0, 1) : 1;
      const safeFrom = Math.max(20, this.fromAltM);
      return safeFrom * Math.pow(Math.max(1, archBase / safeFrom), smootherstep(u));
    }

    if (t <= tc + tk) {
      const u = tk > 0 ? THREE.MathUtils.clamp((t - tc) / tk, 0, 1) : 0.5;
      return THREE.MathUtils.lerp(archBase, this.peakAltM, Math.sin(u * Math.PI));
    }

    const u = td > 0 ? THREE.MathUtils.clamp((t - tc - tk) / td, 0, 1) : 1;
    // Log-space descent so suborbital 100 km peaks glide gently through final few km while 3D buildings sharpen
    const safeTarget = Math.max(20, this.targetAltM);
    return safeTarget * Math.pow(Math.max(1, archBase / safeTarget), smootherstep(1 - u));
  }

  public update(dt: number): SuperTravelFrame {
    if (!this.active || !this.dest) {
      return {
        active: false,
        arrived: false,
        phase: 'cruising',
        destName: '',
        lat: this.curLat,
        lon: this.curLon,
        baseElevationM: 0,
        altitudeM: this.curAltM,
        speedMps: this.curSpeedMps,
        speedKmPerMin: (this.curSpeedMps * 60) / 1000,
        bearingDeg: this.curHeadingDeg,
        pitchRad: 0,
        remainingKm: 0,
        totalKm: this.totalKm,
        progress: 1,
        highAltCruise: false,
        activeBody: this.targetBody,
        targetBody: this.targetBody,
        fromBody: this.fromBody,
        bodySwitched: false,
        isInterplanetary: false,
        warpIntensity: 0,
        plaidMix: 0,
        warpFlash: 0,
        cutsceneBanner: ''
      };
    }

    const stepDt = Math.min(Math.max(dt, 0.001), 0.1);
    const prevAlt = this.curAltM;
    this.elapsed = Math.min(this.totalDur, this.elapsed + stepDt);
    const arrived = this.elapsed >= this.totalDur;
    const uTime = this.totalDur > 0 ? THREE.MathUtils.clamp(this.elapsed / this.totalDur, 0, 1) : 1;

    const evalCur = this.evalSpeed(this.elapsed, this.peakSpeedMps);
    const frac = arrived ? 1 : this.sampleProgress(this.elapsed);

    let bodySwitched = false;
    if (this.isInterplanetary && !this.bodyDidSwitch && uTime >= 0.50) {
      this.bodyDidSwitch = true;
      bodySwitched = true;
    }

    let warpIntensity = 0;
    let plaidMix = 0;
    let warpFlash = 0;
    let cutsceneBanner = '';
    if (this.isInterplanetary && !arrived) {
      warpIntensity =
        smootherstep((uTime - 0.16) / 0.16) * (1 - smootherstep((uTime - 0.70) / 0.14));
      plaidMix =
        smootherstep((uTime - 0.34) / 0.08) * (1 - smootherstep((uTime - 0.66) / 0.08));
      warpFlash =
        Math.exp(-Math.pow((uTime - 0.38) / 0.032, 2)) * 0.75 +
        Math.exp(-Math.pow((uTime - 0.68) / 0.035, 2)) * 0.85;

      const labelOf = (b: CelestialBody) =>
        b === 'moon'
          ? 'Moon'
          : b === 'mars'
          ? 'Mars'
          : b === 'titan'
          ? 'Titan'
          : b === 'enceladus'
          ? 'Enceladus'
          : b === 'europa'
          ? 'Europa'
          : 'Earth';
      if (uTime < 0.35) {
        cutsceneBanner = `🚀 Escaping ${labelOf(this.fromBody)} — Preparing for Ludicrous Speed...`;
      } else if (uTime < 0.70) {
        cutsceneBanner = `🏁 LUDICROUS SPEED! THEY'VE GONE TO PLAID! → ${labelOf(this.targetBody)}`;
      } else {
        cutsceneBanner = `✨ Exiting Warp — Descending onto ${this.dest.name}`;
      }
    }

    // For interplanetary leaps, climb straight out above origin, flip globe at apex, then descend straight onto destination!
    if (this.isInterplanetary) {
      if (!this.bodyDidSwitch) {
        const startLL = unitVecToLatLon(this.uStart);
        this.curLat = startLL.lat;
        this.curLon = startLL.lon;
      } else {
        this.curLat = this.dest.lat;
        this.curLon = this.dest.lon;
      }
    } else if (this.omega < 1e-6 || frac >= 1) {
      this.curLat = this.dest.lat;
      this.curLon = this.dest.lon;
    } else if (frac <= 0) {
      const startLL = unitVecToLatLon(this.uStart);
      this.curLat = startLL.lat;
      this.curLon = startLL.lon;
    } else {
      const sinO = Math.sin(this.omega);
      const w0 = Math.sin((1 - frac) * this.omega) / sinO;
      const w1 = Math.sin(frac * this.omega) / sinO;
      this.uCur.set(
        this.uStart.x * w0 + this.uEnd.x * w1,
        this.uStart.y * w0 + this.uEnd.y * w1,
        this.uStart.z * w0 + this.uEnd.z * w1
      );
      const ll = unitVecToLatLon(this.uCur);
      this.curLat = ll.lat;
      this.curLon = ll.lon;
    }

    this.curAltM = this.evalAltitude(this.elapsed);
    this.curSpeedMps = arrived ? this.fromSpeedMps : evalCur.speedMps;

    const baseElevationM = THREE.MathUtils.lerp(this.fromBaseElevM, this.dest.baseElevationM, frac);
    const remainingKm = Math.max(0, this.totalKm * (1 - frac));

    // Gentle pitch angle proportional to vertical climb/descent rate, leveled smoothly over final 1.5s
    const vertRate = (this.curAltM - prevAlt) / stepDt;
    const maxPitch = this.inVr ? 0.16 : 0.26;
    const remainSec = Math.max(0, this.totalDur - this.elapsed);
    const levelBlend = remainSec < 1.5 ? smootherstep(remainSec / 1.5) : 1;
    const targetPitch =
      THREE.MathUtils.clamp(
        Math.atan2(vertRate, Math.max(80, this.curSpeedMps)),
        -maxPitch,
        maxPitch
      ) * levelBlend;
    this.curPitchRad += (targetPitch - this.curPitchRad) * (1 - Math.exp(-stepDt * 5.5));
    const pitchRad = arrived ? 0 : this.curPitchRad;

    // Continuous great-circle tangent tracking through touchdown (zero snap, zero sideways strafe)
    const trackBearing =
      this.omega < 1e-5 || remainingKm < 1.5 || frac >= 0.995
        ? this.finalApproachBearingDeg
        : greatCircleBearingDeg(this.curLat, this.curLon, this.dest.lat, this.dest.lon);
    if (this.elapsed < 2.8) {
      this.curHeadingDeg = lerpAngleDeg(
        this.fromHeadingDeg,
        trackBearing,
        smootherstep(this.elapsed / 2.8)
      );
    } else {
      this.curHeadingDeg = trackBearing;
    }

    if (arrived) {
      this.active = false;
    }

    return {
      active: !arrived,
      arrived,
      phase: evalCur.phase,
      destName: this.dest.name,
      lat: this.curLat,
      lon: this.curLon,
      baseElevationM,
      altitudeM: this.curAltM,
      speedMps: this.curSpeedMps,
      speedKmPerMin: (this.curSpeedMps * 60) / 1000,
      bearingDeg: this.curHeadingDeg,
      pitchRad,
      remainingKm,
      totalKm: this.totalKm,
      progress: frac,
      highAltCruise: this.curAltM > 1400,
      activeBody: this.isInterplanetary && !this.bodyDidSwitch ? this.fromBody : this.targetBody,
      targetBody: this.targetBody,
      fromBody: this.fromBody,
      bodySwitched,
      isInterplanetary: this.isInterplanetary,
      warpIntensity,
      plaidMix,
      warpFlash,
      cutsceneBanner
    };
  }

  public abort(): {
    lat: number;
    lon: number;
    altM: number;
    speedMps: number;
    headingDeg: number;
    baseElevationM: number;
  } {
    this.active = false;
    return {
      lat: this.curLat,
      lon: this.curLon,
      altM: Math.min(this.curAltM, Math.max(this.fromAltM, 1200)),
      speedMps: Math.min(this.curSpeedMps, Math.max(this.fromSpeedMps, 277.78)),
      headingDeg: this.curHeadingDeg,
      baseElevationM: 0
    };
  }
}
