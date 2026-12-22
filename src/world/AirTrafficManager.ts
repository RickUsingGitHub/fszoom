import * as THREE from 'three';

interface TrafficPlane {
  id: string;
  callsign: string;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  headingRad: number;
  altitudeFt: number;
  speedKts: number;
  isLive: boolean;
  mesh: THREE.Group;
  strobe: THREE.Mesh;
  label: THREE.Sprite;
}

export interface TrafficSummary {
  enabled: boolean;
  count: number;
  isLiveAdsB: boolean;
  label: string;
  callsigns: string[];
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
    Math.max(120, altM - baseElevM),
    -(lat - originLat) * mPerLat
  );
}

function makeCallsignSprite(callsign: string, altFt: number, kts: number, isLive: boolean): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 72;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(7, 17, 30, 0.80)';
  ctx.strokeStyle = isLive ? '#34d399' : '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(4, 4, 312, 64, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isLive ? '#6ee7b7' : '#bae6fd';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${callsign} · ${isLive ? 'LIVE' : 'AI'}`, 160, 28);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`${Math.round(altFt / 100) * 100}FT · ${Math.round(kts)}KT`, 160, 54);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true })
  );
}

/**
 * Live Real-World Air Traffic (OpenSky Network ADS-B) with automatic regional AI flight fallback.
 * Renders up to 14 sleek 3D airliners with contrails, nav/strobe lights & floating callsign tags!
 */
export class AirTrafficManager {
  public readonly group = new THREE.Group();

  private enabled = true;
  private planes: TrafficPlane[] = [];
  private isLiveAdsB = false;
  private statusLabel = 'AIR TRAFFIC';
  private originLat = 37.8199;
  private originLon = -122.4783;
  private baseElevM = 0;
  private locationId = 'sfo';
  private pollTimer = 0;
  private strobeClock = 0;
  private fetchSeq = 0;

