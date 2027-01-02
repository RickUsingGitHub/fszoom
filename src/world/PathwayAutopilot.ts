import * as THREE from 'three';
import { ArmsOutInput } from '../physics/FlightDynamics';
import { CelestialBody, ControlInputs, FlightState } from '../types';
import { FamousPathway, getPathwayById, PathwayWaypoint } from './FamousPathways';
import { getMetersPerDegLat, getPlanetRadiusM } from './PlanetaryData';

export type PathwayStatus = 'on_route' | 'exploring' | 'returning' | 'paused' | 'completed';

export interface PathwayTelemetry {
  active: boolean;
  pathwayId: string;
  pathwayName: string;
  country: string;
  status: PathwayStatus;
  progressPct: number;
  flownKm: number;
  totalKm: number;
  crossTrackM: number;
  targetSpeedKmh: number;
  targetAglM: number;
  nextLandmark: string;
  distToNextLandmarkM: number;
  reversed: boolean;
  paused: boolean;
  isLoop: boolean;
  lapCount: number;
  bannerText: string;
}

interface SplineSample {
  lat: number;
  lon: number;
  elevM: number;
  aglM: number;
  cumDistM: number;
  x: number;
  z: number;
}

interface PathwayLandmark {
  name: string;
  lat: number;
  lon: number;
  elevM: number;
  aglM: number;
  cumDistM: number;
  sprite: THREE.Sprite;
  tex: THREE.CanvasTexture;
}

const EARTH_RADIUS_M = 6371000;

function haversineM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  radiusM = EARTH_RADIUS_M
): number {
  const dLat = THREE.MathUtils.degToRad(lat2 - lat1);
  const dLon = THREE.MathUtils.degToRad(lon2 - lon1);
  const p1 = THREE.MathUtils.degToRad(lat1);
  const p2 = THREE.MathUtils.degToRad(lat2);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * radiusM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = THREE.MathUtils.degToRad(lat1);
  const p2 = THREE.MathUtils.degToRad(lat2);
  const dLon = THREE.MathUtils.degToRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return (THREE.MathUtils.radToDeg(Math.atan2(y, x)) + 360) % 360;
}

function smootherstep(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function wrapAngleRad(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function makeLandmarkLabel(text: string, isEndpoint: boolean): { sprite: THREE.Sprite; tex: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isEndpoint ? 'rgba(12, 34, 58, 0.90)' : 'rgba(7, 17, 30, 0.80)';
  ctx.strokeStyle = isEndpoint ? '#38bdf8' : 'rgba(125, 211, 252, 0.72)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(10, 12, 492, 72, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isEndpoint ? '#e0f2fe' : '#f1f5f9';
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = text.length > 28 ? `${text.slice(0, 27)}…` : text;
  ctx.fillText(label, 256, 48);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      fog: true
    })
  );
  return { sprite, tex };
}

export class PathwayAutopilot {
  public readonly group = new THREE.Group();

  private enabled = false;
  private visualsVisible = true;
  private pathway: FamousPathway = getPathwayById('great_wall');
  private celestialBody: CelestialBody = 'earth';
  private reversed = false;
  private paused = false;
  private completed = false;
  private isLoop = false;
  private lapCount = 1;

  private originLat = 40.354;
  private originLon = 116.017;
  private baseElevationM = 640;

  private samples: SplineSample[] = [];
  private totalLengthM = 1000;
  private landmarks: PathwayLandmark[] = [];

