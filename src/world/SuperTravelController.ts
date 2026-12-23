import * as THREE from 'three';
import { LOCATION_PRESETS } from '../aircraft/aircraftConfigs';

export interface ResolvedDestination {
  name: string;
  lat: number;
  lon: number;
  baseElevationM: number;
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
}

const EARTH_RADIUS_KM = 6371.0;
const MAX_SUPER_SPEED_MPS = (40000 * 1000) / 60; // 40,000 km/min = 666,666.67 m/s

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

export async function resolveDestination(rawQuery: string): Promise<ResolvedDestination | null> {
  const cleaned = rawQuery
    .trim()
    .replace(/[.!?,;]+$/g, '')
    .replace(/^the\s+/i, '')
    .trim();
  if (!cleaned) return null;

  const qLower = cleaned.toLowerCase();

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
    return {
      name: shortName,
      lat,
      lon,
      baseElevationM: 0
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

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = THREE.MathUtils.degToRad(lat2 - lat1);
  const dLon = THREE.MathUtils.degToRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(THREE.MathUtils.degToRad(lat1)) *
      Math.cos(THREE.MathUtils.degToRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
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
 * Computes exact integral of a smooth C1 velocity ramp:
 *   speed(u) = fromSpeed + (peak - fromSpeed) * smootherstep(u) on [0, 1]
 * Integral of smootherstep(u) on [0, 1] is 0.5 exactly!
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
  private fromHeadingDeg = 0;
  private peakAltM = 10000;
  private peakSpeedMps = MAX_SUPER_SPEED_MPS;
  private climbDur = 3.8;
  private cruiseDur = 0;
  private descentDur = 4.6;
  private totalDur = 8.4;
  private elapsed = 0;
  private inVr = false;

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
      dest,
      inVr
    } = params;

    this.active = true;
    this.dest = dest;
    this.fromAltM = Math.max(20, fromAltM);
    this.fromSpeedMps = Math.max(0, fromSpeedMps);
    this.fromHeadingDeg = fromHeadingDeg;
    this.fromBaseElevM = fromBaseElevM;
    this.inVr = inVr;

    this.targetAltM = Math.max(this.fromAltM, dest.baseElevationM + 120, 120);
    latLonToUnitVec(fromLat, fromLon, this.uStart);
    latLonToUnitVec(dest.lat, dest.lon, this.uEnd);
    const dot = THREE.MathUtils.clamp(this.uStart.dot(this.uEnd), -1, 1);
    this.omega = Math.acos(dot);

    this.totalKm = Math.max(0.1, haversineKm(fromLat, fromLon, dest.lat, dest.lon));
    const totalM = this.totalKm * 1000;

    // Climb to 10,000 m for trips >= 120 km; proportionally lower arc for short local hops
    this.peakAltM =
      this.totalKm >= 120
        ? 10000
        : Math.max(this.fromAltM + 800, Math.min(10000, Math.max(2500, this.totalKm * 75)));

    this.climbDur = this.totalKm >= 120 ? 3.8 : 2.4;
    this.descentDur = this.totalKm >= 120 ? 4.6 : 2.8;

    // Distance covered purely by ramp up + ramp down at peakSpeedMps:
    // Integral_ramp = 0.5 * (vStart + vPeak) * climbDur + 0.5 * (vPeak + vEnd) * descentDur
    const baseDist = this.fromSpeedMps * (this.climbDur + this.descentDur);
    const rampHalfSum = 0.5 * (this.climbDur + this.descentDur);
    const maxAllowedRampDist = 0.5 * (this.fromSpeedMps + MAX_SUPER_SPEED_MPS) * (this.climbDur + this.descentDur);

    if (totalM >= maxAllowedRampDist) {
      // Full 40,000 km/min stratospheric cruise!
      this.peakSpeedMps = MAX_SUPER_SPEED_MPS;
      const remainM = totalM - maxAllowedRampDist;
      this.cruiseDur = Math.max(0, remainM / MAX_SUPER_SPEED_MPS);
    } else {
      // Scale peak speed cleanly so distance integral equals totalM with zero overshoot
      const neededDelta = Math.max(50, (totalM - baseDist) / rampHalfSum);
      this.peakSpeedMps = THREE.MathUtils.clamp(neededDelta + this.fromSpeedMps, Math.max(80, this.fromSpeedMps), MAX_SUPER_SPEED_MPS);
      this.cruiseDur = 0;
    }

    this.totalDur = this.climbDur + this.cruiseDur + this.descentDur;
    this.elapsed = 0;
    this.curLat = fromLat;
    this.curLon = fromLon;
    this.curAltM = this.fromAltM;
    this.curSpeedMps = this.fromSpeedMps;
    this.curHeadingDeg = fromHeadingDeg;

    return { totalKm: this.totalKm, estSeconds: this.totalDur };
  }

  private integrateDistance(t: number): { distM: number; speedMps: number; phase: 'climbing' | 'cruising' | 'descending' } {
    const v0 = this.fromSpeedMps;
    const vp = this.peakSpeedMps;
    const tc = this.climbDur;
    const tk = this.cruiseDur;
    const td = this.descentDur;

    // Antiderivative of smootherstep(x) = 6x^5 - 15x^4 + 10x^3 is x^6 - 3x^5 + 2.5x^4
    const intSmoother = (x: number) => {
      const c = THREE.MathUtils.clamp(x, 0, 1);
      const c2 = c * c;
      const c4 = c2 * c2;
      return c4 * (c2 - 3 * c + 2.5);
    };

    if (t <= tc) {
      const u = tc > 0 ? t / tc : 1;
      const s = smootherstep(u);
      const speedMps = v0 + (vp - v0) * s;
      const distM = v0 * t + (vp - v0) * tc * intSmoother(u);
      return { distM, speedMps, phase: 'climbing' };
    }

    const distAfterClimb = v0 * tc + (vp - v0) * tc * 0.5;
    if (t <= tc + tk) {
      const dtCruise = t - tc;
      return {
        distM: distAfterClimb + vp * dtCruise,
        speedMps: vp,
        phase: 'cruising'
      };
    }

    const distAfterCruise = distAfterClimb + vp * tk;
    const tdElapsed = Math.min(td, t - tc - tk);
    const u = td > 0 ? tdElapsed / td : 1;
    const s = smootherstep(u);
    const speedMps = vp + (v0 - vp) * s;
    const distM = distAfterCruise + vp * tdElapsed + (v0 - vp) * td * intSmoother(u);
    return { distM, speedMps, phase: 'descending' };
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
        highAltCruise: false
      };
    }

    this.elapsed = Math.min(this.totalDur, this.elapsed + Math.min(Math.max(dt, 0.001), 0.1));
    const arrived = this.elapsed >= this.totalDur;

    const totalIntegral = this.integrateDistance(this.totalDur).distM;
    const cur = this.integrateDistance(this.elapsed);
    const frac = totalIntegral > 0 ? THREE.MathUtils.clamp(cur.distM / totalIntegral, 0, 1) : 1;

    // Exact great-circle spherical slerp (no distortion across antimeridian or poles!)
    if (this.omega < 1e-6 || frac >= 1) {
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

    // Altitude arc: climb smoothly to peakAltM, cruise level, drift back down to targetAltM
    let pitchRad = 0;
    if (cur.phase === 'climbing') {
      const u = this.climbDur > 0 ? this.elapsed / this.climbDur : 1;
      const su = smootherstep(u);
      this.curAltM = THREE.MathUtils.lerp(this.fromAltM, this.peakAltM, su);
      pitchRad = (this.inVr ? 0.22 : 0.40) * Math.sin(u * Math.PI);
    } else if (cur.phase === 'cruising') {
      this.curAltM = this.peakAltM;
      pitchRad = 0;
    } else {
      const u = this.descentDur > 0 ? (this.elapsed - this.climbDur - this.cruiseDur) / this.descentDur : 1;
      const su = smootherstep(u);
      this.curAltM = THREE.MathUtils.lerp(this.peakAltM, this.targetAltM, su);
      pitchRad = -(this.inVr ? 0.18 : 0.32) * Math.sin(u * Math.PI);
    }

    // Instantaneous great-circle bearing (smoothly blends from initial heading during first 1.5s)
    const gcBearing =
      frac < 0.995
        ? greatCircleBearingDeg(this.curLat, this.curLon, this.dest.lat, this.dest.lon)
        : this.dest.headingDeg ?? this.curHeadingDeg;
    if (this.elapsed < 1.5) {
      this.curHeadingDeg = lerpAngleDeg(this.fromHeadingDeg, gcBearing, smootherstep(this.elapsed / 1.5));
    } else {
      this.curHeadingDeg = gcBearing;
    }

    this.curSpeedMps = arrived ? this.fromSpeedMps : cur.speedMps;
    const baseElevationM = THREE.MathUtils.lerp(this.fromBaseElevM, this.dest.baseElevationM, frac);
    const remainingKm = Math.max(0, this.totalKm * (1 - frac));

    if (arrived) {
      this.active = false;
    }

    return {
      active: !arrived,
      arrived,
      phase: cur.phase,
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
      highAltCruise: this.curAltM > 1800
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
