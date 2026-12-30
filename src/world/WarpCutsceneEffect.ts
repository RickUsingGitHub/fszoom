import * as THREE from 'three';
import { CelestialBody } from '../types';

export interface WarpCutsceneParams {
  active: boolean;
  intensity: number;
  plaidMix: number;
  flash: number;
  fromBody: CelestialBody;
  targetBody: CelestialBody;
  improbabilityMode?: boolean;
}

const BODY_TINT_HEX: Record<CelestialBody, number> = {
  earth: 0x38bdf8,
  moon: 0xe2e8f0,
  mars: 0xf97316,
  titan: 0xf59e0b,
  enceladus: 0x7dd3fc,
  europa: 0xfde68a
};

/**
 * Stereoscopic VR & Desktop 3D Interplanetary Warp Cutscene featuring:
 *  1. Hyperspace star-streak tunnel accelerating into warp
 *  2. Spaceballs "LUDICROUS SPEED — GONE TO PLAID!" animated Scottish tartan tunnel
 *     reaching 100% opacity dead-center so Earth ↔ Moon ↔ Mars swaps with zero pop-in
 *  3. White-gold entry & exit flash bursts + floating 3D VR banner
 */
export class WarpCutsceneEffect {
  public readonly root = new THREE.Group();

  private readonly sphereGeo: THREE.SphereGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly sphereMesh: THREE.Mesh;
  private readonly bannerSprite: THREE.Sprite;
  private readonly bannerTex: THREE.CanvasTexture;
  private readonly improbBannerTex: THREE.CanvasTexture;
  private readonly bannerMat: THREE.SpriteMaterial;
  private readonly tmpTintA = new THREE.Color(0x38bdf8);
  private readonly tmpTintB = new THREE.Color(0xe2e8f0);
  private elapsed = 0;

  constructor() {
    this.root.name = 'warp_cutscene_effect';
    this.root.visible = false;
    this.root.renderOrder = 18;

    this.sphereGeo = new THREE.SphereGeometry(18, 48, 32);
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uPlaidMix: { value: 0 },
        uFlash: { value: 0 },
        uImprobability: { value: 0 },
        uTintA: { value: new THREE.Color(0x38bdf8) },
        uTintB: { value: new THREE.Color(0xe2e8f0) }
      },
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        uniform float uPlaidMix;
        uniform float uFlash;
        uniform float uImprobability;
        uniform vec3 uTintA;
        uniform vec3 uTintB;
        varying vec3 vLocalDir;

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        // Classic Spaceballs Scottish tartan plaid streaming radially down the warp tunnel
        vec3 evalTartanPlaid(float theta, float depth, float t) {
          // Wrap angle seamlessly around the circle
          float u = fract((theta + 3.14159265) / 6.2831853 * 12.0 + sin(t * 1.4) * 0.08);
          float v = fract(depth * 0.52 - t * 5.2);

          // Deep navy-black tartan base
          vec3 col = vec3(0.03, 0.05, 0.14);

          // Broad royal blue & emerald bands (woven horizontally + vertically)
          float blueU = smoothstep(0.06, 0.10, u) * (1.0 - smoothstep(0.36, 0.40, u));
          float blueV = smoothstep(0.06, 0.10, v) * (1.0 - smoothstep(0.36, 0.40, v));
          col = mix(col, vec3(0.145, 0.388, 0.922), 0.55 * max(blueU, blueV));
          col += vec3(0.06, 0.14, 0.42) * (blueU * blueV);

          float greenU = smoothstep(0.46, 0.50, u) * (1.0 - smoothstep(0.76, 0.80, u));
          float greenV = smoothstep(0.46, 0.50, v) * (1.0 - smoothstep(0.76, 0.80, v));
          col = mix(col, vec3(0.086, 0.639, 0.290), 0.52 * max(greenU, greenV));
          col += vec3(0.03, 0.26, 0.12) * (greenU * greenV);

          // Iconic bright crimson stripes
          float redU = smoothstep(0.18, 0.20, u) * (1.0 - smoothstep(0.26, 0.28, u))
                     + smoothstep(0.84, 0.86, u) * (1.0 - smoothstep(0.92, 0.94, u));
          float redV = smoothstep(0.18, 0.20, v) * (1.0 - smoothstep(0.26, 0.28, v))
                     + smoothstep(0.84, 0.86, v) * (1.0 - smoothstep(0.92, 0.94, v));
          col = mix(col, vec3(0.863, 0.149, 0.149), clamp(0.72 * (redU + redV), 0.0, 0.95));

          // Electric golden-yellow Spaceballs tartan lines
          float yelU = smoothstep(0.58, 0.60, u) * (1.0 - smoothstep(0.64, 0.66, u));
          float yelV = smoothstep(0.58, 0.60, v) * (1.0 - smoothstep(0.64, 0.66, v));
          col = mix(col, vec3(0.980, 0.800, 0.082), clamp(0.82 * (yelU + yelV), 0.0, 0.95));

          // Crisp thin white overcheck pin-stripes
          float wU = 1.0 - smoothstep(0.008, 0.022, abs(u - 0.50));
          float wV = 1.0 - smoothstep(0.008, 0.022, abs(v - 0.50));
          float wU2 = 1.0 - smoothstep(0.006, 0.018, abs(u - 0.10));
          float wV2 = 1.0 - smoothstep(0.006, 0.018, abs(v - 0.10));
          float whiteLine = clamp(max(max(wU, wV), max(wU2, wV2) * 0.75), 0.0, 1.0);
          col = mix(col, vec3(1.0, 0.98, 0.92), whiteLine * 0.88);

          // Subtle diagonal twill weave micro-texture for authentic fabric feel
          float twill = 0.92 + 0.08 * sin((u * 90.0 + v * 90.0) * 3.14159);
          return col * twill;
        }

