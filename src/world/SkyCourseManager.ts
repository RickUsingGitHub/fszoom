import * as THREE from 'three';

export interface GateSpec {
  pos: THREE.Vector3;
  yawRad: number;
  label?: string;
}

export interface LandmarkPinSpec {
  pos: THREE.Vector3;
  title: string;
  subtitle: string;
}

export interface CourseTelemetry {
  active: boolean;
  courseName: string;
  currentGate: number;
  totalGates: number;
  elapsedSec: number;
  bestSec: number | null;
  finished: boolean;
  distToNextM: number;
  bearingDeg: number;
  lastEventText: string;
}

const BEST_TIME_PREFIX = 'skyquest_best_course_';

function makeSpriteLabel(title: string, subtitle: string, accent = '#38bdf8'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(7, 17, 30, 0.84)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 112, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 48);

  ctx.fillStyle = accent;
  ctx.font = 'bold 22px monospace';
  ctx.fillText(subtitle, 256, 90);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    fog: true
  });
  return new THREE.Sprite(mat);
}

function latLonToLocal(
  lat: number,
  lon: number,
  altM: number,
  originLat: number,
  originLon: number,
  baseElevM: number
): THREE.Vector3 {
  const mPerLat = 111320;
  const mPerLon = 111320 * Math.cos(THREE.MathUtils.degToRad(originLat));
  return new THREE.Vector3(
    (lon - originLon) * mPerLon,
    altM - baseElevM,
    -(lat - originLat) * mPerLat
  );
}

export class SkyCourseManager {
  public readonly group = new THREE.Group();

  private enabled = true;
  private courseKey = 'procedural';
  private courseName = 'Coastal Bay Sky-Ring Tour';
  private gates: GateSpec[] = [];
  private gateRings: THREE.Mesh[] = [];
  private gateInners: THREE.Mesh[] = [];
  private currentGate = 0;
  private raceStarted = false;
  private finished = false;
  private elapsedSec = 0;
  private bestSec: number | null = null;
  private lastEventText = '';
  private eventBannerTimer = 0;
  private animClock = 0;

  // Reusable textures/geometries to dispose cleanly on rebuild
  private ownedObjects: THREE.Object3D[] = [];
  private onGatePassed?: (gateIdx: number, total: number, finished: boolean, elapsedSec: number) => void;

