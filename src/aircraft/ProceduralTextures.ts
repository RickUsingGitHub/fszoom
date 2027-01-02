import * as THREE from 'three';
import { AircraftId } from '../types';

let cachedPanelGrain: THREE.CanvasTexture | null = null;
let cachedGripTex: THREE.CanvasTexture | null = null;
let cachedRunwayTex: THREE.CanvasTexture | null = null;
let cachedCloudPuffTex: THREE.CanvasTexture | null = null;
let cachedLeatherTex: THREE.CanvasTexture | null = null;
let cachedCarbonWeave: { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null = null;
let cachedPropBlurTex: THREE.CanvasTexture | null = null;
const cachedLiveryMap = new Map<
  AircraftId,
  { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; roughness: THREE.CanvasTexture }
>();

/**
 * Brushed dark anodized aluminum / cockpit micro-grain bump & color texture (cached once).
 */
export function getPanelGrainTexture(): THREE.CanvasTexture {
  if (cachedPanelGrain) return cachedPanelGrain;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  // Fine brushed horizontal grain + subtle anodized speckle
  let s = 9187;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let y = 0; y < 256; y++) {
    const v = Math.floor(116 + rnd() * 24);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(rnd() * 256);
    const y = Math.floor(rnd() * 256);
    const v = rnd() > 0.5 ? 160 : 95;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  cachedPanelGrain = tex;
  return tex;
}

/**
 * Knurled rubber grip bump texture for flight sticks, yokes, and throttles.
 */
export function getGripTexture(): THREE.CanvasTexture {
  if (cachedGripTex) return cachedGripTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#505050';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = 2;
  for (let i = -128; i < 256; i += 12) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 128, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  cachedGripTex = tex;
  return tex;
}

/**
 * Detailed paved airport runway texture with threshold piano keys, "36"/"18" numbers,
 * touchdown zone blocks, centerline stripes, and subtle tire rubber skid marks.
 */
export function getRunwayTexture(): THREE.CanvasTexture {
  if (cachedRunwayTex) return cachedRunwayTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 2048;
  const ctx = c.getContext('2d')!;

  // Base weathered asphalt
  ctx.fillStyle = '#252b34';
  ctx.fillRect(0, 0, 512, 2048);

  // Subtle asphalt aggregate grain
  let s = 31337;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 6000; i++) {
    const x = rnd() * 512;
    const y = rnd() * 2048;
    const v = Math.floor(30 + rnd() * 26);
    ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    ctx.fillRect(x, y, 2, 4);
  }

  // Rubber tire touchdown marks near both thresholds
  for (const ty of [340, 1700]) {
    const grad = ctx.createRadialGradient(256, ty, 12, 256, ty, 160);
    grad.addColorStop(0, 'rgba(10,12,16,0.58)');
    grad.addColorStop(1, 'rgba(10,12,16,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(96, ty - 180, 320, 360);
  }

  ctx.fillStyle = '#f1f5f9';
  // Edge lines
  ctx.fillRect(16, 10, 10, 2028);
  ctx.fillRect(486, 10, 10, 2028);

  // Threshold piano keys (both ends)
  for (const endY of [28, 1940]) {
    for (let k = 0; k < 8; k++) {
      const kx = 48 + k * 54;
      if (k === 3 || k === 4) continue;
      ctx.fillRect(kx, endY, 26, 80);
    }
  }

  // Runway numbers "36" (south threshold) & "18" (north threshold)
  ctx.font = 'bold 96px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('36', 256, 1845);

  ctx.save();
  ctx.translate(256, 203);
  ctx.rotate(Math.PI);
  ctx.fillText('18', 0, 0);
  ctx.restore();

  // Aiming point blocks (1000ft markers)
  for (const ay of [350, 1620]) {
    ctx.fillRect(120, ay, 56, 84);
    ctx.fillRect(336, ay, 56, 84);
  }

  // Dashed centerline
  for (let y = 300; y <= 1720; y += 92) {
    ctx.fillRect(249, y, 14, 48);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedRunwayTex = tex;
  return tex;
}

/**
 * High-detail procedural billowing FBM cumulus puff texture for volumetric-style VR clouds.
 * R/G = internal puff top-left normal shading, B = optical core thickness, A = soft organic FBM wisps.
 */
export function getCloudPuffTexture(): THREE.CanvasTexture {
  if (cachedCloudPuffTex) return cachedCloudPuffTex;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Deterministic 2D value noise for organic billowing lobes (zero hard edges!)
  const hash = (ix: number, iy: number): number => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const smoothNoise = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c1 = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c1 - a) * uy + (a - b - c1 + d) * ux * uy;
  };
  const fbm = (x: number, y: number): number => {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < 4; o++) {
      val += smoothNoise(x * freq, y * freq) * amp;
      freq *= 2.05;
      amp *= 0.5;
    }
    return val;
  };

  // Multi-lobe cauliflower cumulus silhouette (6 overlapping puffs baked cleanly into one crisp sprite)
  const lobes: Array<[number, number, number]> = [
    [0.0, 0.02, 0.58],
    [-0.26, -0.06, 0.44],
    [0.27, -0.04, 0.45],
    [-0.14, 0.20, 0.40],
    [0.16, 0.19, 0.39],
    [0.0, -0.18, 0.44]
  ];

  for (let py = 0; py < size; py++) {
    const ny = (py / (size - 1)) * 2 - 1; // -1 top .. +1 bottom (canvas y down -> invert for cloud top)
    const cy = -ny; // +1 top .. -1 bottom
    for (let px = 0; px < size; px++) {
      const cx = (px / (size - 1)) * 2 - 1;

      let lobeField = 0;
      for (let l = 0; l < lobes.length; l++) {
        const dx = (cx - lobes[l][0]) / lobes[l][2];
        const dy = (cy - lobes[l][1]) / lobes[l][2];
        const d2 = dx * dx + dy * dy;
        const contrib = Math.max(0, 1 - d2);
        lobeField = Math.max(lobeField, contrib * contrib);
      }

      // Soft circular perimeter cutoff so texture borders are strictly 0 alpha
      const edgeDist = Math.sqrt(cx * cx + cy * cy);
      const borderFade = Math.max(0, Math.min(1, (0.98 - edgeDist) / 0.28));

      const n = fbm((cx + 2.3) * 3.2, (cy + 1.7) * 3.2);
      const fine = fbm((cx + 6.1) * 7.5, (cy + 4.4) * 7.5);

      const density = (lobeField * 0.85 + n * 0.42 + fine * 0.16 - 0.34) * borderFade;
      const alpha = Math.max(0, Math.min(1, density * 2.15));

      // Encode subtle billowing volume lighting in R (top illumination), G (detail relief), B (core thickness)
      const topShade = Math.max(0, Math.min(1, 0.5 + cy * 0.42 + (n - 0.5) * 0.38));
      const detail = Math.max(0, Math.min(1, 0.45 + fine * 0.55));
      const thickness = Math.max(0, Math.min(1, lobeField * 0.85 + n * 0.25));

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(topShade * 255);
      data[idx + 1] = Math.round(detail * 255);
      data[idx + 2] = Math.round(thickness * 255);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  cachedCloudPuffTex = tex;
  return tex;
}

/**
 * Fine pebbled anti-glare cockpit leather texture for glareshields, bolsters & headrests.
 */
export function getLeatherStitchTexture(): THREE.CanvasTexture {
  if (cachedLeatherTex) return cachedLeatherTex;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);

  let s = 4471;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 1.2 + rnd() * 2.4;
    const v = Math.floor(82 + rnd() * 92);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle perimeter stitch line
  ctx.strokeStyle = 'rgba(220,220,220,0.45)';
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  cachedLeatherTex = tex;
  return tex;
}

