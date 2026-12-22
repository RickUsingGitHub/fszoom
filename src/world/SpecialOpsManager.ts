import * as THREE from 'three';

export interface CarrierSpawnInfo {
  position: THREE.Vector3;
  headingDeg: number;
  deckY: number;
}

export interface BushStripSpawnInfo {
  position: THREE.Vector3;
  headingDeg: number;
  stripY: number;
}

export interface OpsEventStatus {
  onCarrierDeck: boolean;
  onCatapult: boolean;
  catapultActive: boolean;
  catapultReadyHint: string;
  onBushStrip: boolean;
  bannerText: string;
  meatballStatus: string;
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

function makeCarrierDeckTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#2c343f';
  ctx.fillRect(0, 0, 512, 1024);

  // Subtle non-skid flight deck grain
  let s = 7741;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 4000; i++) {
    const v = Math.floor(38 + rnd() * 22);
    ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
    ctx.fillRect(rnd() * 512, rnd() * 1024, 3, 3);
  }

  // Yellow deck foul lines
  ctx.fillStyle = '#eab308';
  ctx.fillRect(26, 20, 10, 984);
  ctx.fillRect(468, 20, 10, 984);

  // Centerline dashed white + red-white landing zone markings
  ctx.fillStyle = '#f8fafc';
  for (let y = 70; y < 950; y += 54) {
    ctx.fillRect(250, y, 12, 32);
  }

  // Catapult 1 & 2 launch tracks (forward bow half)
  ctx.fillStyle = '#111827';
  ctx.fillRect(190, 48, 8, 390);
  ctx.fillRect(310, 48, 8, 390);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(184, 434, 20, 10);
  ctx.fillRect(304, 434, 20, 10);

  // Bow Hull Number "78"
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 88px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('78', 256, 130);

  // 4 Arresting Wire painted target bands (stern landing zone)
  ctx.fillStyle = '#ef4444';
  for (let w = 0; w < 4; w++) {
    ctx.fillRect(92, 680 + w * 56, 328, 7);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeGravelStripTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6f6250';
  ctx.fillRect(0, 0, 256, 1024);

  let s = 4409;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 4500; i++) {
    const v = Math.floor(85 + rnd() * 55);
    ctx.fillStyle = `rgb(${v},${Math.floor(v * 0.88)},${Math.floor(v * 0.72)})`;
    ctx.fillRect(rnd() * 256, rnd() * 1024, 3, 4);
  }
  // Subtle wheel ruts
  ctx.fillStyle = 'rgba(48, 40, 30, 0.35)';
  ctx.fillRect(88, 30, 18, 964);
  ctx.fillRect(150, 30, 18, 964);
  // White threshold bars
  ctx.fillStyle = 'rgba(241, 245, 249, 0.75)';
  ctx.fillRect(28, 36, 200, 14);
  ctx.fillRect(28, 974, 200, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Manages:
 * 1) Full-scale USS SkyQuest CVN-78 Aircraft Carrier (Catapult Launch, Fresnel Optical Landing "Meatball", 4 Arresting Wires!)
 * 2) Backcountry STOL Gravel Bush Strip (Animated Windsock, Pine Trees, Cabin, Landing Rollout Distance Scorer!)
 */
export class SpecialOpsManager {
  public readonly group = new THREE.Group();

  private carrierGroup = new THREE.Group();
  private carrierCenter = new THREE.Vector3(-560, 0, -980);
  private carrierDeckY = 18.2;
  private carrierHalfW = 36;
  private carrierHalfL = 152;
  private meatballMesh: THREE.Mesh | null = null;
  private meatballMat: THREE.MeshBasicMaterial | null = null;
  private steamPuffs: THREE.Mesh[] = [];

  private bushGroup = new THREE.Group();
  private bushCenter = new THREE.Vector3(1260, 16, -220);
  private bushStripY = 16.05;
  private bushHalfW = 18;
  private bushHalfL = 128;
  private windsockPivot: THREE.Group | null = null;

  // Active ops state
  private carrierEnabled = false;
  private bushEnabled = false;
  private catapultTimer = 0;
  private arrestedWireCooldown = 0;
  private bannerText = '';
  private bannerTimer = 0;
  private stolRolloutStartPos: THREE.Vector3 | null = null;
  private stolScored = false;
  private animClock = 0;