  private ribbonLine: THREE.Line | null = null;
  private ribbonGeo: THREE.BufferGeometry | null = null;
  private readonly ribbonMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.56
  });

  // Autopilot state
  private targetSpeedKmh = 195;
  private targetAglM = 180;
  private curS = 0;
  private nearestIdx = 0;
  private manualOverrideTimer = 0;
  private apAuthority = 1.0;
  private currentBankRad = 0;
  private currentTurnRate = 0;
  private apYaw = 0;
  private apYawInit = false;
  private turnaroundSign = 0;
  private smoothedGroundY = 0;
  private groundInit = false;
  private smoothedAglM = 180;
  private aglInit = false;
  private terrainSampleAccum = 0;
  private sampledAheadY = 0;
  private envelopeHoldBuffer: Array<{ t: number; y: number }> = [];
  private envelopeClock = 0;
  private currentVy = 0;
  private smoothedPitchRad = 0;
  private status: PathwayStatus = 'on_route';
  private bannerText = '';
  private bannerTimer = 0;

  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _targetQuat = new THREE.Quaternion();
  private readonly _targetVel = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.group.name = 'pathway_autopilot';
    this.group.visible = false;
    scene.add(this.group);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled && this.visualsVisible;
    if (!enabled) {
      this.manualOverrideTimer = 0;
      this.apAuthority = 1.0;
    }
  }

  public setVisualsVisible(visible: boolean): void {
    this.visualsVisible = visible;
    this.group.visible = this.enabled && visible;
  }

  public setCelestialBody(body: CelestialBody): void {
    this.celestialBody = body;
  }

  public getPathway(): FamousPathway {
    return this.pathway;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public isReversed(): boolean {
    return this.reversed;
  }

  public getTargetSpeedKmh(): number {
    return this.targetSpeedKmh;
  }

  public getTargetAglM(): number {
    return this.targetAglM;
  }

  public setTargetSpeedKmh(kmh: number): void {
    this.targetSpeedKmh = Math.round(THREE.MathUtils.clamp(kmh, 50, 1200));
  }

  public adjustSpeedKmh(delta: number): void {
    this.setTargetSpeedKmh(this.targetSpeedKmh + delta);
    this.setBanner(`AP Speed: ${this.targetSpeedKmh} km/h`, 1.8);
  }

  public setTargetAglM(aglM: number): void {
    this.targetAglM = Math.round(THREE.MathUtils.clamp(aglM, 20, 5000));
    this.rebuildVisualPositions();
  }

  public adjustAglM(delta: number): void {
    this.setTargetAglM(this.targetAglM + delta);
    this.setBanner(`AP Height AGL: ${this.targetAglM} m`, 1.8);
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.status = paused ? 'paused' : 'on_route';
    this.setBanner(paused ? '⏸ Autopilot Paused — Free Flight' : '▶ Autopilot Resumed', 2.0);
  }

  public togglePaused(): boolean {
    this.setPaused(!this.paused);
    return this.paused;
  }

  public toggleReversed(): boolean {
    this.reversed = !this.reversed;
    this.rebuildSpline(this.originLat, this.originLon, this.baseElevationM);
    this.curS = Math.max(0, this.totalLengthM - this.curS);
    this.nearestIdx = this.findNearestIdxAround(0, 0, true);
    this.completed = false;
    this.lapCount = 1;
    this.paused = false;
    this.manualOverrideTimer = 0;
    this.apAuthority = 0.2;
    this.groundInit = false;
    this.aglInit = false;
    this.envelopeHoldBuffer.length = 0;
    this.envelopeClock = 0;
    this.currentVy = 0;
    this.smoothedPitchRad = 0;
    this.currentTurnRate = 0;
    this.apYawInit = false;
    this.turnaroundSign = 0;
    this.setBanner(
      this.reversed ? `⇄ Reversed: ${this.pathway.name}` : `⇄ Forward: ${this.pathway.name}`,
      2.6
    );
    return this.reversed;
  }

  public loadPathway(pathwayId: string, resetDirection = true): FamousPathway {
    this.pathway = getPathwayById(pathwayId);
    this.celestialBody = this.pathway.body ?? 'earth';
    if (resetDirection) this.reversed = false;
    this.paused = false;
    this.completed = false;
    this.lapCount = 1;
    this.targetSpeedKmh = this.pathway.defaultSpeedKmh;
    this.targetAglM = this.pathway.defaultAglM;
    this.curS = 0;
    this.nearestIdx = 0;
    this.manualOverrideTimer = 0;
    this.apAuthority = 1.0;
    this.currentBankRad = 0;
    this.groundInit = false;
    this.aglInit = false;
    this.envelopeHoldBuffer.length = 0;
    this.envelopeClock = 0;
    this.currentVy = 0;
    this.smoothedPitchRad = 0;
    this.currentTurnRate = 0;
    this.apYawInit = false;
    this.turnaroundSign = 0;
    this.status = 'on_route';

    const wps = this.getOrderedWaypoints();
    const first = wps[0];
    this.originLat = first.lat;
    this.originLon = first.lon;
    this.baseElevationM = this.pathway.baseElevationM;
    this.rebuildSpline(this.originLat, this.originLon, this.baseElevationM);
    this.setBanner(
      this.isLoop
        ? `🔁 ${this.pathway.name} · Loop Autopilot Engaged`
        : `🗺️ ${this.pathway.name} · Autopilot Engaged`,
      4.0
    );
    return this.pathway;
  }

  public getStartPose(): {
    lat: number;
    lon: number;
    baseElevationM: number;
    startAltM: number;
    headingDeg: number;
  } {
    const wps = this.getOrderedWaypoints();
    const p0 = wps[0];
    const p1 = wps[1] || p0;
    const hdg = bearingDeg(p0.lat, p0.lon, p1.lat, p1.lon);
    return {
      lat: p0.lat,
      lon: p0.lon,
      baseElevationM: p0.elevM,
      startAltM: p0.aglM ?? this.targetAglM,
      headingDeg: hdg
    };
  }

  public onOriginRecentered(lat: number, lon: number, baseElevationM: number): void {
    this.originLat = lat;
    this.originLon = lon;
    this.baseElevationM = baseElevationM;
    this.groundInit = false;
    this.envelopeHoldBuffer.length = 0;
    this.envelopeClock = 0;
    this.apYawInit = false;
    this.turnaroundSign = 0;
    this.rebuildVisualPositions();
  }

  private setBanner(text: string, durationSec: number): void {
    this.bannerText = text;
    this.bannerTimer = durationSec;
  }

  private getOrderedWaypoints(): PathwayWaypoint[] {
    return this.reversed ? [...this.pathway.waypoints].reverse() : this.pathway.waypoints;
  }

  private latLonToLocalXZ(lat: number, lon: number): { x: number; z: number } {
    const mPerLat = getMetersPerDegLat(this.celestialBody);
    const mPerLon = mPerLat * Math.max(0.12, Math.cos(THREE.MathUtils.degToRad(this.originLat)));
    return {
      x: (lon - this.originLon) * mPerLon,
      z: -(lat - this.originLat) * mPerLat
    };
  }

  private clearVisuals(): void {
    if (this.ribbonLine) {
      this.group.remove(this.ribbonLine);
      this.ribbonLine = null;
    }
    if (this.ribbonGeo) {
      this.ribbonGeo.dispose();
      this.ribbonGeo = null;
    }
    for (const lm of this.landmarks) {
      this.group.remove(lm.sprite);
      lm.sprite.material.dispose();
      lm.tex.dispose();
    }
    this.landmarks.length = 0;
  }

  private rebuildSpline(originLat: number, originLon: number, baseElevationM: number): void {
    this.originLat = originLat;
    this.originLon = originLon;
    this.baseElevationM = baseElevationM;
    this.clearVisuals();

    const wps = this.getOrderedWaypoints();
    const n = wps.length;
    if (n < 2) {
      this.samples = [];
      this.totalLengthM = 1;
      this.isLoop = false;
      return;
    }

    const rPlanet = getPlanetRadiusM(this.celestialBody);
    const loopCandidate =
      n >= 3 && haversineM(wps[0].lat, wps[0].lon, wps[n - 1].lat, wps[n - 1].lon, rPlanet) <= 250;

    const subdivisions = Math.max(18, Math.min(36, Math.round(210 / (n - 1))));
    const raw: SplineSample[] = [];
    let accDist = 0;
    const wpAgl = (wp: PathwayWaypoint): number => wp.aglM ?? this.pathway.defaultAglM;

    if (loopCandidate) {
      // Closed periodic C1 Catmull-Rom spline over the unique loop vertices (n - 1)
      const m = n - 1;
      for (let i = 0; i < m; i++) {
        const p0 = wps[(i - 1 + m) % m];
        const p1 = wps[i];
        const p2 = wps[(i + 1) % m];
        const p3 = wps[(i + 2) % m];
        for (let s = 0; s < subdivisions; s++) {
          const t = s / subdivisions;
          const lat = catmullRom(p0.lat, p1.lat, p2.lat, p3.lat, t);
          const lon = catmullRom(p0.lon, p1.lon, p2.lon, p3.lon, t);
          const elevM = Math.max(0, catmullRom(p0.elevM, p1.elevM, p2.elevM, p3.elevM, t));
          const aglM = THREE.MathUtils.lerp(wpAgl(p1), wpAgl(p2), smootherstep(t));
          if (raw.length > 0) {
            const prev = raw[raw.length - 1];
            accDist += haversineM(prev.lat, prev.lon, lat, lon, rPlanet);
          }
          const xz = this.latLonToLocalXZ(lat, lon);
          raw.push({ lat, lon, elevM, aglM, cumDistM: accDist, x: xz.x, z: xz.z });
        }
      }
      // Close seam exactly onto wps[0]
      const closeWp = wps[0];
      const prev = raw[raw.length - 1];
      accDist += haversineM(prev.lat, prev.lon, closeWp.lat, closeWp.lon, rPlanet);
      const closeXz = this.latLonToLocalXZ(closeWp.lat, closeWp.lon);
      raw.push({
        lat: closeWp.lat,
        lon: closeWp.lon,
        elevM: closeWp.elevM,
        aglM: wpAgl(closeWp),
        cumDistM: accDist,
        x: closeXz.x,
        z: closeXz.z
      });
    } else {
      for (let i = 0; i < n - 1; i++) {
        const p0 = wps[Math.max(0, i - 1)];
        const p1 = wps[i];
        const p2 = wps[i + 1];
        const p3 = wps[Math.min(n - 1, i + 2)];
        const steps = subdivisions;
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const lat = catmullRom(p0.lat, p1.lat, p2.lat, p3.lat, t);
          const lon = catmullRom(p0.lon, p1.lon, p2.lon, p3.lon, t);
          const elevM = Math.max(0, catmullRom(p0.elevM, p1.elevM, p2.elevM, p3.elevM, t));
          // Zero-overshoot C2 smoothstep interpolation for optional per-waypoint AGL heights
          const aglM = THREE.MathUtils.lerp(wpAgl(p1), wpAgl(p2), smootherstep(t));
          if (raw.length > 0) {
            const prev = raw[raw.length - 1];
            accDist += haversineM(prev.lat, prev.lon, lat, lon, rPlanet);
          }
          const xz = this.latLonToLocalXZ(lat, lon);
          raw.push({ lat, lon, elevM, aglM, cumDistM: accDist, x: xz.x, z: xz.z });
        }
      }

      // Final exact waypoint
      const lastWp = wps[n - 1];
      const prev = raw[raw.length - 1];
      accDist += haversineM(prev.lat, prev.lon, lastWp.lat, lastWp.lon, rPlanet);
      const lastXz = this.latLonToLocalXZ(lastWp.lat, lastWp.lon);
      raw.push({
        lat: lastWp.lat,
        lon: lastWp.lon,
        elevM: lastWp.elevM,
        aglM: wpAgl(lastWp),
        cumDistM: accDist,
        x: lastXz.x,
        z: lastXz.z
      });
    }

    this.isLoop = loopCandidate && accDist >= 250;
    this.samples = raw;
    this.totalLengthM = Math.max(100, accDist);

    // Build sky-ribbon Line
    const verts = new Float32Array(raw.length * 3);
    this.ribbonGeo = new THREE.BufferGeometry();
    this.ribbonGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    this.ribbonLine = new THREE.Line(this.ribbonGeo, this.ribbonMat);
    this.ribbonLine.frustumCulled = false;
    this.group.add(this.ribbonLine);

    // Build floating landmark sprites for named waypoints
    for (let i = 0; i < wps.length; i++) {
      // Skip duplicate closing endpoint label on closed loops
      if (this.isLoop && i === wps.length - 1) continue;
      const wp = wps[i];
      if (!wp.label) continue;
      // Find closest sample cumDistM for this waypoint
      let bestS = 0;
      if (this.isLoop && i === 0) {
        bestS = 0;
      } else {
        let bestD = Infinity;
        for (let k = 0; k < raw.length; k++) {
          const d = haversineM(raw[k].lat, raw[k].lon, wp.lat, wp.lon, rPlanet);
          if (d < bestD) {
            bestD = d;
            bestS = raw[k].cumDistM;
          }
        }
      }
      const displayLabel = wp.aglM !== undefined ? `${wp.label} · ${wp.aglM}m` : wp.label;
      const { sprite, tex } = makeLandmarkLabel(displayLabel, i === 0 || i === wps.length - 1);
      this.group.add(sprite);
      this.landmarks.push({
        name: wp.label,
        lat: wp.lat,
        lon: wp.lon,
        elevM: wp.elevM,
        aglM: wpAgl(wp),
        cumDistM: bestS,
        sprite,
        tex
      });
    }

    this.rebuildVisualPositions();
  }

  private rebuildVisualPositions(): void {
    if (!this.ribbonGeo || this.samples.length === 0) return;
    const posAttr = this.ribbonGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const aglOffsetM = this.targetAglM - this.pathway.defaultAglM;

    for (let i = 0; i < this.samples.length; i++) {
      const sp = this.samples[i];
      const xz = this.latLonToLocalXZ(sp.lat, sp.lon);
      sp.x = xz.x;
      sp.z = xz.z;
      const sampleAgl = THREE.MathUtils.clamp(sp.aglM + aglOffsetM, 20, 5000);
      const ribbonLift = Math.max(20, sampleAgl * 0.65);
      arr[i * 3 + 0] = sp.x;
      arr[i * 3 + 1] = sp.elevM - this.baseElevationM + ribbonLift;
      arr[i * 3 + 2] = sp.z;
    }
    posAttr.needsUpdate = true;

    for (const lm of this.landmarks) {
      const xz = this.latLonToLocalXZ(lm.lat, lm.lon);
      const lmAgl = THREE.MathUtils.clamp(lm.aglM + aglOffsetM, 20, 5000);
      const lmLift = Math.max(20, lmAgl * 0.65);
      lm.sprite.position.set(xz.x, lm.elevM - this.baseElevationM + lmLift + 65, xz.z);
    }
  }

  private findNearestIdxAround(px: number, pz: number, fullScan = false): number {
    if (this.samples.length === 0) return 0;
    let bestIdx = this.nearestIdx;
    let bestD2 = Infinity;
    if (this.isLoop && !fullScan && this.samples.length > 1) {
      const loopCount = this.samples.length - 1;
      for (let offset = -28; offset <= 36; offset++) {
        const i = (((this.nearestIdx + offset) % loopCount) + loopCount) % loopCount;
        const sp = this.samples[i];
        const dx = sp.x - px;
        const dz = sp.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    } else {
      const start = fullScan ? 0 : Math.max(0, this.nearestIdx - 28);
      const end = fullScan ? this.samples.length - 1 : Math.min(this.samples.length - 1, this.nearestIdx + 36);
      for (let i = start; i <= end; i++) {
        const sp = this.samples[i];
        const dx = sp.x - px;
        const dz = sp.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }
    // Global fallback if user wandered > 5 km off-course or switched direction
    if (!fullScan && bestD2 > 5000 * 5000) {
      return this.findNearestIdxAround(px, pz, true);
    }
    return bestIdx;
  }

  /**
   * Continuous sub-segment projection onto the spline so curS & crossTrackM never jump discretely!
   */
  private projectOntoSpline(px: number, pz: number): { curS: number; crossTrackM: number } {
    const n = this.samples.length;
    if (n < 2) return { curS: 0, crossTrackM: 0 };
    const idx = this.findNearestIdxAround(px, pz, false);
    this.nearestIdx = idx;

    let bestS = this.samples[idx].cumDistM;
    let bestD2 =
      (this.samples[idx].x - px) * (this.samples[idx].x - px) +
      (this.samples[idx].z - pz) * (this.samples[idx].z - pz);

    const checkSeg = (i0: number, i1: number) => {
      if (i0 < 0 || i1 >= n) return;
      const a = this.samples[i0];
      const b = this.samples[i1];
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const len2 = vx * vx + vz * vz;
      if (len2 < 0.0001) return;
      const t = THREE.MathUtils.clamp(((px - a.x) * vx + (pz - a.z) * vz) / len2, 0, 1);
      const qx = a.x + vx * t;
      const qz = a.z + vz * t;
      const d2 = (qx - px) * (qx - px) + (qz - pz) * (qz - pz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestS = THREE.MathUtils.lerp(a.cumDistM, b.cumDistM, t);
      }
    };

    if (this.isLoop) {
      const loopCount = n - 1;
      if (idx === 0) checkSeg(loopCount - 1, loopCount);
      else checkSeg(idx - 1, idx);
      checkSeg(idx, idx + 1);
      if (bestS >= this.totalLengthM - 0.001) bestS = 0;
    } else {
      checkSeg(idx - 1, idx);
      checkSeg(idx, idx + 1);
    }
    return { curS: bestS, crossTrackM: Math.sqrt(bestD2) };
  }

  private sampleAtDistance(targetS: number): SplineSample {
    const clamped = this.isLoop
      ? ((targetS % this.totalLengthM) + this.totalLengthM) % this.totalLengthM
      : THREE.MathUtils.clamp(targetS, 0, this.totalLengthM);
    const n = this.samples.length;
    if (n === 0) {
      return { lat: 0, lon: 0, elevM: 0, aglM: this.targetAglM, cumDistM: 0, x: 0, z: 0 };
    }
    for (let i = 1; i < n; i++) {
      if (this.samples[i].cumDistM >= clamped) {
        const a = this.samples[i - 1];
        const b = this.samples[i];
        const span = Math.max(0.001, b.cumDistM - a.cumDistM);
        const t = (clamped - a.cumDistM) / span;
        return {
          lat: THREE.MathUtils.lerp(a.lat, b.lat, t),
          lon: THREE.MathUtils.lerp(a.lon, b.lon, t),
          elevM: THREE.MathUtils.lerp(a.elevM, b.elevM, t),
          aglM: THREE.MathUtils.lerp(a.aglM, b.aglM, t),
          cumDistM: clamped,
          x: THREE.MathUtils.lerp(a.x, b.x, t),
          z: THREE.MathUtils.lerp(a.z, b.z, t)
        };
      }
    }
    return this.samples[n - 1];
  }

  public update(
    dt: number,
    state: FlightState,
    controls: ControlInputs,
    armsInput: ArmsOutInput | undefined,
    supermanActive: boolean,
    inVr: boolean,
    groundY: number,
    sampleSurfaceAt?: (x: number, z: number) => number | null
  ): PathwayTelemetry {
    if (!this.enabled || this.samples.length < 2) {
      return {
        active: false,
        pathwayId: this.pathway.id,
        pathwayName: this.pathway.name,
        country: this.pathway.country,
        status: 'paused',
        progressPct: 0,
        flownKm: 0,
        totalKm: 0,
        crossTrackM: 0,
        targetSpeedKmh: this.targetSpeedKmh,
        targetAglM: this.targetAglM,
        nextLandmark: '',
        distToNextLandmarkM: 0,
        reversed: this.reversed,
        paused: this.paused,
        isLoop: this.isLoop,
        lapCount: this.lapCount,
        bannerText: ''
      };
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.bannerText = '';
    }

    // Update landmark visibility & smooth distance scaling
    for (const lm of this.landmarks) {
      const dist = Math.hypot(
        lm.sprite.position.x - state.position.x,
        lm.sprite.position.z - state.position.z
      );
      lm.sprite.visible = dist < 14000;
      if (lm.sprite.visible) {
        const s = THREE.MathUtils.clamp(dist / 1300, 1.0, 3.2);
        lm.sprite.scale.set(170 * s, 32 * s, 1);
      }
    }

    // Locate aircraft continuously along spline (eliminates discrete segment hops!)
    const prevS = this.curS;
    const proj = this.projectOntoSpline(state.position.x, state.position.z);
    this.curS = proj.curS;
    const crossTrackM = proj.crossTrackM;

    if (this.isLoop && prevS > this.totalLengthM * 0.75 && this.curS < this.totalLengthM * 0.25) {
      this.lapCount++;
      this.setBanner(`🔁 ${this.pathway.name} — Lap ${this.lapCount}`, 3.5);
    }

    // Find next named landmark ahead
    let nextLandmark = '';
    let distToNextLandmarkM = 0;
    for (const lm of this.landmarks) {
      if (lm.cumDistM > this.curS + 60) {
        nextLandmark = lm.name;
        distToNextLandmarkM = Math.max(0, lm.cumDistM - this.curS);
        break;
      }
    }
    if (!nextLandmark && this.landmarks.length > 0) {
      if (this.isLoop) {
        const first = this.landmarks[0];
        nextLandmark = first.name;
        distToNextLandmarkM = Math.max(0, this.totalLengthM - this.curS + first.cumDistM);
      } else {
        const last = this.landmarks[this.landmarks.length - 1];
        nextLandmark = last.name;
        distToNextLandmarkM = Math.max(0, this.totalLengthM - this.curS);
      }
    }

    // Detect active manual flight steering (mouse free-look & VR head turns NEVER disengage autopilot!)
    let userSteering = false;
    if (supermanActive && armsInput?.superman) {
      const sm = armsInput.superman;
      userSteering =
        sm.pose !== 'hover' ||
        Math.abs(sm.hoverTurnRate) > 0.08 ||
        Math.abs(sm.hoverClimbMps) > 0.4 ||
        Math.abs(sm.hoverDriftForwardMps) > 0.4 ||
        Math.abs(sm.hoverDriftRightMps) > 0.4;
    } else if (armsInput) {
      userSteering =
        Math.abs(armsInput.pitch) > 0.14 ||
        Math.abs(armsInput.roll) > 0.14 ||
        Math.abs(armsInput.yaw) > 0.18;
    } else {
      userSteering =
        Math.abs(controls.pitch) > 0.12 ||
        Math.abs(controls.roll) > 0.12 ||
        Math.abs(controls.yaw) > 0.18;
    }

    if (this.paused) {
      this.status = 'paused';
      this.apAuthority = 0;
      this.currentTurnRate = 0;
      this.apYawInit = false;
      this.turnaroundSign = 0;
    } else if (userSteering) {
      this.manualOverrideTimer = 1.6;
      this.apAuthority *= Math.exp(-dt * 7.5);
      this.currentTurnRate = 0;
      this.apYawInit = false;
      this.turnaroundSign = 0;
      this.status = 'exploring';
    } else if (this.manualOverrideTimer > 0) {
      this.manualOverrideTimer = Math.max(0, this.manualOverrideTimer - dt);
      this.apAuthority *= Math.exp(-dt * 2.5);
      this.currentTurnRate = 0;
      this.apYawInit = false;
      this.turnaroundSign = 0;
      this.status = 'exploring';
    } else {
      // Gently take back control over ~3s after player lets go, smoothly returning to route!
      this.apAuthority = Math.min(1, this.apAuthority + dt * 0.34);
      const auth = smootherstep(this.apAuthority);

      if (!this.isLoop && this.curS >= this.totalLengthM - 150 && !this.completed) {
        this.completed = true;
        this.setBanner(`🏁 ${this.pathway.name} Complete! Click Reverse or pick another trail.`, 6.0);
      }

      if (this.completed) {
        this.status = 'completed';
      } else {
        this.status = crossTrackM > 140 || auth < 0.85 ? 'returning' : 'on_route';
      }

      const speedMps = this.targetSpeedKmh / 3.6;

      // 6-station forward 500 m rolling-max envelope scan (rides smoothly over canopies & rooftops!)
      this.envelopeClock += dt;
      this.terrainSampleAccum += dt;
      if (sampleSurfaceAt && this.terrainSampleAccum >= 0.20) {
        this.terrainSampleAccum = 0;
        this._fwd.set(0, 0, -1).applyQuaternion(state.quaternion);
        const hLen = Math.hypot(this._fwd.x, this._fwd.z) || 1;
        const fx = this._fwd.x / hLen;
        const fz = this._fwd.z / hLen;
        const spanScale = THREE.MathUtils.clamp(speedMps / 70, 1.0, 1.5);
        const stations = [0, 100, 200, 300, 400, 500];
        let corridorMaxY = groundY;
        const followSpline = !this.completed && crossTrackM < 320;
        for (let i = 0; i < stations.length; i++) {
          const d = stations[i] * spanScale;
          let sx: number;
          let sz: number;
          let sElevY = groundY;
          if (followSpline) {
            const sp = this.sampleAtDistance(this.curS + d);
            sx = sp.x;
            sz = sp.z;
            sElevY = sp.elevM - this.baseElevationM;
          } else {
            sx = state.position.x + fx * d;
            sz = state.position.z + fz * d;
          }
          const hitY = sampleSurfaceAt(sx, sz);
          const stationY = Math.max(hitY ?? sElevY, sElevY);
          if (stationY > corridorMaxY) corridorMaxY = stationY;
        }
        this.envelopeHoldBuffer.push({ t: this.envelopeClock, y: corridorMaxY });
        while (
          this.envelopeHoldBuffer.length > 0 &&
          this.envelopeClock - this.envelopeHoldBuffer[0].t > 2.6
        ) {
          this.envelopeHoldBuffer.shift();
        }
        let peakHold = corridorMaxY;
        for (let i = 0; i < this.envelopeHoldBuffer.length; i++) {
          if (this.envelopeHoldBuffer[i].y > peakHold) {
            peakHold = this.envelopeHoldBuffer[i].y;
          }
        }
        this.sampledAheadY = peakHold;
      } else if (!sampleSurfaceAt) {
        this.sampledAheadY = groundY;
      }

      // Aim target: pure pursuit ahead along route (or gentle scenic orbit around finish landmark!)
      let aimX: number;
      let aimZ: number;
      const aglOffsetM = this.targetAglM - this.pathway.defaultAglM;
      let aimSplineY: number;
      let rawAglHere: number;

      if (this.completed) {
        const end = this.samples[this.samples.length - 1];
        const orbitR = Math.max(260, speedMps * 3.8);
        const dx = state.position.x - end.x;
        const dz = state.position.z - end.z;
        const curAng = Math.atan2(dz, dx);
        const nextAng = curAng + 0.42;
        aimX = end.x + Math.cos(nextAng) * orbitR;
        aimZ = end.z + Math.sin(nextAng) * orbitR;
        aimSplineY = end.elevM - this.baseElevationM;
        rawAglHere = THREE.MathUtils.clamp(end.aglM + aglOffsetM, 20, 5000);
      } else {
        const lookAheadM = THREE.MathUtils.clamp(crossTrackM * 1.35 + speedMps * 3.8, 280, 2600);
        const aimSample = this.sampleAtDistance(this.curS + lookAheadM);
        const curSample = this.sampleAtDistance(this.curS);
        const aglAheadSample = this.sampleAtDistance(this.curS + Math.min(lookAheadM * 0.45, 700));
        aimX = aimSample.x;
        aimZ = aimSample.z;
        aimSplineY = aimSample.elevM - this.baseElevationM;
        rawAglHere = THREE.MathUtils.clamp(
          curSample.aglM * 0.35 + aglAheadSample.aglM * 0.65 + aglOffsetM,
          20,
          5000
        );
      }

      if (!this.aglInit) {
        this.smoothedAglM = rawAglHere;
        this.aglInit = true;
      } else {
        this.smoothedAglM = THREE.MathUtils.lerp(
          this.smoothedAglM,
          rawAglHere,
          1 - Math.exp(-dt * 1.1)
        );
      }

      const rawTargetFloor = Math.max(groundY, this.sampledAheadY, aimSplineY);
      if (!this.groundInit) {
        this.smoothedGroundY = rawTargetFloor;
        this.groundInit = true;
      } else {
        // Silky glider-smooth envelope: only accelerate upward for genuinely steep cliffs (>90m ahead)
        const riseRate = rawTargetFloor - this.smoothedGroundY > 90 ? 1.6 : 0.78;
        const rate = rawTargetFloor > this.smoothedGroundY ? riseRate : 0.26;
        this.smoothedGroundY = THREE.MathUtils.lerp(
          this.smoothedGroundY,
          rawTargetFloor,
          1 - Math.exp(-dt * rate)
        );
      }
      const desiredAltY = this.smoothedGroundY + this.smoothedAglM;

      // Smooth angular-acceleration-limited bearing steering with U-turn sign latching!
      const toAimX = aimX - state.position.x;
      const toAimZ = aimZ - state.position.z;
      const desiredYaw = Math.atan2(-toAimX, -toAimZ);

      this._euler.setFromQuaternion(state.quaternion, 'YXZ');
      if (!this.apYawInit) {
        this.apYaw = this._euler.y;
        this.apYawInit = true;
      }
      const yawErr = wrapAngleRad(desiredYaw - this.apYaw);
      if (Math.abs(yawErr) > 2.35 && this.turnaroundSign === 0) {
        this.turnaroundSign = yawErr >= 0 ? 1 : -1;
      } else if (Math.abs(yawErr) < 1.15) {
        this.turnaroundSign = 0;
      }
      const effectiveYawErr =
        this.turnaroundSign !== 0 ? this.turnaroundSign * Math.abs(yawErr) : yawErr;

      const maxTurnRate = inVr ? 0.28 : 0.38;
      const targetTurnRate = THREE.MathUtils.clamp(effectiveYawErr * 0.72, -maxTurnRate, maxTurnRate);
      const maxTurnAccel = 0.26;
      const dTurn = THREE.MathUtils.clamp(
        targetTurnRate - this.currentTurnRate,
        -maxTurnAccel * dt,
        maxTurnAccel * dt
      );
      this.currentTurnRate += dTurn;
      this.apYaw = wrapAngleRad(this.apYaw + this.currentTurnRate * dt);
      const nextYaw = this.apYaw;

      // Gentle coordinated bank angle proportional to smoothed turn rate
      const maxBank = inVr ? 0.30 : 0.42;
      const targetBank = supermanActive
        ? THREE.MathUtils.clamp(this.currentTurnRate * 0.35, -0.22, 0.22)
        : THREE.MathUtils.clamp((this.currentTurnRate * speedMps) / 9.81, -maxBank, maxBank);
      this.currentBankRad = THREE.MathUtils.lerp(
        this.currentBankRad,
        targetBank,
        1 - Math.exp(-dt * 2.6)
      );

      // Jerk- & acceleration-limited vertical velocity (sailplane / airliner feel!)
      const maxClimb = Math.max(12, speedMps * 0.22);
      const maxDescent = Math.max(9, speedMps * 0.16);
      const targetVy = THREE.MathUtils.clamp(
        (desiredAltY - state.position.y) * 0.42,
        -maxDescent,
        maxClimb
      );
      const maxVertAccel = 4.2;
      const dv = THREE.MathUtils.clamp(
        targetVy - this.currentVy,
        -maxVertAccel * dt,
        maxVertAccel * dt
      );
      this.currentVy += dv;
      const desiredVy = this.currentVy;
      const rawPitch = THREE.MathUtils.clamp(
        Math.atan2(desiredVy, Math.max(18, speedMps)),
        -0.18,
        0.22
      );
      this.smoothedPitchRad = THREE.MathUtils.lerp(
        this.smoothedPitchRad,
        rawPitch,
        1 - Math.exp(-dt * 2.4)
      );
      const desiredPitch = this.smoothedPitchRad;

      this._targetEuler.set(desiredPitch, nextYaw, this.currentBankRad, 'YXZ');
      this._targetQuat.setFromEuler(this._targetEuler);

      const hSpeed = Math.sqrt(Math.max(1, speedMps * speedMps - desiredVy * desiredVy * 0.35));
      this._targetVel.set(-Math.sin(nextYaw) * hSpeed, desiredVy, -Math.cos(nextYaw) * hSpeed);

      // Undo Physics step position drift proportionally & apply smooth autopilot vector!
      const prevX = state.position.x - state.velocity.x * dt;
      const prevY = state.position.y - state.velocity.y * dt;
      const prevZ = state.position.z - state.velocity.z * dt;

      state.velocity.lerp(this._targetVel, auth * (1 - Math.exp(-dt * 4.5)));
      state.quaternion.slerp(this._targetQuat, auth * (1 - Math.exp(-dt * 4.5)));
      state.angularVelocity.multiplyScalar(Math.exp(-dt * 10 * auth));

      // Bleed residual cockpit stick/yoke deflection smoothly to neutral when autopilot flies
      if (auth > 0.15) {
        const bleed = Math.exp(-dt * 6);
        controls.roll *= bleed;
        controls.pitch *= bleed;
        controls.yaw *= bleed;
      }

      const blendedX = prevX + state.velocity.x * dt;
      const blendedY = prevY + state.velocity.y * dt;
      const blendedZ = prevZ + state.velocity.z * dt;
      state.position.set(
        THREE.MathUtils.lerp(state.position.x, blendedX, auth),
        THREE.MathUtils.lerp(state.position.y, blendedY, auth),
        THREE.MathUtils.lerp(state.position.z, blendedZ, auth)
      );

      // Emergency hard ground-clearance reflex so sudden cliffs never clip (allows low 20-45m skims!)
      const floorY = groundY + Math.max(18, Math.min(this.smoothedAglM * 0.55, 45));
      if (state.position.y < floorY) {
        state.position.y = THREE.MathUtils.lerp(state.position.y, floorY, auth);
        if (state.velocity.y < 0) state.velocity.y = 0;
        this.currentVy = Math.max(this.currentVy, 2);
      }

      // Sync derived HUD metrics cleanly
      const spd = state.velocity.length();
      state.airspeedMps = spd;
      state.airspeedKts = spd * 1.943844;
      state.mach = spd / 340.3;
      state.altitudeM = state.position.y;
      state.altitudeFt = state.position.y * 3.28084;
      state.aglM = Math.max(0, state.position.y - groundY);
      state.verticalSpeedFpm = state.velocity.y * 196.8504;
      this._euler.setFromQuaternion(state.quaternion, 'YXZ');
      state.headingDeg = (THREE.MathUtils.radToDeg(-this._euler.y) + 360) % 360;
      state.pitchDeg = THREE.MathUtils.radToDeg(this._euler.x);
      state.rollDeg = THREE.MathUtils.radToDeg(-this._euler.z);
      state.onGround = false;
      state.stalled = false;
      state.overspeed = false;
      state.crashed = false;
      state.warnings.length = 0;
      state.cautions.length = 0;
      if (!supermanActive) {
        state.engineRunning = true;
        state.engineRpmNorm = THREE.MathUtils.clamp(0.45 + spd / 160, 0.45, 1.05);
      }
    }

    return {
      active: true,
      pathwayId: this.pathway.id,
      pathwayName: this.pathway.name,
      country: this.pathway.country,
      status: this.status,
      progressPct: Math.round(THREE.MathUtils.clamp((this.curS / this.totalLengthM) * 100, 0, 100)),
      flownKm: Math.round((this.curS / 1000) * 10) / 10,
      totalKm: Math.round((this.totalLengthM / 1000) * 10) / 10,
      crossTrackM: Math.round(crossTrackM),
      targetSpeedKmh: this.targetSpeedKmh,
      targetAglM: Math.round(this.aglInit ? this.smoothedAglM : this.targetAglM),
      nextLandmark,
      distToNextLandmarkM: Math.round(distToNextLandmarkM),
      reversed: this.reversed,
      paused: this.paused,
      isLoop: this.isLoop,
      lapCount: this.lapCount,
      bannerText: this.bannerText
    };
  }
}