/**
 * Diagonal 2x2 twill carbon-fiber weave (color + bump) for Carbon Cub cowling & F/A-18 accents.
 */
export function getCarbonWeaveTexture(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  if (cachedCarbonWeave) return cachedCarbonWeave;
  const size = 128;
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  cMap.width = cBump.width = size;
  cMap.height = cBump.height = size;
  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const ix = Math.floor(x / cell);
      const iy = Math.floor(y / cell);
      const over = ((ix + iy) & 3) < 2;
      const gM = ctxM.createLinearGradient(x, y, x + (over ? cell : 0), y + (over ? 0 : cell));
      if (over) {
        gM.addColorStop(0, '#141820');
        gM.addColorStop(0.5, '#313946');
        gM.addColorStop(1, '#141820');
      } else {
        gM.addColorStop(0, '#0f1218');
        gM.addColorStop(0.5, '#252c36');
        gM.addColorStop(1, '#0f1218');
      }
      ctxM.fillStyle = gM;
      ctxM.fillRect(x, y, cell, cell);

      ctxB.fillStyle = over ? '#cfcfcf' : '#585858';
      ctxB.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      ctxB.fillStyle = '#303030';
      ctxB.fillRect(x, y, cell, 1);
      ctxB.fillRect(x, y, 1, cell);
    }
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 6);
  const bump = new THREE.CanvasTexture(cBump);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(6, 6);
  cachedCarbonWeave = { map, bump };
  return cachedCarbonWeave;
}