  private onCatapultFire?: () => void;
  private onWireArrest?: (wireNumber: number) => void;
  private onStolScore?: (rolloutFt: number) => void;

  constructor(
    scene: THREE.Scene,
    hooks?: {
      onCatapultFire?: () => void;
      onWireArrest?: (wireNumber: number) => void;
      onStolScore?: (rolloutFt: number) => void;
    }
  ) {
    this.group.name = 'special_ops_manager';
    this.onCatapultFire = hooks?.onCatapultFire;
    this.onWireArrest = hooks?.onWireArrest;
    this.onStolScore = hooks?.onStolScore;

    this.buildCarrierMesh();
    this.buildBushStripMesh();
    this.carrierGroup.visible = false;
    this.bushGroup.visible = false;

    this.group.add(this.carrierGroup, this.bushGroup);
    scene.add(this.group);
  }

  public setVisibility(showCarrier: boolean, showBushStrip: boolean): void {
    this.carrierEnabled = showCarrier;
    this.bushEnabled = showBushStrip;
    this.carrierGroup.visible = showCarrier;
    this.bushGroup.visible = showBushStrip;
    if (!showCarrier && !showBushStrip) {
      this.resetOpsState();
    }
  }

  private buildCarrierMesh(): void {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, metalness: 0.25 });
    const deckMat = new THREE.MeshStandardMaterial({
      map: makeCarrierDeckTexture(),
      roughness: 0.8,
      metalness: 0.1
    });

    // Lower Steel Hull + Bow Wedge
    const hull = new THREE.Mesh(new THREE.BoxGeometry(52, 18, 292), hullMat);
    hull.position.set(0, 8.5, 0);
    this.carrierGroup.add(hull);

    // Wide Flight Deck (72m beam x 304m length, surface strictly at y = 18.2!)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(72, 1.4, 304), deckMat);
    deck.position.set(0, 17.5, 0);
    this.carrierGroup.add(deck);

    // Starboard Control Island Superstructure + Radar Mast (positioned ahead-right of Catapult #1 so it's immediately visible in view!)
    const island = new THREE.Mesh(new THREE.BoxGeometry(11, 22, 42), hullMat);
    island.position.set(29, 29, -24);
    const bridgeWin = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 3.2, 18),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    bridgeWin.position.set(29, 34.5, -32);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 18, 8), darkMat);
    mast.position.set(29, 49, -24);
    const radarDish = new THREE.Mesh(new THREE.BoxGeometry(8, 1.8, 1.2), darkMat);
    radarDish.position.set(29, 55, -24);
    this.carrierGroup.add(island, bridgeWin, mast, radarDish);

    // Jet Blast Deflector cleanly behind Catapult #1 (at z = +34)
    const jbd = new THREE.Mesh(new THREE.BoxGeometry(14, 3.2, 0.8), darkMat);
    jbd.position.set(-7, 19.6, 34);
    jbd.rotation.x = -0.58;
    this.carrierGroup.add(jbd);

    // 4 Physical Arresting Wires across Stern Touchdown Zone (z = +55, +72, +89, +106)
    const wireMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.6 });
    for (let w = 0; w < 4; w++) {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 46, 6), wireMat);
      cable.rotation.z = Math.PI / 2;
      cable.position.set(0, 18.35, 55 + w * 17);
      this.carrierGroup.add(cable);
    }

    // Live Fresnel Lens Optical Landing System ("Meatball") on Port Deck Edge (x = -33, z = +68)
    const flolsBack = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.8, 1.2), darkMat);
    flolsBack.position.set(-33, 21.5, 68);
    this.carrierGroup.add(flolsBack);
    const datumMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    for (const sx of [-2.4, 2.4]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 0.5), datumMat);
      bar.position.set(-33 + sx, 21.5, 68.7);
      this.carrierGroup.add(bar);
    }
    this.meatballMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    this.meatballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 10), this.meatballMat);
    this.meatballMesh.position.set(-33, 21.5, 68.8);
    this.carrierGroup.add(this.meatballMesh);

    // Illuminated Deck Edge Lights (1 instanced draw call — pops at sunset & night!)
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const deckLights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 6, 6), lightMat, 36);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < 18; i++) {
      const lz = -142 + i * 16.5;
      for (const side of [-1, 1]) {
        dummy.position.set(side * 34.8, 18.5, lz);
        dummy.updateMatrix();
        deckLights.setMatrixAt(idx++, dummy.matrix);
      }
    }
    deckLights.instanceMatrix.needsUpdate = true;
    this.carrierGroup.add(deckLights);

    // Subtle deck-hugging catapult steam ribbons along the Catapult #1 track (never blocks HUD!)
    const steamMat = new THREE.MeshBasicMaterial({
      color: 0xe2f1ff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false
    });
    for (let i = 0; i < 4; i++) {
      const puff = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.1, 0.5, 12), steamMat);
      puff.position.set(-7, 18.45, -18 - i * 28);
      this.carrierGroup.add(puff);
      this.steamPuffs.push(puff);
    }
  }

  private buildBushStripMesh(): void {
    // Raised gravel bar embankment so the strip sits cleanly even on coastal terrain
    const bankMat = new THREE.MeshStandardMaterial({ color: 0x3b633c, roughness: 0.95 });
    const bank = new THREE.Mesh(new THREE.BoxGeometry(64, 24, 300), bankMat);
    bank.position.set(0, -12, 0);
    this.bushGroup.add(bank);

    const stripMat = new THREE.MeshStandardMaterial({
      map: makeGravelStripTexture(),
      roughness: 0.92,
      metalness: 0.02
    });
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(34, 256), stripMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.06, 0);
    this.bushGroup.add(strip);

    // Orange & White Bush Strip Boundary Cones (1 instanced draw call)
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const cones = new THREE.InstancedMesh(new THREE.ConeGeometry(0.7, 1.5, 6), coneMat, 22);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < 11; i++) {
      const cz = -120 + i * 24;
      for (const side of [-1, 1]) {
        dummy.position.set(side * 18.5, 0.75, cz);
        dummy.updateMatrix();
        cones.setMatrixAt(idx++, dummy.matrix);
      }
    }
    cones.instanceMatrix.needsUpdate = true;
    this.bushGroup.add(cones);

    // Iconic Backcountry Log Cabin + Pine Trees beside the strip
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(11, 5.5, 14),
      new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.9 })
    );
    cabin.position.set(27, 2.75, -18);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(10, 4.5, 4),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8 })
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.set(27, 7.6, -18);
    this.bushGroup.add(cabin, roof);

    // Instanced Pine Trees framing the strip
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x1d4d2c, roughness: 0.9 });
    const pines = new THREE.InstancedMesh(new THREE.ConeGeometry(4.2, 16, 7), pineMat, 16);
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const pz = -110 + Math.floor(i / 2) * 32 + (i % 3) * 4;
      dummy.position.set(side * (28 + (i % 3) * 4), 8, pz);
      dummy.scale.set(0.85 + (i % 3) * 0.2, 0.85 + (i % 4) * 0.22, 0.85 + (i % 3) * 0.2);
      dummy.updateMatrix();
      pines.setMatrixAt(i, dummy.matrix);
    }
    pines.instanceMatrix.needsUpdate = true;
    this.bushGroup.add(pines);

    // Animated Aviation Orange Windsock Pole (placed on right side so left HUD never covers it!)
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.24, 9, 8),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 })
    );
    pole.position.set(21, 4.5, 38);
    this.bushGroup.add(pole);

    this.windsockPivot = new THREE.Group();
    this.windsockPivot.position.set(21, 8.8, 38);
    const sock = new THREE.Mesh(
      new THREE.ConeGeometry(0.85, 4.6, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide })
    );
    sock.rotation.x = Math.PI / 2;
    sock.position.z = 2.3;
    this.windsockPivot.add(sock);
    this.bushGroup.add(this.windsockPivot);
  }

  public configureForLocation(opts: {
    locationId: string;
    isGoogleTiles: boolean;
    originLat: number;
    originLon: number;
    baseElevationM: number;
  }): void {
    const { locationId, isGoogleTiles, originLat, originLon, baseElevationM } = opts;

    if (!isGoogleTiles) {
      this.carrierCenter.set(-560, 0, -980);
      // Scenic wilderness peninsula west of the bay facing the hills & Red Bridge (zero downtown skyscrapers!)
      this.bushCenter.set(-1920, 18, -760);
    } else if (locationId === 'sydney') {
      // Open deep water in Sydney Harbour east of Opera House + scenic coastal STOL strip at Manly/North Head
      this.carrierCenter.copy(latLonToLocal(-33.8515, 151.2360, 0, originLat, originLon, baseElevationM));
      this.carrierCenter.y = Math.max(-4, -baseElevationM);
      this.bushCenter.copy(latLonToLocal(-33.8350, 151.2680, 38, originLat, originLon, baseElevationM));
    } else if (locationId === 'sfo') {
      this.carrierCenter.copy(latLonToLocal(37.8170, -122.4480, 0, originLat, originLon, baseElevationM));
      this.carrierCenter.y = Math.max(-4, -baseElevationM);
      this.bushCenter.copy(latLonToLocal(37.8050, -122.4640, 24, originLat, originLon, baseElevationM));
    } else if (locationId === 'nyc') {
      this.carrierCenter.copy(latLonToLocal(40.6845, -74.0320, 0, originLat, originLon, baseElevationM));
      this.carrierCenter.y = Math.max(-4, -baseElevationM);
      this.bushCenter.copy(latLonToLocal(40.6895, -74.0170, 20, originLat, originLon, baseElevationM));
    } else if (locationId === 'tokyo') {
      this.carrierCenter.copy(latLonToLocal(35.6250, 139.7600, 0, originLat, originLon, baseElevationM));
      this.carrierCenter.y = Math.max(-4, -baseElevationM);
      this.bushCenter.copy(latLonToLocal(35.6220, 139.7760, 18, originLat, originLon, baseElevationM));
    } else {
      // Grand Canyon / Swiss Alps / Custom: elevated carrier lake platform & alpine/mesa STOL strip!
      this.carrierCenter.set(-680, 35, -750);
      this.bushCenter.set(520, 85, -420);
    }

    this.carrierGroup.position.copy(this.carrierCenter);
    this.carrierDeckY = this.carrierCenter.y + 18.2;

    this.bushGroup.position.copy(this.bushCenter);
    this.bushStripY = this.bushCenter.y + 0.06;

    this.resetOpsState();
  }

  public resetOpsState(): void {
    this.catapultTimer = 0;
    this.arrestedWireCooldown = 0;
    this.bannerText = '';
    this.bannerTimer = 0;
    this.stolRolloutStartPos = null;
    this.stolScored = false;
  }

  public getCarrierCatapultSpawn(gearHeightM: number): CarrierSpawnInfo {
    return {
      // Positioned cleanly on Catapult #1 shuttle (z = +16) so the starboard island, radar mast & bow "78" are right in view!
      position: new THREE.Vector3(
        this.carrierCenter.x - 7,
        this.carrierDeckY + gearHeightM,
        this.carrierCenter.z + 16
      ),
      headingDeg: 0,
      deckY: this.carrierDeckY
    };
  }

  public getBushStripSpawn(gearHeightM: number): BushStripSpawnInfo {
    return {
      position: new THREE.Vector3(
        this.bushCenter.x,
        this.bushStripY + gearHeightM,
        this.bushCenter.z + 102
      ),
      headingDeg: 0,
      stripY: this.bushStripY
    };
  }

  /**
   * Returns elevated ground surface height if the aircraft is directly over the Carrier Deck or Bush Strip!
   */
  public sampleSurfaceHeight(x: number, z: number, currentAltM: number): number | null {
    // Check USS SkyQuest flight deck (only when Carrier scenario is active)
    if (
      this.carrierEnabled &&
      Math.abs(x - this.carrierCenter.x) <= this.carrierHalfW &&
      Math.abs(z - this.carrierCenter.z) <= this.carrierHalfL &&
      currentAltM >= this.carrierDeckY - 6
    ) {
      return this.carrierDeckY;
    }
    // Check STOL Bush Strip surface (only when Bush Strip scenario is active)
    if (
      this.bushEnabled &&
      Math.abs(x - this.bushCenter.x) <= this.bushHalfW + 3 &&
      Math.abs(z - this.bushCenter.z) <= this.bushHalfL + 5 &&
      currentAltM >= this.bushStripY - 6
    ) {
      return this.bushStripY;
    }
    return null;
  }

  public triggerCatapult(): void {
    if (this.catapultTimer > 0) return;
    this.catapultTimer = 2.35;
    this.bannerText = 'CATAPULT LAUNCH! FULL POWER!';
    this.bannerTimer = 3.5;
    this.onCatapultFire?.();
  }

  public update(
    dt: number,
    aircraftPos: THREE.Vector3,
    aircraftVel: THREE.Vector3,
    onGround: boolean,
    throttle: number,
    parkingBrake: boolean,
    engineRunning: boolean,
    catapultKeyPressed: boolean,
    windDirDeg: number,
    windSpeedMps: number
  ): OpsEventStatus {
    this.animClock += dt;
    if (this.arrestedWireCooldown > 0) this.arrestedWireCooldown = Math.max(0, this.arrestedWireCooldown - dt);
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.bannerText = '';
    }

    if (!this.carrierEnabled && !this.bushEnabled) {
      return {
        onCarrierDeck: false,
        onCatapult: false,
        catapultActive: false,
        catapultReadyHint: '',
        onBushStrip: false,
        bannerText: '',
        meatballStatus: ''
      };
    }

    // Animate subtle low deck-hugging steam wisps along Catapult #1 track
    if (this.carrierEnabled) {
      for (let i = 0; i < this.steamPuffs.length; i++) {
        const p = this.steamPuffs[i];
        const phase = (this.animClock * 0.65 + i * 0.25) % 1;
        p.position.y = 18.38 + phase * 1.1;
        p.scale.set(0.8 + phase * 1.1, 0.7 + phase * 0.6, 0.8 + phase * 1.1);
      }
    }

    // Animate Bush Strip windsock pointing downwind & fluttering with wind speed!
    if (this.bushEnabled && this.windsockPivot) {
      const downwindRad = THREE.MathUtils.degToRad(windDirDeg + 180);
      this.windsockPivot.rotation.y = -downwindRad + Math.sin(this.animClock * 5.2) * 0.08;
      const lift = THREE.MathUtils.clamp(windSpeedMps / 12, 0.15, 1.0);
      this.windsockPivot.rotation.x = (1 - lift) * 0.85;
    }

    const dxC = aircraftPos.x - this.carrierCenter.x;
    const dzC = aircraftPos.z - this.carrierCenter.z;
    const onCarrierDeck =
      this.carrierEnabled &&
      onGround &&
      Math.abs(dxC) <= this.carrierHalfW &&
      Math.abs(dzC) <= this.carrierHalfL;
    const onCatapult =
      onCarrierDeck && Math.abs(dxC + 7) < 12 && dzC > -45 && dzC < 34;

    // Live Fresnel Lens "Meatball" glidepath indicator when approaching carrier stern (dzC > 40)
    let meatballStatus = '';
    if (
      this.carrierEnabled &&
      this.meatballMesh &&
      this.meatballMat &&
      Math.abs(dxC) < 420 &&
      dzC > 40 &&
      dzC < 2400
    ) {
      const distToTouchdown = Math.max(40, dzC - 75);
      const glideDeg = THREE.MathUtils.radToDeg(
        Math.atan2(Math.max(0, aircraftPos.y - this.carrierDeckY), distToTouchdown)
      );
      // Ideal carrier glideslope = 3.5°
      const errDeg = THREE.MathUtils.clamp(glideDeg - 3.5, -2.5, 2.5);
      this.meatballMesh.position.y = 21.5 + (errDeg / 2.5) * 1.8;
      const isLow = errDeg < -0.9;
      this.meatballMat.color.setHex(isLow ? 0xef4444 : 0xfacc15);
      meatballStatus =
        Math.abs(errDeg) < 0.65
          ? 'BALL: ON GLIDESLOPE'
          : errDeg > 0
          ? 'BALL: HIGH'
          : 'BALL: LOW — ADD POWER';
    }

    // 1. Steam Catapult Holdback Bar & Launch Physics (auto-fires when throttle > 82% on catapult OR press 'C'!)
    let catapultReadyHint = '';
    if (onCatapult && this.catapultTimer <= 0) {
      if (engineRunning && !parkingBrake && (throttle > 0.82 || catapultKeyPressed)) {
        this.triggerCatapult();
      } else {
        // Real Navy carrier catapult holdback bar keeps aircraft rock-solid on the shuttle until launch!
        aircraftVel.set(0, 0, 0);
        catapultReadyHint = parkingBrake
          ? 'CATAPULT READY · Release Park Brake & Full Throttle (or Key C)'
          : 'CATAPULT READY · Push Full Throttle >85% (or Click Launch / Key C)!';
      }
    }

    if (this.catapultTimer > 0) {
      this.catapultTimer = Math.max(0, this.catapultTimer - dt);
      // Strong forward steam-piston boost along carrier bow (-Z) up to ~74 m/s (~144 kt)
      if (aircraftPos.z > this.carrierCenter.z - this.carrierHalfL - 12) {
        aircraftVel.z = Math.min(aircraftVel.z, -10) - 34 * dt;
        aircraftVel.x *= Math.exp(-dt * 4);
      }
      if (aircraftPos.z < this.carrierCenter.z - this.carrierHalfL + 8) {
        // Slight nose-up pitch kick clearing the bow!
        aircraftVel.y = Math.max(aircraftVel.y, 4.5);
        this.catapultTimer = 0;
      }
    }

    // 2. Carrier Tailhook Arresting Wire Catch! (Stern zone dzC between +46 and +116 while moving forward > 18 m/s)
    if (
      onCarrierDeck &&
      this.catapultTimer <= 0 &&
      this.arrestedWireCooldown <= 0 &&
      dzC >= 46 &&
      dzC <= 116 &&
      aircraftVel.z < -16
    ) {
      const wireIdx = Math.min(4, Math.max(1, Math.round((112 - dzC) / 17) + 1));
      aircraftVel.multiplyScalar(0.12);
      this.arrestedWireCooldown = 5.0;
      const grade = wireIdx === 3 ? 'OK 3-WIRE! ★' : wireIdx === 2 ? 'GOOD 2-WIRE!' : `CAUGHT #${wireIdx}-WIRE!`;
      this.bannerText = `TAILHOOK ARREST · ${grade}`;
      this.bannerTimer = 5.0;
      this.onWireArrest?.(wireIdx);
    }

    // 3. Backcountry Bush Strip STOL Landing Rollout Scorer!
    const dxB = aircraftPos.x - this.bushCenter.x;
    const dzB = aircraftPos.z - this.bushCenter.z;
    const onBushStrip =
      this.bushEnabled &&
      onGround &&
      Math.abs(dxB) <= this.bushHalfW + 3 &&
      Math.abs(dzB) <= this.bushHalfL + 5;
    const horizSpeed = Math.hypot(aircraftVel.x, aircraftVel.z);

    if (onBushStrip) {
      if (!this.stolRolloutStartPos && horizSpeed > 10 && throttle < 0.35) {
        this.stolRolloutStartPos = aircraftPos.clone();
        this.stolScored = false;
      } else if (this.stolRolloutStartPos && !this.stolScored && horizSpeed < 1.5) {
        const distFt = Math.round(aircraftPos.distanceTo(this.stolRolloutStartPos) * 3.28084);
        this.stolScored = true;
        if (distFt > 15 && distFt < 900) {
          this.bannerText = `STOL SPOT LANDING · ${distFt} FT ROLLOUT!`;
          this.bannerTimer = 5.5;
          this.onStolScore?.(distFt);
        }
      }
    } else {
      this.stolRolloutStartPos = null;
      this.stolScored = false;
    }

    return {
      onCarrierDeck,
      onCatapult,
      catapultActive: this.catapultTimer > 0,
      catapultReadyHint,
      onBushStrip,
      bannerText: this.bannerText,
      meatballStatus
    };
  }
}