  private readonly activeMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.92
  });
  private readonly nextMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.58
  });
  private readonly doneMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.22
  });
  private readonly innerActiveMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  private readonly innerDimMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.06,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  constructor(
    scene: THREE.Scene,
    onGatePassed?: (gateIdx: number, total: number, finished: boolean, elapsedSec: number) => void
  ) {
    this.group.name = 'sky_course_manager';
    this.onGatePassed = onGatePassed;
    scene.add(this.group);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  public resetRace(): void {
    this.currentGate = 0;
    this.raceStarted = false;
    this.finished = false;
    this.elapsedSec = 0;
    this.lastEventText = '';
    this.eventBannerTimer = 0;
    this.updateGateStyles();
  }

  public buildForLocation(opts: {
    locationId: string;
    locationName?: string;
    startAltM?: number;
    isGoogleTiles: boolean;
    originLat: number;
    originLon: number;
    baseElevationM: number;
  }): void {
    this.clearMeshes();
    const { locationId, locationName, startAltM, isGoogleTiles, originLat, originLon, baseElevationM } = opts;

    this.courseKey = isGoogleTiles ? locationId : 'procedural';
    this.bestSec = this.loadBestTime(this.courseKey);

    const landmarks: LandmarkPinSpec[] = [];
    const rawGates: Array<{ pos: THREE.Vector3; label?: string }> = [];

    if (!isGoogleTiles) {
      this.courseName = 'Bay Bridge & Harbour Slalom';
      rawGates.push(
        { pos: new THREE.Vector3(-80, 230, -180), label: 'GATE 1 · HARBOUR ENTRY' },
        { pos: new THREE.Vector3(-340, 175, -720), label: 'GATE 2 · OPEN CHANNEL' },
        { pos: new THREE.Vector3(-760, 165, -1380), label: 'GATE 3 · BAY APPROACH' },
        { pos: new THREE.Vector3(-1380, 165, -2250), label: 'GATE 4 · RED BRIDGE ARCH' },
        { pos: new THREE.Vector3(-620, 230, -2550), label: 'GATE 5 · NORTH TURN' },
        { pos: new THREE.Vector3(680, 220, -1650), label: 'GATE 6 · SKYLINE RUN' },
        { pos: new THREE.Vector3(1150, 140, -450), label: 'FINISH · COASTAL POINT' }
      );
      landmarks.push(
        { pos: new THREE.Vector3(-1450, 295, -2400), title: 'BAY SUSPENSION BRIDGE', subtitle: 'THREAD THE TOWERS' },
        { pos: new THREE.Vector3(1450, 320, -1400), title: 'DOWNTOWN SKYLINE', subtitle: 'BAYSIDE DISTRICT' }
      );
    } else if (locationId === 'sydney') {
      this.courseName = 'Sydney Harbour Grand Tour';
      const ll = (lat: number, lon: number, alt: number) =>
        latLonToLocal(lat, lon, alt, originLat, originLon, baseElevationM);
      rawGates.push(
        { pos: ll(-33.8568, 151.2153, 185), label: 'GATE 1 · OPERA HOUSE' },
        { pos: ll(-33.8522, 151.2108, 175), label: 'GATE 2 · HARBOUR BRIDGE' },
        { pos: ll(-33.8485, 151.2185, 160), label: 'GATE 3 · KIRRIBILLI' },
        { pos: ll(-33.8555, 151.2265, 145), label: 'GATE 4 · FORT DENISON' },
        { pos: ll(-33.8510, 151.2360, 130), label: 'GATE 5 · MAIN HARBOUR' },
        { pos: ll(-33.8445, 151.2420, 195), label: 'GATE 6 · BRADLEYS HEAD' },
        { pos: ll(-33.8548, 151.2210, 170), label: 'FINISH · SYDNEY COVE' }
      );
      landmarks.push(
        { pos: ll(-33.8568, 151.2153, 125), title: 'SYDNEY OPERA HOUSE', subtitle: 'BENNELONG POINT' },
        { pos: ll(-33.8523, 151.2108, 200), title: 'HARBOUR BRIDGE', subtitle: 'ARCH CLEARANCE 134M' },
        { pos: ll(-33.8567, 151.2255, 100), title: 'FORT DENISON', subtitle: 'SYDNEY HARBOUR' }
      );
    } else if (locationId === 'london') {
      this.courseName = 'London Thames Grand Tour';
      const ll = (lat: number, lon: number, alt: number) =>
        latLonToLocal(lat, lon, alt, originLat, originLon, baseElevationM);
      rawGates.push(
        { pos: ll(51.5055, -0.0754, 175), label: 'GATE 1 · TOWER BRIDGE' },
        { pos: ll(51.5045, -0.0865, 295), label: 'GATE 2 · THE SHARD' },
        { pos: ll(51.5110, -0.0983, 215), label: "GATE 3 · ST PAUL'S" },
        { pos: ll(51.5033, -0.1195, 210), label: 'GATE 4 · LONDON EYE' },
        { pos: ll(51.5007, -0.1246, 195), label: 'GATE 5 · BIG BEN' },
        { pos: ll(51.5052, -0.0940, 185), label: 'GATE 6 · SOUTH BANK' },
        { pos: ll(51.5054, -0.0235, 275), label: 'FINISH · CANARY WHARF' }
      );
      landmarks.push(
        { pos: ll(51.5055, -0.0754, 130), title: 'TOWER BRIDGE', subtitle: 'RIVER THAMES' },
        { pos: ll(51.5045, -0.0865, 365), title: 'THE SHARD', subtitle: '310M SPIRE' },
        { pos: ll(51.5033, -0.1195, 195), title: 'LONDON EYE', subtitle: 'SOUTH BANK' },
        { pos: ll(51.5054, -0.0235, 320), title: 'CANARY WHARF', subtitle: 'DOCKLANDS' }
      );
    } else if (locationId === 'sfo') {
      this.courseName = 'Golden Gate & Alcatraz Run';
      const ll = (lat: number, lon: number, alt: number) =>
        latLonToLocal(lat, lon, alt, originLat, originLon, baseElevationM);
      rawGates.push(
        { pos: ll(37.8199, -122.4783, 240), label: 'GATE 1 · GOLDEN GATE' },
        { pos: ll(37.8285, -122.4780, 225), label: 'GATE 2 · MARIN TOWER' },
        { pos: ll(37.8320, -122.4540, 200), label: 'GATE 3 · SAUSALITO BAY' },
        { pos: ll(37.8270, -122.4230, 175), label: 'GATE 4 · ALCATRAZ' },
        { pos: ll(37.8170, -122.4480, 140), label: 'GATE 5 · BAY CHANNEL' },
        { pos: ll(37.8085, -122.4650, 180), label: 'GATE 6 · CRISSY FIELD' },
        { pos: ll(37.8175, -122.4775, 220), label: 'FINISH · BRIDGE SPAN' }
      );
      landmarks.push(
        { pos: ll(37.8199, -122.4783, 290), title: 'GOLDEN GATE BRIDGE', subtitle: 'TOWERS 227M' },
        { pos: ll(37.8270, -122.4230, 145), title: 'ALCATRAZ ISLAND', subtitle: 'SAN FRANCISCO BAY' }
      );
    } else if (locationId === 'nyc') {
      this.courseName = 'Liberty & Hudson Skyline Run';
      const ll = (lat: number, lon: number, alt: number) =>
        latLonToLocal(lat, lon, alt, originLat, originLon, baseElevationM);
      rawGates.push(
        { pos: ll(40.6892, -74.0445, 190), label: 'GATE 1 · STATUE OF LIBERTY' },
        { pos: ll(40.6995, -74.0390, 210), label: 'GATE 2 · ELLIS ISLAND' },
        { pos: ll(40.7127, -74.0185, 290), label: 'GATE 3 · HUDSON TOWER' },
        { pos: ll(40.7061, -74.0000, 230), label: 'GATE 4 · BROOKLYN BRIDGE' },
        { pos: ll(40.6915, -74.0170, 180), label: 'GATE 5 · GOVERNORS ISLE' },
        { pos: ll(40.6845, -74.0320, 145), label: 'GATE 6 · HARBOUR CHANNEL' },
        { pos: ll(40.6955, -74.0410, 200), label: 'FINISH · UPPER BAY' }
      );
      landmarks.push(
        { pos: ll(40.6892, -74.0445, 160), title: 'STATUE OF LIBERTY', subtitle: 'LIBERTY ISLAND' },
        { pos: ll(40.7127, -74.0134, 580), title: 'ONE WORLD TRADE', subtitle: 'LOWER MANHATTAN' },
        { pos: ll(40.7061, -73.9969, 175), title: 'BROOKLYN BRIDGE', subtitle: 'EAST RIVER' }
      );
    } else if (locationId === 'tokyo') {
      this.courseName = 'Tokyo Bay & Rainbow Run';
      const ll = (lat: number, lon: number, alt: number) =>
        latLonToLocal(lat, lon, alt, originLat, originLon, baseElevationM);
      rawGates.push(
        { pos: ll(35.6366, 139.7632, 195), label: 'GATE 1 · RAINBOW BRIDGE' },
        { pos: ll(35.6290, 139.7760, 170), label: 'GATE 2 · ODAIBA WATERFRONT' },
        { pos: ll(35.6410, 139.7820, 185), label: 'GATE 3 · TOYOSU BAY' },
        { pos: ll(35.6586, 139.7454, 345), label: 'GATE 4 · TOKYO TOWER' },
        { pos: ll(35.6480, 139.7540, 220), label: 'GATE 5 · SHIBAURA' },
        { pos: ll(35.6250, 139.7600, 145), label: 'GATE 6 · BAY CHANNEL' },
        { pos: ll(35.6350, 139.7660, 190), label: 'FINISH · TOKYO BAY' }
      );
      landmarks.push(
        { pos: ll(35.6366, 139.7632, 165), title: 'RAINBOW BRIDGE', subtitle: 'TOKYO BAY' },
        { pos: ll(35.6586, 139.7454, 390), title: 'TOKYO TOWER', subtitle: '333M SPIRE' }
      );
    } else {
      // Australian regional landmarks, Grand Canyon, Swiss Alps & custom coords: scenic circuit!
      this.courseName =
        locationId === 'grandcanyon'
          ? 'Grand Canyon Gorge Slalom'
          : locationId === 'alps'
          ? 'Matterhorn Alpine Ridge Run'
          : locationName
          ? `${locationName} Sky-Ring Tour`
          : 'Local Sky-Ring Circuit';
      const altBase = startAltM ? Math.max(190, startAltM - 20) : 260;
      const pts: Array<[number, number, number, string]> = [
        [0, altBase, -620, 'GATE 1 · ENTRY'],
        [340, altBase + 45, -1250, 'GATE 2 · RIDGE TURN'],
        [860, altBase + 20, -1720, 'GATE 3 · CANYON SWEEP'],
        [1180, altBase + 75, -1080, 'GATE 4 · HIGH CREST'],
        [920, altBase - 15, -360, 'GATE 5 · VALLEY DIVE'],
        [440, altBase + 25, 120, 'GATE 6 · FINAL BEND'],
        [0, altBase, -240, 'FINISH · HOME RING']
      ];
      pts.forEach(([x, y, z, label]) => rawGates.push({ pos: new THREE.Vector3(x, y, z), label }));
      landmarks.push({
        pos: new THREE.Vector3(340, altBase + 165, -1250),
        title: this.courseName.toUpperCase(),
        subtitle: '7-GATE SKY CIRCUIT'
      });
    }

    // Compute smooth gate orientations pointing along course tangent
    this.gates = rawGates.map((g, i) => {
      const next = rawGates[(i + 1) % rawGates.length].pos;
      const dx = next.x - g.pos.x;
      const dz = next.z - g.pos.z;
      const yawRad = Math.atan2(dx, dz);
      return { pos: g.pos, yawRad, label: g.label };
    });

    // Build sleek 3D glowing torus sky-rings (radius = 48m, super enjoyable in VR!)
    const ringGeo = new THREE.TorusGeometry(48, 2.8, 12, 36);
    const innerGeo = new THREE.RingGeometry(40, 46, 32);

    this.gates.forEach((gate, i) => {
      const holder = new THREE.Group();
      holder.position.copy(gate.pos);
      holder.rotation.y = gate.yawRad;

      const torus = new THREE.Mesh(ringGeo, this.nextMat);
      const inner = new THREE.Mesh(innerGeo, this.innerDimMat);
      holder.add(torus, inner);

      if (gate.label) {
        const badge = makeSpriteLabel(gate.label, `RING ${i + 1} / ${this.gates.length}`, '#22d3ee');
        badge.scale.set(92, 23, 1);
        badge.position.set(0, 62, 0);
        holder.add(badge);
      }

      this.group.add(holder);
      this.ownedObjects.push(holder);
      this.gateRings.push(torus);
      this.gateInners.push(inner);
    });

    // Floating 3D Landmark Callout Pins
    landmarks.forEach((lm) => {
      const pinGroup = new THREE.Group();
      pinGroup.position.copy(lm.pos);
      const spr = makeSpriteLabel(lm.title, lm.subtitle, '#facc15');
      spr.scale.set(130, 32, 1);
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 0.3, 45, 6),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.65 })
      );
      stem.position.y = -34;
      pinGroup.add(spr, stem);
      this.group.add(pinGroup);
      this.ownedObjects.push(pinGroup);
    });

    this.resetRace();
    this.group.visible = this.enabled;
  }

  private updateGateStyles(): void {
    for (let i = 0; i < this.gateRings.length; i++) {
      if (this.finished || i < this.currentGate) {
        this.gateRings[i].material = this.doneMat;
        this.gateInners[i].material = this.innerDimMat;
      } else if (i === this.currentGate) {
        this.gateRings[i].material = this.activeMat;
        this.gateInners[i].material = this.innerActiveMat;
      } else {
        this.gateRings[i].material = this.nextMat;
        this.gateInners[i].material = this.innerDimMat;
      }
    }
  }

  public update(dt: number, aircraftPos: THREE.Vector3): CourseTelemetry {
    this.animClock += dt;
    if (this.eventBannerTimer > 0) {
      this.eventBannerTimer = Math.max(0, this.eventBannerTimer - dt);
      if (this.eventBannerTimer === 0) this.lastEventText = '';
    }

    if (!this.enabled || this.gates.length === 0) {
      return {
        active: false,
        courseName: this.courseName,
        currentGate: 0,
        totalGates: this.gates.length,
        elapsedSec: 0,
        bestSec: this.bestSec,
        finished: false,
        distToNextM: 0,
        bearingDeg: 0,
        lastEventText: ''
      };
    }

    if (this.raceStarted && !this.finished) {
      this.elapsedSec += dt;
    }

    // Pulse active ring scale slightly so it's immediately eye-catching from kilometers away!
    if (!this.finished && this.currentGate < this.gateRings.length) {
      const pulse = 1.0 + Math.sin(this.animClock * 4.2) * 0.045;
      this.gateRings[this.currentGate].scale.setScalar(pulse);
      this.gateInners[this.currentGate].scale.setScalar(pulse);

      const target = this.gates[this.currentGate].pos;
      const dist = aircraftPos.distanceTo(target);
      if (dist < 56) {
        if (!this.raceStarted) {
          this.raceStarted = true;
          this.elapsedSec = 0;
        }
        const passedIdx = this.currentGate;
        this.currentGate++;
        if (this.currentGate >= this.gates.length) {
          this.finished = true;
          const isNewBest = this.bestSec === null || this.elapsedSec < this.bestSec;
          if (isNewBest) {
            this.bestSec = this.elapsedSec;
            this.saveBestTime(this.courseKey, this.elapsedSec);
          }
          this.lastEventText = `COURSE COMPLETE · ${this.formatTime(this.elapsedSec)}${isNewBest ? ' ★ NEW BEST!' : ''}`;
          this.eventBannerTimer = 6.5;
          this.onGatePassed?.(passedIdx, this.gates.length, true, this.elapsedSec);
        } else {
          this.lastEventText = `GATE ${passedIdx + 1}/${this.gates.length} CLEARED · ${this.formatTime(this.elapsedSec)}`;
          this.eventBannerTimer = 3.2;
          this.onGatePassed?.(passedIdx, this.gates.length, false, this.elapsedSec);
        }
        this.updateGateStyles();
      }
    }

    const nextIdx = Math.min(this.currentGate, this.gates.length - 1);
    const nextPos = this.gates[nextIdx].pos;
    const dx = nextPos.x - aircraftPos.x;
    const dz = nextPos.z - aircraftPos.z;
    let bearingDeg = THREE.MathUtils.radToDeg(Math.atan2(dx, -dz));
    if (bearingDeg < 0) bearingDeg += 360;

    return {
      active: true,
      courseName: this.courseName,
      currentGate: this.currentGate,
      totalGates: this.gates.length,
      elapsedSec: this.elapsedSec,
      bestSec: this.bestSec,
      finished: this.finished,
      distToNextM: aircraftPos.distanceTo(nextPos),
      bearingDeg,
      lastEventText: this.lastEventText
    };
  }

  public formatTime(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = (sec % 60).toFixed(1).padStart(4, '0');
    return `${String(m).padStart(2, '0')}:${s}`;
  }

  private loadBestTime(key: string): number | null {
    try {
      const v = localStorage.getItem(BEST_TIME_PREFIX + key);
      if (!v) return null;
      const n = parseFloat(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  }

  private saveBestTime(key: string, sec: number): void {
    try {
      localStorage.setItem(BEST_TIME_PREFIX + key, sec.toFixed(2));
    } catch {
      // ignore
    }
  }

  private clearMeshes(): void {
    for (const obj of this.ownedObjects) {
      this.group.remove(obj);
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          if (m.material !== this.activeMat && m.material !== this.nextMat && m.material !== this.doneMat && m.material !== this.innerActiveMat && m.material !== this.innerDimMat) {
            (m.material as THREE.Material).dispose();
          }
          m.geometry.dispose();
        } else if ((child as THREE.Sprite).isSprite) {
          const sp = child as THREE.Sprite;
          sp.material.map?.dispose();
          sp.material.dispose();
        }
      });
    }
    this.ownedObjects = [];
    this.gateRings = [];
    this.gateInners = [];
    this.gates = [];
  }
}