/**
 * Radial motion-blurred propeller disc with dual blade sweep & bright safety tip rings.
 */
export function getPropBlurTexture(): THREE.CanvasTexture {
  if (cachedPropBlurTex) return cachedPropBlurTex;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Subtle concentric motion-blur ring
  const rad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 124);
  rad.addColorStop(0, 'rgba(30,36,44,0.0)');
  rad.addColorStop(0.18, 'rgba(35,42,52,0.22)');
  rad.addColorStop(0.75, 'rgba(40,48,60,0.18)');
  rad.addColorStop(0.88, 'rgba(250,204,21,0.34)');
  rad.addColorStop(0.95, 'rgba(241,245,249,0.28)');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(cx, cy, 124, 0, Math.PI * 2);
  ctx.fill();

  // Dual swept dark blade streaks
  for (const ang of [0, Math.PI]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    for (let k = -5; k <= 5; k++) {
      ctx.save();
      ctx.rotate(k * 0.085);
      const alpha = 0.22 * (1 - Math.abs(k) / 6.2);
      ctx.fillStyle = `rgba(18, 22, 30, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(14, -6);
      ctx.quadraticCurveTo(64, -14, 118, -7);
      ctx.lineTo(118, 7);
      ctx.quadraticCurveTo(64, 14, 14, 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(250, 204, 21, ${(alpha * 1.15).toFixed(3)})`;
      ctx.fillRect(108, -7, 10, 14);
      ctx.restore();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedPropBlurTex = tex;
  return tex;
}

/**
 * Photorealistic PBR aircraft skin textures (albedo + riveted panel bump + roughness).
 */
export function getAircraftLiveryTextures(id: AircraftId): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const existing = cachedLiveryMap.get(id);
  if (existing) return existing;

  const size = 512;
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cMap.width = cBump.width = cRough.width = size;
  cMap.height = cBump.height = cRough.height = size;
  const m = cMap.getContext('2d')!;
  const b = cBump.getContext('2d')!;
  const r = cRough.getContext('2d')!;

  let s =
    id === 'cessna172'
      ? 17201
      : id === 'fighter'
      ? 18002
      : id === 'spitfire'
      ? 19430
      : id === 'heart_of_gold'
      ? 42424
      : 31003;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  if (id === 'cessna172') {
    m.fillStyle = '#f2f5f9';
    m.fillRect(0, 0, size, size);
    r.fillStyle = '#4c4c4c'; // glossy clearcoat paint
    r.fillRect(0, 0, size, size);
    b.fillStyle = '#888888';
    b.fillRect(0, 0, size, size);

    // Classic Skyhawk navy & sky-cyan sweeping livery stripes
    m.fillStyle = '#0c4a6e';
    m.fillRect(0, 290, size, 44);
    m.fillStyle = '#0ea5e9';
    m.fillRect(0, 342, size, 18);
    m.fillStyle = '#bae6fd';
    m.fillRect(0, 278, size, 7);

    // Subtle registration stencil
    m.save();
    m.fillStyle = '#0f172a';
    m.font = 'bold 28px "Segoe UI", sans-serif';
    m.fillText('VH-ZOM', 34, 258);
    m.restore();
  } else if (id === 'fighter') {
    // Authentic two-tone low-vis tactical grey FS 36320 / 36375
    m.fillStyle = '#7b8794';
    m.fillRect(0, 0, size, size);
    m.fillStyle = '#626f7d';
    m.fillRect(0, 0, size, 236);
    r.fillStyle = '#8a8a8a'; // tactical satin-matte finish
    r.fillRect(0, 0, size, size);
    b.fillStyle = '#848484';
    b.fillRect(0, 0, size, size);

    // Subtle metallic weathering streaks
    for (let i = 0; i < 420; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const len = 14 + rnd() * 56;
      const dark = rnd() > 0.4;
      m.fillStyle = dark ? 'rgba(30,38,48,0.09)' : 'rgba(210,220,230,0.06)';
      m.fillRect(x, y, 2 + rnd() * 4, len);
      r.fillStyle = dark ? 'rgba(180,180,180,0.12)' : 'rgba(90,90,90,0.08)';
      r.fillRect(x, y, 3, len);
    }

    // Danger/rescue markings
    m.fillStyle = '#f59e0b';
    m.fillRect(28, 392, 42, 8);
    m.fillStyle = '#1e293b';
    m.font = 'bold 16px monospace';
    m.fillText('RESCUE', 24, 420);
    m.fillStyle = 'rgba(30,41,59,0.75)';
    m.font = 'bold 26px monospace';
    m.fillText('1804', 380, 180);
  } else if (id === 'bushplane') {
    // High-vis Carbon Cub saffron-yellow with black lightning stripe & subtle fabric ribs
    m.fillStyle = '#f6c318';
    m.fillRect(0, 0, size, size);
    r.fillStyle = '#5e5e5e';
    r.fillRect(0, 0, size, size);
    b.fillStyle = '#828282';
    b.fillRect(0, 0, size, size);

    // Fabric rib-stitching horizontal relief
    for (let y = 16; y < size; y += 32) {
      b.fillStyle = '#9e9e9e';
      b.fillRect(0, y, size, 4);
      m.fillStyle = 'rgba(255,255,255,0.07)';
      m.fillRect(0, y, size, 2);
      m.fillStyle = 'rgba(120,78,0,0.08)';
      m.fillRect(0, y + 4, size, 3);
    }

    // Classic bold Cub lightning bolt stripe
    m.fillStyle = '#111827';
    m.beginPath();
    m.moveTo(0, 260);
    m.lineTo(size, 224);
    m.lineTo(size, 262);
    m.lineTo(0, 304);
    m.closePath();
    m.fill();

    m.fillStyle = '#111827';
    m.font = 'bold 28px "Segoe UI", sans-serif';
    m.fillText('VH-CUB', 32, 344);
  } else if (id === 'spitfire') {
    // Classic RAF WWII Ocean Grey + Dark Green camouflage with Sky fuselage band, yellow leading edge & roundel!
    m.fillStyle = '#5c6a73'; // Ocean Grey base
    m.fillRect(0, 0, size, size);
    r.fillStyle = '#7c7c7c'; // satin doped-metal warbird finish
    r.fillRect(0, 0, size, size);
    b.fillStyle = '#848484';
    b.fillRect(0, 0, size, size);

    // Organic Dark Green camouflage disruptive blotches
    m.fillStyle = '#2f452d';
    const blobs: Array<[number, number, number, number, number]> = [
      [110, 120, 145, 78, -0.2],
      [340, 150, 160, 86, 0.25],
      [40, 310, 120, 74, 0.15],
      [255, 365, 175, 82, -0.18],
      [470, 330, 115, 70, 0.3],
      [190, 230, 95, 58, 0.4]
    ];
    for (const [cx, cy, rx, ry, rot] of blobs) {
      m.save();
      m.translate(cx, cy);
      m.rotate(rot);
      m.beginPath();
      m.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      m.fill();
      m.restore();
    }

    // Subtle pale RAF "Sky" Type S tail identification band
    m.fillStyle = '#b9cbb6';
    m.fillRect(424, 0, 34, size);

    // Classic yellow wing leading-edge accent strip
    m.fillStyle = '#facc15';
    m.fillRect(0, 488, size, 24);

    // Subtle RAF roundel (red / white / blue) & fin flash hint
    const rCx = 148;
    const rCy = 290;
    m.fillStyle = '#1e3a8a';
    m.beginPath(); m.arc(rCx, rCy, 42, 0, Math.PI * 2); m.fill();
    m.fillStyle = '#f8fafc';
    m.beginPath(); m.arc(rCx, rCy, 28, 0, Math.PI * 2); m.fill();
    m.fillStyle = '#b91c1c';
    m.beginPath(); m.arc(rCx, rCy, 14, 0, Math.PI * 2); m.fill();

    // RAF squadron code MH434
    m.fillStyle = '#e2e8f0';
    m.font = 'bold 24px monospace';
    m.fillText('MH434', 240, 300);

    // Subtle Merlin exhaust soot streaks
    for (let i = 0; i < 160; i++) {
      const x = rnd() * 240;
      const y = 170 + rnd() * 90;
      m.fillStyle = 'rgba(20, 18, 16, 0.08)';
      m.fillRect(x, y, 8 + rnd() * 26, 2 + rnd() * 3);
    }
  } else if (id === 'heart_of_gold') {
    // Sleek pearlescent ceramic-white starship hull with golden Improbability stripes & quantum circuits
    m.fillStyle = '#f8fafc';
    m.fillRect(0, 0, size, size);
    r.fillStyle = '#242424';
    r.fillRect(0, 0, size, size);
    b.fillStyle = '#808080';
    b.fillRect(0, 0, size, size);

    // Golden-champagne racing stripes
    m.fillStyle = '#facc15';
    m.fillRect(0, 272, size, 26);
    m.fillStyle = '#d97706';
    m.fillRect(0, 302, size, 12);
    m.fillStyle = '#fef08a';
    m.fillRect(0, 260, size, 6);

    // Subtle quantum cyan circuit trace lines
    m.strokeStyle = 'rgba(56, 189, 248, 0.36)';
    m.lineWidth = 2;
    for (let y = 70; y <= 450; y += 95) {
      m.beginPath();
      m.moveTo(0, y);
      m.lineTo(140, y);
      m.lineTo(168, y + 18);
      m.lineTo(360, y + 18);
      m.lineTo(384, y);
      m.lineTo(size, y);
      m.stroke();
      m.fillStyle = 'rgba(56, 189, 248, 0.52)';
      m.fillRect(164, y + 14, 8, 8);
      m.fillRect(356, y + 14, 8, 8);
    }

    m.fillStyle = '#92400e';
    m.font = 'bold 20px "Segoe UI", sans-serif';
    m.fillText('HEART OF GOLD · ZZ9 PLURAL Z ALPHA', 26, 244);
  }

  // Riveted aluminum panel seams & fastener rows across aircraft (minimal sleek seams for Heart of Gold)
  const grid = id === 'fighter' ? 64 : id === 'heart_of_gold' ? 256 : 128;
  b.strokeStyle = id === 'heart_of_gold' ? '#6c6c6c' : '#383838';
  b.lineWidth = id === 'fighter' ? 2.2 : id === 'heart_of_gold' ? 1.0 : 1.6;
  r.strokeStyle = id === 'heart_of_gold' ? '#404040' : '#b4b4b4';
  r.lineWidth = id === 'heart_of_gold' ? 1.2 : 2;
  m.strokeStyle = id === 'fighter' ? 'rgba(20,26,34,0.38)' : id === 'heart_of_gold' ? 'rgba(148,163,184,0.16)' : 'rgba(30,41,59,0.14)';
  m.lineWidth = id === 'heart_of_gold' ? 1.0 : 1.4;

  for (let p = 0; p <= size; p += grid) {
    m.beginPath(); m.moveTo(p, 0); m.lineTo(p, size); m.stroke();
    m.beginPath(); m.moveTo(0, p); m.lineTo(size, p); m.stroke();
    b.beginPath(); b.moveTo(p, 0); b.lineTo(p, size); b.stroke();
    b.beginPath(); b.moveTo(0, p); b.lineTo(size, p); b.stroke();
    r.beginPath(); r.moveTo(p, 0); r.lineTo(p, size); r.stroke();
    r.beginPath(); r.moveTo(0, p); r.lineTo(size, p); r.stroke();

    // Rivet dot lines along seams
    if (id !== 'bushplane' && id !== 'heart_of_gold') {
      for (let q = 8; q < size; q += 16) {
        b.fillStyle = '#b8b8b8';
        b.fillRect(p + 3, q, 2, 2);
        b.fillRect(q, p + 3, 2, 2);
        m.fillStyle = id === 'fighter' ? 'rgba(15,23,42,0.28)' : 'rgba(30,41,59,0.12)';
        m.fillRect(p + 3, q, 1.5, 1.5);
        m.fillRect(q, p + 3, 1.5, 1.5);
      }
    }
  }

  // Small inspection hatches
  for (let h = 0; h < 4; h++) {
    const hx = 40 + h * 116;
    const hy = h % 2 === 0 ? 90 : 410;
    b.strokeStyle = '#303030';
    b.strokeRect(hx, hy, 28, 22);
    m.strokeStyle = id === 'fighter' ? 'rgba(15,23,42,0.45)' : 'rgba(30,41,59,0.22)';
    m.strokeRect(hx, hy, 28, 22);
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(cBump);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;

  const pack = { map, bump, roughness };
  cachedLiveryMap.set(id, pack);
  return pack;
}