        void main() {
          vec3 d = normalize(vLocalDir);
          // Forward along -Z so tunnel rushes straight past desktop & VR eyes
          float r = max(0.001, length(d.xy));
          float theta = atan(d.y, d.x);
          float forwardZ = abs(d.z);
          float depth = clamp(1.0 / (forwardZ + 0.14), 0.8, 7.2);

          // ---- Phase 1: Radial hyperspace star-streak ribbons ----
          float ringCount = 56.0;
          float sector = floor(((theta + 3.14159265) / 6.2831853) * ringCount);
          float sectFrac = fract(((theta + 3.14159265) / 6.2831853) * ringCount) - 0.5;
          float rnd = hash12(vec2(sector, 17.3));
          float streakSpeed = 4.6 + rnd * 5.8;
          float zStream = fract(depth * 0.34 - uTime * streakSpeed + rnd * 13.7);
          float streakLen = smoothstep(0.0, 0.12, zStream) * (1.0 - smoothstep(0.45, 0.96, zStream));
          float streakThin = exp(-sectFrac * sectFrac * 34.0);
          float streakMask = streakLen * streakThin * smoothstep(0.05, 0.35, r);

          vec3 streakCol = mix(uTintA, uTintB, fract(rnd * 3.7));
          vec3 spaceBg = mix(vec3(0.01, 0.02, 0.06), uTintA * 0.12, 0.35);
          vec3 hyperCol = spaceBg + streakCol * streakMask * 2.4;

          // Central glowing warp vanishing point
          float centerGlow = exp(-r * r * 14.0) * smoothstep(-0.2, 0.8, -d.z);
          hyperCol += mix(uTintB, vec3(1.0), 0.55) * centerGlow * 1.15;

          // ---- Phase 2: Spaceballs Tartan Plaid OR Golden-Magenta Quantum Improbability Kaleidoscope ----
          vec3 plaidCol = evalTartanPlaid(theta, depth, uTime);
          if (uImprobability > 0.01) {
            float rip1 = sin(depth * 4.5 - uTime * 7.5 + sin(theta * 5.0 + uTime * 2.2) * 1.4);
            float rip2 = cos(theta * 7.0 - uTime * 4.2 + depth * 2.2);
            float arc = smoothstep(0.25, 0.85, sin(theta * 12.0 + depth * 3.0 - uTime * 6.0));
            vec3 qBase = mix(vec3(0.08, 0.02, 0.16), vec3(0.95, 0.72, 0.10), 0.5 + 0.5 * rip1);
            vec3 qMag = mix(vec3(0.86, 0.18, 0.90), vec3(0.14, 0.85, 0.92), 0.5 + 0.5 * rip2);
            vec3 qCol = mix(qBase, qMag, 0.48 + 0.25 * sin(uTime * 3.5 + depth));
            qCol += vec3(1.0, 0.94, 0.55) * arc * 0.48;
            plaidCol = mix(plaidCol, qCol, uImprobability);
          }
          // Warm bright vortex core straight ahead + rear vortex so looking around in VR stays awesome!
          float vortex = exp(-r * r * 9.5);
          plaidCol += mix(vec3(1.0, 0.95, 0.72), vec3(1.0, 0.92, 0.48), uImprobability) * vortex * 1.35;
          // Radial speed vignette shimmer
          plaidCol *= 0.88 + 0.24 * smoothstep(0.25, 0.95, r);

          vec3 finalCol = mix(hyperCol, plaidCol, uPlaidMix);

          // Entry & exit white-gold flash burst
          finalCol += vec3(1.0, 0.97, 0.88) * uFlash * 1.25;

          // Guarantee 100% opaque coverage at peak Plaid Mode so the planet swap behind is invisible!
          float peakSolid = smoothstep(0.55, 0.92, uPlaidMix) * smoothstep(0.70, 0.95, uIntensity);
          float baseAlpha = clamp(uIntensity * (0.82 + 0.18 * smoothstep(0.0, 0.6, uPlaidMix)), 0.0, 1.0);
          float alpha = max(baseAlpha, peakSolid);

          gl_FragColor = vec4(finalCol, alpha);
        }
      `
    });

    this.sphereMesh = new THREE.Mesh(this.sphereGeo, this.mat);
    this.sphereMesh.frustumCulled = false;
    this.sphereMesh.renderOrder = 18;
    this.root.add(this.sphereMesh);

    // Floating 3D VR + Desktop comedy banner inside the plaid tunnel
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 768, 128);
      ctx.fillStyle = 'rgba(10, 12, 24, 0.84)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(14, 14, 740, 100, 26);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 42px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef08a';
      ctx.fillText('LUDICROUS SPEED · GONE TO PLAID!', 384, 66);
    }
    this.bannerTex = new THREE.CanvasTexture(c);
    this.bannerTex.colorSpace = THREE.SRGBColorSpace;

    const c2 = document.createElement('canvas');
    c2.width = 768;
    c2.height = 128;
    const ctx2 = c2.getContext('2d');
    if (ctx2) {
      ctx2.clearRect(0, 0, 768, 128);
      ctx2.fillStyle = 'rgba(18, 8, 32, 0.88)';
      ctx2.strokeStyle = '#f0abfc';
      ctx2.lineWidth = 6;
      ctx2.beginPath();
      ctx2.roundRect(14, 14, 740, 100, 26);
      ctx2.fill();
      ctx2.stroke();
      ctx2.font = 'bold 34px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx2.textAlign = 'center';
      ctx2.textBaseline = 'middle';
      ctx2.fillStyle = '#fef08a';
      ctx2.fillText('INFINITE IMPROBABILITY DRIVE · 2^276,709 : 1', 384, 66);
    }
    this.improbBannerTex = new THREE.CanvasTexture(c2);
    this.improbBannerTex.colorSpace = THREE.SRGBColorSpace;

    this.bannerMat = new THREE.SpriteMaterial({
      map: this.bannerTex,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false
    });
    this.bannerSprite = new THREE.Sprite(this.bannerMat);
    this.bannerSprite.position.set(0, 0.36, -3.2);
    this.bannerSprite.scale.set(2.35, 0.39, 1);
    this.bannerSprite.renderOrder = 22;
    this.bannerSprite.visible = false;
    this.root.add(this.bannerSprite);
  }

  public update(dt: number, cameraPos: THREE.Vector3, params: WarpCutsceneParams): void {
    if (!params.active || params.intensity <= 0.004) {
      this.hide();
      return;
    }

    this.elapsed += Math.min(Math.max(dt, 0.001), 0.1);
    this.root.visible = true;
    this.root.position.copy(cameraPos);

    this.tmpTintA.setHex(BODY_TINT_HEX[params.fromBody] ?? 0x38bdf8);
    this.tmpTintB.setHex(BODY_TINT_HEX[params.targetBody] ?? 0xe2e8f0);

    const isImp = Boolean(params.improbabilityMode);
    this.mat.uniforms.uTime.value = this.elapsed;
    this.mat.uniforms.uIntensity.value = THREE.MathUtils.clamp(params.intensity, 0, 1);
    this.mat.uniforms.uPlaidMix.value = THREE.MathUtils.clamp(params.plaidMix, 0, 1);
    this.mat.uniforms.uFlash.value = THREE.MathUtils.clamp(params.flash, 0, 1);
    this.mat.uniforms.uImprobability.value = isImp ? 1.0 : 0.0;
    this.mat.uniforms.uTintA.value.copy(this.tmpTintA);
    this.mat.uniforms.uTintB.value.copy(this.tmpTintB);

    const targetTex = isImp ? this.improbBannerTex : this.bannerTex;
    if (this.bannerMat.map !== targetTex) {
      this.bannerMat.map = targetTex;
      this.bannerMat.needsUpdate = true;
    }

    const showBanner = params.plaidMix > 0.38 && params.intensity > 0.5;
    this.bannerSprite.visible = showBanner;
    if (showBanner) {
      const bAlpha = THREE.MathUtils.smoothstep(params.plaidMix, 0.38, 0.65) * params.intensity;
      this.bannerMat.opacity = bAlpha;
      const pulse = 1.0 + Math.sin(this.elapsed * 14.0) * 0.025;
      this.bannerSprite.scale.set(2.35 * pulse, 0.39 * pulse, 1);
    }
  }

  public hide(): void {
    this.root.visible = false;
    this.bannerSprite.visible = false;
  }

  public dispose(): void {
    this.sphereGeo.dispose();
    this.mat.dispose();
    this.bannerTex.dispose();
    this.improbBannerTex.dispose();
    this.bannerMat.dispose();
  }
}