  // Shared geometries & materials across all AI/ADS-B airliners (super light on Quest 2 GPU!)
  private readonly bodyGeo = new THREE.CylinderGeometry(2.1, 2.0, 28, 8);
  private readonly wingGeo = new THREE.BoxGeometry(32, 0.7, 5.5);
  private readonly tailGeo = new THREE.BoxGeometry(0.8, 7.5, 5.0);
  private readonly contrailGeo = new THREE.ConeGeometry(1.8, 95, 6, 1, true);
  private readonly bodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
  private readonly wingMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5 });
  private readonly tailMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.45 });
  private readonly contrailMat = new THREE.MeshBasicMaterial({
    color: 0xe2f1ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  private readonly strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  constructor(scene: THREE.Scene) {
    this.group.name = 'air_traffic_manager';
    this.bodyGeo.rotateX(Math.PI / 2);
    this.contrailGeo.rotateX(Math.PI / 2);
    scene.add(this.group);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  public configureForLocation(opts: {
    locationId: string;
    isAustralia?: boolean;
    isUk?: boolean;
    isGoogleTiles: boolean;
    originLat: number;
    originLon: number;
    baseElevationM: number;
  }): void {
    this.locationId = opts.locationId;
    this.originLat = opts.originLat;
    this.originLon = opts.originLon;
    this.baseElevM = opts.baseElevationM;
    this.pollTimer = 35;

    // Seed scenic local airliners immediately so the sky feels alive on frame 1,
    // then upgrade to live OpenSky Network ADS-B aircraft if available!
    const poolKey = opts.isAustralia ? 'sydney' : opts.isUk ? 'uk' : opts.locationId;
    this.spawnRegionalAiTraffic(poolKey);
    if (this.enabled && opts.isGoogleTiles) {
      this.fetchLiveOpenSky();
    }
  }

  private createPlaneVisual(callsign: string, altFt: number, kts: number, isLive: boolean): {
    mesh: THREE.Group;
    strobe: THREE.Mesh;
    label: THREE.Sprite;
  } {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
    const wing = new THREE.Mesh(this.wingGeo, this.wingMat);
    wing.position.set(0, -0.3, 1.5);
    const tail = new THREE.Mesh(this.tailGeo, this.tailMat);
    tail.position.set(0, 4.2, 12.2);

    const contrail = new THREE.Mesh(this.contrailGeo, this.contrailMat);
    contrail.position.set(0, -0.2, 62);

    const strobe = new THREE.Mesh(new THREE.SphereGeometry(1.1, 6, 6), this.strobeMat);
    strobe.position.set(0, 8.0, 12.2);

    const label = makeCallsignSprite(callsign, altFt, kts, isLive);
    label.scale.set(110, 25, 1);
    label.position.set(0, 26, 0);

    mesh.add(body, wing, tail, contrail, strobe, label);
    this.group.add(mesh);
    return { mesh, strobe, label };
  }

  private spawnRegionalAiTraffic(locationId: string): void {
    this.clearPlanes();
    this.isLiveAdsB = false;

    const pools: Record<string, string[]> = {
      sydney: ['QFA421', 'VOZ812', 'JST504', 'ANZ108', 'REX215', 'QFA007', 'SIA231', 'UAE414'],
      uk: ['BAW117', 'EZY402', 'VIR025', 'EXS814', 'RYR612', 'LOG318', 'KLM921', 'BAW472'],
      sfo: ['UAL863', 'SWA419', 'ASA112', 'DAL904', 'AAL205', 'JBU615', 'BAW285', 'ANA008'],
      nyc: ['JBU114', 'DAL402', 'UAL191', 'AAL002', 'BAW177', 'AFR023', 'SWA708', 'N172NY'],
      tokyo: ['ANA241', 'JAL518', 'SKY702', 'ADO014', 'UAL039', 'SIA634', 'KAL706', 'CPA543'],
      alps: ['SWR142', 'EZY841', 'DLH408', 'HB-CUB', 'AFR612', 'AUA562', 'BAW714', 'KLM195'],
      grandcanyon: ['GCN101', 'VGT442', 'SWA882', 'AAL619', 'N340AZ', 'UAL721', 'DAL318', 'SKW490']
    };
    const callsigns = pools[locationId] || pools.sfo;

    let seed = 5150;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < callsigns.length; i++) {
      const angle = (i / callsigns.length) * Math.PI * 2 + rand() * 0.4;
      const radius = 1400 + rand() * 4800;
      const altM = 340 + rand() * 880;
      const pos = new THREE.Vector3(Math.cos(angle) * radius, altM, Math.sin(angle) * radius);
      const headingRad = angle + Math.PI / 2 + (rand() - 0.5) * 0.5;
      const speedMps = 72 + rand() * 58; // 140–250 kt approach/departure speeds
      const vel = new THREE.Vector3(Math.sin(headingRad) * speedMps, 0, -Math.cos(headingRad) * speedMps);
      const altFt = altM * 3.28084;
      const speedKts = speedMps * 1.94384;

      const vis = this.createPlaneVisual(callsigns[i], altFt, speedKts, false);
      vis.mesh.position.copy(pos);
      vis.mesh.rotation.y = -headingRad;

      this.planes.push({
        id: `ai_${i}`,
        callsign: callsigns[i],
        pos,
        vel,
        headingRad,
        altitudeFt: altFt,
        speedKts,
        isLive: false,
        ...vis
      });
    }
    this.statusLabel = `AI TRAFFIC (${this.planes.length})`;
  }

  private async fetchLiveOpenSky(): Promise<void> {
    const seq = ++this.fetchSeq;
    const pad = 0.28; // ~30km bounding box around the city
    const lamin = (this.originLat - pad).toFixed(4);
    const lamax = (this.originLat + pad).toFixed(4);
    const lomin = (this.originLon - pad).toFixed(4);
    const lomax = (this.originLon + pad).toFixed(4);

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(
        `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`,
        { signal: ctrl.signal }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { states?: Array<Array<unknown>> | null };
      if (seq !== this.fetchSeq) return;
      const states = json.states;
      if (!Array.isArray(states) || states.length === 0) return;

      // Pick up to 14 airborne aircraft nearest to our origin
      const parsed: Array<{
        icao: string;
        callsign: string;
        pos: THREE.Vector3;
        headingRad: number;
        speedMps: number;
        vRate: number;
        distSq: number;
      }> = [];

      for (const row of states) {
        const lon = row[5] as number | null;
        const lat = row[6] as number | null;
        const baroAlt = (row[7] as number | null) ?? (row[13] as number | null);
        const onGround = Boolean(row[8]);
        const speedMps = (row[9] as number | null) ?? 85;
        const trackDeg = (row[10] as number | null) ?? 0;
        const vRate = (row[11] as number | null) ?? 0;
        if (onGround || lon === null || lat === null || baroAlt === null || baroAlt < 60) continue;

        const callsign = String(row[1] || row[0] || 'LIVE').trim() || 'LIVE';
        // Clamp super-high cruise airliners slightly into visual range (< 4500m) so you can spot them!
        const visualAltM = Math.min(baroAlt, this.baseElevM + 3800);
        const pos = latLonToLocal(lat, lon, visualAltM, this.originLat, this.originLon, this.baseElevM);
        parsed.push({
          icao: String(row[0] || callsign),
          callsign,
          pos,
          headingRad: THREE.MathUtils.degToRad(trackDeg),
          speedMps: THREE.MathUtils.clamp(speedMps, 45, 240),
          vRate,
          distSq: pos.x * pos.x + pos.z * pos.z
        });
      }

      if (parsed.length === 0) return;
      parsed.sort((a, b) => a.distSq - b.distSq);
      const top = parsed.slice(0, 14);

      this.clearPlanes();
      this.isLiveAdsB = true;
      for (const p of top) {
        const vel = new THREE.Vector3(
          Math.sin(p.headingRad) * p.speedMps,
          p.vRate,
          -Math.cos(p.headingRad) * p.speedMps
        );
        const altFt = (p.pos.y + this.baseElevM) * 3.28084;
        const speedKts = p.speedMps * 1.94384;
        const vis = this.createPlaneVisual(p.callsign, altFt, speedKts, true);
        vis.mesh.position.copy(p.pos);
        vis.mesh.rotation.y = -p.headingRad;
        this.planes.push({
          id: p.icao,
          callsign: p.callsign,
          pos: p.pos,
          vel,
          headingRad: p.headingRad,
          altitudeFt: altFt,
          speedKts,
          isLive: true,
          ...vis
        });
      }
      this.statusLabel = `LIVE ADS-B (${this.planes.length})`;
    } catch {
      // Keep seamless AI regional traffic active without console noise
    } finally {
      window.clearTimeout(timer);
    }
  }

  public update(dt: number, aircraftPos: THREE.Vector3, isGoogleTiles: boolean): TrafficSummary {
    if (!this.enabled) {
      return { enabled: false, count: 0, isLiveAdsB: false, label: 'TRAFFIC OFF', callsigns: [] };
    }

    this.strobeClock = (this.strobeClock + dt) % 1.25;
    const flash = this.strobeClock < 0.08 || (this.strobeClock > 0.18 && this.strobeClock < 0.25);

    if (isGoogleTiles) {
      this.pollTimer -= dt;
      if (this.pollTimer <= 0) {
        this.pollTimer = 45;
        this.fetchLiveOpenSky();
      }
    }

    for (let i = 0; i < this.planes.length; i++) {
      const p = this.planes[i];
      p.pos.addScaledVector(p.vel, dt);

      // Gentle scenic orbit for AI traffic so they stay around the city/bay
      if (!p.isLive) {
        const horizDist = Math.hypot(p.pos.x, p.pos.z);
        if (horizDist > 7500) {
          const toCenter = Math.atan2(-p.pos.x, p.pos.z);
          p.headingRad = toCenter + 0.35;
          const spd = p.vel.length();
          p.vel.set(Math.sin(p.headingRad) * spd, 0, -Math.cos(p.headingRad) * spd);
        } else {
          p.headingRad += dt * 0.014;
          const spd = p.vel.length();
          p.vel.set(Math.sin(p.headingRad) * spd, 0, -Math.cos(p.headingRad) * spd);
        }
      }

      p.mesh.position.copy(p.pos);
      p.mesh.rotation.y = -p.headingRad;
      p.strobe.visible = flash;

      // Show callsign tag cleanly within 9km, scaled subtly with distance for VR readability
      const d = p.pos.distanceTo(aircraftPos);
      p.label.visible = d < 9000;
      if (p.label.visible) {
        const sc = THREE.MathUtils.clamp(d * 0.042, 42, 220);
        p.label.scale.set(sc, sc * 0.23, 1);
      }
    }

    return {
      enabled: true,
      count: this.planes.length,
      isLiveAdsB: this.isLiveAdsB,
      label: this.statusLabel,
      callsigns: this.planes.map((p) => p.callsign)
    };
  }

  private clearPlanes(): void {
    for (const p of this.planes) {
      this.group.remove(p.mesh);
      p.label.material.map?.dispose();
      p.label.material.dispose();
    }
    this.planes = [];
  }
}
