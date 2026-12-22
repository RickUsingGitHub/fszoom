import * as THREE from 'three';

let cachedPanelGrain: THREE.CanvasTexture | null = null;
let cachedGripTex: THREE.CanvasTexture | null = null;
let cachedRunwayTex: THREE.CanvasTexture | null = null;
let cachedCloudPuffTex: THREE.CanvasTexture | null = null;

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
