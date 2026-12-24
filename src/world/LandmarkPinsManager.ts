import * as THREE from 'three';
import { NearbyLandmark, formatDistance } from './PlaceGuideService';

interface LandmarkPinEntry {
  landmark: NearbyLandmark;
  group: THREE.Group;
  headGroup: THREE.Group;
  beamMesh: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  pinMat: THREE.MeshStandardMaterial;
  labelSprite: THREE.Sprite;
  labelMat: THREE.SpriteMaterial;
  labelTex: THREE.CanvasTexture;
  active: boolean;
  baseY: number;
  baseYLocked: boolean;
  snapAccum: number;
  bobPhase: number;
  lastScale: number;
}

const STEM_HEIGHT = 82;
const ACTIVE_COLOR = 0xf59e0b;
const ACTIVE_EMISSIVE = 0xd97706;
const ACTIVE_BEAM_COLOR = 0xfde047;
const SECONDARY_COLOR = 0x0ea5e9;
const SECONDARY_EMISSIVE = 0x0284c7;
const SECONDARY_BEAM_COLOR = 0x38bdf8;

export class LandmarkPinsManager {
  public readonly root = new THREE.Group();

  private pins: LandmarkPinEntry[] = [];
  private clickableObjects: THREE.Object3D[] = [];
  private hoveredIndex = -1;
  private activeIndex = -1;
  private animClock = 0;

  // Shared geometries across all pins (zero per-pin geometry churn!)
  private readonly beamGeo = new THREE.CylinderGeometry(1.15, 2.6, STEM_HEIGHT, 12, 1, true);
  private readonly haloGeo = new THREE.RingGeometry(10, 16, 28);
  private readonly tipConeGeo = new THREE.ConeGeometry(10.5, 24, 18);
  private readonly headSphereGeo = new THREE.SphereGeometry(12.5, 20, 16);
  private readonly innerRingGeo = new THREE.TorusGeometry(6.8, 1.5, 10, 24);
  private readonly innerDotGeo = new THREE.SphereGeometry(5.1, 14, 12);
  private readonly innerWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  constructor() {
    this.beamGeo.translate(0, STEM_HEIGHT * 0.5, 0);
    this.haloGeo.rotateX(-Math.PI / 2);
    // Point cone tip downward
    this.tipConeGeo.rotateX(Math.PI);
    this.root.name = 'landmark-pins-root';
  }

