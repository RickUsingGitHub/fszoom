import * as THREE from 'three';

const STREAK_COUNT = 22;
const Z_FAR = -18;
const Z_NEAR = 2;

export class SpeedLinesEffect {
  public readonly root: THREE.LineSegments;

  private readonly positions: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.LineBasicMaterial;
  private readonly radii: Float32Array;
  private readonly angles: Float32Array;
  private readonly zCoords: Float32Array;
  private readonly colorCyan = new THREE.Color(0xe0f2fe);
  private readonly colorBoost = new THREE.Color(0xfef08a);

  constructor() {
    this.positions = new Float32Array(STREAK_COUNT * 2 * 3);
    this.radii = new Float32Array(STREAK_COUNT);
    this.angles = new Float32Array(STREAK_COUNT);
    this.zCoords = new Float32Array(STREAK_COUNT);

    for (let i = 0; i < STREAK_COUNT; i++) {
      this.angles[i] = (i / STREAK_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.18;
      this.radii[i] = 1.95 + Math.random() * 1.85;
      this.zCoords[i] = Z_FAR + Math.random() * (Z_NEAR - Z_FAR);
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    this.material = new THREE.LineBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    this.root = new THREE.LineSegments(this.geometry, this.material);
    this.root.frustumCulled = false;
    this.root.visible = false;
    this.root.renderOrder = 10;
  }

  public update(dt: number, speedMps: number, active: boolean, boostNorm: number): void {
    const kmh = speedMps * 3.6;
    if (!active || speedMps < 50) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    const norm = THREE.MathUtils.clamp((kmh - 180) / (2000 - 180), 0, 1);
    const streakLen = THREE.MathUtils.lerp(0.9, 3.8, norm);
    const targetOpacity =
      kmh < 500
        ? THREE.MathUtils.lerp(0.0, 0.08, THREE.MathUtils.clamp((kmh - 180) / 320, 0, 1))
        : kmh < 1000
        ? THREE.MathUtils.lerp(0.08, 0.16, THREE.MathUtils.clamp((kmh - 500) / 500, 0, 1))
        : THREE.MathUtils.lerp(0.16, 0.30, THREE.MathUtils.clamp((kmh - 1000) / 1000, 0, 1));
    this.material.opacity = targetOpacity;
    this.material.color.lerpColors(this.colorCyan, this.colorBoost, THREE.MathUtils.clamp(boostNorm * 0.75, 0, 0.75));

    const travel = Math.min(speedMps, 420) * Math.min(dt, 0.05) * 0.28;
    const pos = this.positions;
    const range = Z_NEAR - Z_FAR;

    for (let i = 0; i < STREAK_COUNT; i++) {
      let z = this.zCoords[i] + travel;
      if (z > Z_NEAR) {
        z = Z_FAR + ((z - Z_NEAR) % range);
      }
      this.zCoords[i] = z;

      const x = Math.cos(this.angles[i]) * this.radii[i];
      const y = Math.sin(this.angles[i]) * this.radii[i];
      const idx = i * 6;
      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z - streakLen;
      pos[idx + 3] = x;
      pos[idx + 4] = y;
      pos[idx + 5] = z;
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