  private drawLabelTexture(title: string, distM: number, active: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    const W = 512;
    const H = 128;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    ctx.clearRect(0, 0, W, H);

    // Truncate very long landmark titles cleanly
    const maxChars = 28;
    const cleanTitle = title.length > maxChars ? `${title.slice(0, maxChars - 1).trim()}…` : title;
    const distText = distM >= 10 ? formatDistance(distM) : 'HERE';

    // Rounded frosted pill background
    const padX = 14;
    const padY = 14;
    const rw = W - padX * 2;
    const rh = H - padY * 2;
    const r = 24;

    ctx.beginPath();
    ctx.moveTo(padX + r, padY);
    ctx.lineTo(padX + rw - r, padY);
    ctx.quadraticCurveTo(padX + rw, padY, padX + rw, padY + r);
    ctx.lineTo(padX + rw, padY + rh - r);
    ctx.quadraticCurveTo(padX + rw, padY + rh, padX + rw - r, padY + rh);
    ctx.lineTo(padX + r, padY + rh);
    ctx.quadraticCurveTo(padX, padY + rh, padX, padY + rh - r);
    ctx.lineTo(padX, padY + r);
    ctx.quadraticCurveTo(padX, padY, padX + r, padY);
    ctx.closePath();

    ctx.fillStyle = active ? 'rgba(26, 18, 4, 0.90)' : 'rgba(7, 17, 30, 0.84)';
    ctx.fill();
    ctx.lineWidth = active ? 6 : 4;
    ctx.strokeStyle = active ? '#fbbf24' : '#38bdf8';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = active ? '#fef3c7' : '#f0f9ff';
    ctx.fillText(cleanTitle, W * 0.5, H * 0.40);

    ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = active ? '#fde047' : '#7dd3fc';
    ctx.fillText(active ? `★ ACTIVE · ${distText}` : distText, W * 0.5, H * 0.72);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public setLandmarks(landmarks: NearbyLandmark[], activeIndex = 0): void {
    this.clear();
    if (!landmarks.length) return;

    this.activeIndex = THREE.MathUtils.clamp(activeIndex, 0, landmarks.length - 1);

    landmarks.forEach((lm, idx) => {
      const isActive = idx === this.activeIndex;
      const group = new THREE.Group();
      group.name = `landmark-pin-${idx}`;

      const beamMat = new THREE.MeshBasicMaterial({
        color: isActive ? ACTIVE_BEAM_COLOR : SECONDARY_BEAM_COLOR,
        transparent: true,
        opacity: isActive ? 0.46 : 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const beamMesh = new THREE.Mesh(this.beamGeo, beamMat);
      beamMesh.renderOrder = 6;
      group.add(beamMesh);

      const haloMat = new THREE.MeshBasicMaterial({
        color: isActive ? ACTIVE_BEAM_COLOR : SECONDARY_BEAM_COLOR,
        transparent: true,
        opacity: isActive ? 0.78 : 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const haloMesh = new THREE.Mesh(this.haloGeo, haloMat);
      haloMesh.position.y = 2.5;
      haloMesh.renderOrder = 6;
      group.add(haloMesh);

      // Iconic 3D teardrop map pin head positioned above the light beam
      const headGroup = new THREE.Group();
      headGroup.position.y = STEM_HEIGHT + 12;

      const pinMat = new THREE.MeshStandardMaterial({
        color: isActive ? ACTIVE_COLOR : SECONDARY_COLOR,
        emissive: isActive ? ACTIVE_EMISSIVE : SECONDARY_EMISSIVE,
        emissiveIntensity: isActive ? 0.75 : 0.45,
        roughness: 0.28,
        metalness: 0.25
      });

      const cone = new THREE.Mesh(this.tipConeGeo, pinMat);
      cone.position.y = -4;
      const sphere = new THREE.Mesh(this.headSphereGeo, pinMat);
      sphere.position.y = 11;
      const innerDot = new THREE.Mesh(this.innerDotGeo, this.innerWhiteMat);
      innerDot.position.y = 11;
      innerDot.scale.set(1, 1, 2.55);
      const innerRing = new THREE.Mesh(this.innerRingGeo, this.innerWhiteMat);
      innerRing.position.set(0, 11, 0);

      headGroup.add(cone, sphere, innerDot, innerRing);
      group.add(headGroup);

      // Always-readable floating billboard label sprite
      const labelTex = this.drawLabelTexture(lm.title, lm.distM, isActive);
      const labelMat = new THREE.SpriteMaterial({
        map: labelTex,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      const labelSprite = new THREE.Sprite(labelMat);
      labelSprite.position.set(0, STEM_HEIGHT + 52, 0);
      labelSprite.scale.set(92, 23, 1);
      labelSprite.renderOrder = 15;
      group.add(labelSprite);

      // Tag pin meshes & floating label for desktop click + VR trigger raycasting
      for (const hitObj of [beamMesh, cone, sphere, innerDot, innerRing, labelSprite]) {
        hitObj.userData.landmarkPinIndex = idx;
        this.clickableObjects.push(hitObj);
      }

      this.root.add(group);
      this.pins.push({
        landmark: lm,
        group,
        headGroup,
        beamMesh,
        beamMat,
        haloMesh,
        haloMat,
        pinMat,
        labelSprite,
        labelMat,
        labelTex,
        active: isActive,
        baseY: 20,
        baseYLocked: false,
        snapAccum: idx * 0.14,
        bobPhase: idx * 1.1,
        lastScale: 1
      });
    });
  }

  public setActiveIndex(index: number): void {
    if (!this.pins.length) return;
    const clamped = THREE.MathUtils.clamp(index, 0, this.pins.length - 1);
    this.activeIndex = clamped;

    this.pins.forEach((p, idx) => {
      const nextActive = idx === clamped;
      if (p.active === nextActive) return;
      p.active = nextActive;

      p.pinMat.color.setHex(nextActive ? ACTIVE_COLOR : SECONDARY_COLOR);
      p.pinMat.emissive.setHex(nextActive ? ACTIVE_EMISSIVE : SECONDARY_EMISSIVE);
      p.pinMat.emissiveIntensity = nextActive ? 0.75 : 0.45;

      p.beamMat.color.setHex(nextActive ? ACTIVE_BEAM_COLOR : SECONDARY_BEAM_COLOR);
      p.beamMat.opacity = nextActive ? 0.46 : 0.28;

      p.haloMat.color.setHex(nextActive ? ACTIVE_BEAM_COLOR : SECONDARY_BEAM_COLOR);
      p.haloMat.opacity = nextActive ? 0.78 : 0.48;

      // Redraw billboard texture with active gold / secondary blue styling
      p.labelTex.dispose();
      p.labelTex = this.drawLabelTexture(p.landmark.title, p.landmark.distM, nextActive);
      p.labelMat.map = p.labelTex;
      p.labelMat.needsUpdate = true;
    });
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  public hasPins(): boolean {
    return this.pins.length > 0 && this.root.visible;
  }

  public setHoveredIndex(index: number): void {
    this.hoveredIndex = index;
  }

  public raycast(raycaster: THREE.Raycaster): number {
    if (!this.hasPins() || this.clickableObjects.length === 0) return -1;
    const hits = raycaster.intersectObjects(this.clickableObjects, false);
    for (let i = 0; i < hits.length; i++) {
      const idx = hits[i].object.userData.landmarkPinIndex;
      if (typeof idx === 'number' && idx >= 0 && idx < this.pins.length) {
        return idx;
      }
    }
    return -1;
  }

  public clear(): void {
    for (const p of this.pins) {
      this.root.remove(p.group);
      p.beamMat.dispose();
      p.haloMat.dispose();
      p.pinMat.dispose();
      p.labelMat.dispose();
      p.labelTex.dispose();
    }
    this.pins.length = 0;
    this.clickableObjects.length = 0;
    this.hoveredIndex = -1;
    this.activeIndex = -1;
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    origin: { lat: number; lon: number; baseElevationM: number },
    sampleSurface: (x: number, z: number) => number | null
  ): void {
    if (!this.pins.length || !this.root.visible) return;
    this.animClock += dt;

    const cosLat = Math.max(0.1, Math.cos(THREE.MathUtils.degToRad(origin.lat)));
    const metersPerDegLon = 111320 * cosLat;

    for (let i = 0; i < this.pins.length; i++) {
      const p = this.pins[i];
      const x = (p.landmark.lon - origin.lon) * metersPerDegLon;
      const z = -(p.landmark.lat - origin.lat) * 111320;

      // Periodically snap baseY cleanly onto loaded Google 3D Tiles surface
      p.snapAccum += dt;
      if (!p.baseYLocked || p.snapAccum >= 0.9) {
        p.snapAccum = 0;
        const sampled = sampleSurface(x, z);
        if (sampled !== null && Number.isFinite(sampled)) {
          p.baseY = sampled;
          p.baseYLocked = true;
        }
      }

      p.group.position.set(x, p.baseY, z);

      // Distance-adaptive scale so pins remain bold & legible near and across the skyline
      const dist = Math.hypot(x - cameraPos.x, p.baseY + 80 - cameraPos.y, z - cameraPos.z);
      const baseScale = THREE.MathUtils.clamp(dist / 360, 0.72, 7.2);
      const hoverBoost = i === this.hoveredIndex ? 1.12 : 1.0;
      const targetScale = baseScale * (p.active ? 1.32 : 0.92) * hoverBoost;
      p.lastScale = THREE.MathUtils.lerp(p.lastScale, targetScale, 1 - Math.exp(-dt * 8));
      p.group.scale.setScalar(p.lastScale);

      if (p.active) {
        p.headGroup.position.y = STEM_HEIGHT + 14 + Math.sin(this.animClock * 2.8 + p.bobPhase) * 6.5;
        p.headGroup.rotation.y += dt * 1.1;
        const pulse = 1 + Math.sin(this.animClock * 3.6) * 0.16;
        p.haloMesh.scale.setScalar(pulse);
      } else {
        p.headGroup.position.y = STEM_HEIGHT + 12;
        p.headGroup.rotation.y += dt * 0.25;
        p.haloMesh.scale.setScalar(1);
      }
    }
  }

  public dispose(): void {
    this.clear();
    this.beamGeo.dispose();
    this.haloGeo.dispose();
    this.tipConeGeo.dispose();
    this.headSphereGeo.dispose();
    this.innerRingGeo.dispose();
    this.innerDotGeo.dispose();
    this.innerWhiteMat.dispose();
  }
}
