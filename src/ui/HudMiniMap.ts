import { CelestialBody, UnitSystem } from '../types';
import { PathwayWaypoint } from '../world/FamousPathways';
import { getPlanetRadiusM, PLANET_CONFIGS } from '../world/PlanetaryData';

export interface HudMiniMapState {
  lat: number;
  lon: number;
  headingDeg: number;
  aglM: number;
  altM: number;
  body: CelestialBody;
  units: UnitSystem;
  pathwayWaypoints?: PathwayWaypoint[] | null;
  pathwayIsLoop?: boolean;
  pathwayId?: string | null;
}

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 16;
const EARTH_METERS_PER_PX_Z0 = 156543.03392;

function clampLat(lat: number): number {
  return Math.max(-85.0511, Math.min(85.0511, lat));
}

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function latLonToWorldPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clamped = clampLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const x = ((wrapLon(lon) + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number, radiusM: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * radiusM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function formatScaleDistance(meters: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const ft = meters * 3.28084;
    if (ft < 1500) return `${Math.round(ft / 50) * 50 || 50} ft`;
    const mi = meters / 1609.344;
    return mi >= 10 ? `${Math.round(mi)} mi` : `${mi.toFixed(1)} mi`;
  }
  if (units === 'aviation') {
    const nm = meters / 1852;
    if (nm < 0.5) return `${Math.round(meters / 50) * 50 || 50} m`;
    return nm >= 10 ? `${Math.round(nm)} NM` : `${nm.toFixed(1)} NM`;
  }
  if (meters < 1000) return `${Math.round(meters / 50) * 50 || 50} m`;
  const km = meters / 1000;
  return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}

function pickNiceStep(rawMeters: number, units: UnitSystem): { meters: number; label: string } {
  const nice = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000];
  let best = nice[0];
  for (const v of nice) {
    if (v <= rawMeters * 1.15) best = v;
  }
  if (units === 'imperial') {
    const mi = best / 1609.344;
    if (mi >= 0.9) {
      const mNice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
      let bm = mNice[0];
      const rawMi = rawMeters / 1609.344;
      for (const m of mNice) {
        if (m <= rawMi * 1.15) bm = m;
      }
      return { meters: bm * 1609.344, label: `${bm} mi` };
    }
    const ftSteps = [200, 500, 1000, 2000];
    const rawFt = rawMeters * 3.28084;
    let bf = ftSteps[0];
    for (const f of ftSteps) {
      if (f <= rawFt * 1.15) bf = f;
    }
    return { meters: bf / 3.28084, label: `${bf} ft` };
  }
  if (units === 'aviation') {
    const rawNm = rawMeters / 1852;
    if (rawNm >= 0.45) {
      const nmSteps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
      let bn = nmSteps[0];
      for (const n of nmSteps) {
        if (n <= rawNm * 1.15) bn = n;
      }
      return { meters: bn * 1852, label: `${bn} NM` };
    }
  }
  return {
    meters: best,
    label: best >= 1000 ? `${best / 1000} km` : `${best} m`
  };
}

/**
 * Compact live top-left HUD local / route mini-map.
 * - On Earth: lightweight dark-tinted OSM or Esri Satellite Web Mercator slippy tiles.
 * - On Moon / Mars / Titan / Enceladus / Europa: planet-themed radar graticule.
 * - Auto-scales smoothly from aircraft AGL height, or auto-fits the active Pathway route.
 */
export class HudMiniMap {
  private readonly titleEl: HTMLElement;
  private readonly scaleBadgeEl: HTMLElement;
  private readonly btnLayer: HTMLButtonElement;
  private readonly btnZoomOut: HTMLButtonElement;
  private readonly btnAuto: HTMLButtonElement;
  private readonly btnZoomIn: HTMLButtonElement;
  private readonly viewport: HTMLElement;
  private readonly tileLayer: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly gridGroup: SVGGElement;
  private readonly routeGlow: SVGPolylineElement;
  private readonly routeMain: SVGPolylineElement;
  private readonly wpGroup: SVGGElement;
  private readonly trailLine: SVGPolylineElement;
  private readonly acMarker: SVGPolygonElement;
  private readonly scaleBarLine: HTMLElement;
  private readonly scaleBarLabel: HTMLElement;

  private layer: 'street' | 'satellite' = 'street';
  private manualZoom: number | null = null;
  private currentZoom = 12;
  private width = 300;
  private height = 158;

  private readonly tileEls = new Map<string, HTMLImageElement>();
  private readonly trail: Array<{ lat: number; lon: number }> = [];
  private lastState: HudMiniMapState | null = null;
  private lastRenderedKey = '';
  private lastPathwayId: string | null = null;

  constructor(container: HTMLElement) {
    container.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'minimap-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'minimap-title-wrap';
    this.titleEl = document.createElement('span');
    this.titleEl.className = 'minimap-title';
    this.titleEl.textContent = '🗺️ LOCAL MAP';
    this.scaleBadgeEl = document.createElement('span');
    this.scaleBadgeEl.className = 'minimap-scale-badge';
    this.scaleBadgeEl.textContent = 'Auto';
    titleWrap.append(this.titleEl, this.scaleBadgeEl);

    const btns = document.createElement('div');
    btns.className = 'minimap-btns';

    this.btnLayer = document.createElement('button');
    this.btnLayer.type = 'button';
    this.btnLayer.className = 'minimap-btn';
    this.btnLayer.textContent = 'Sat';
    this.btnLayer.title = 'Toggle Street / Satellite map layer';

    this.btnZoomOut = document.createElement('button');
    this.btnZoomOut.type = 'button';
    this.btnZoomOut.className = 'minimap-btn';
    this.btnZoomOut.textContent = '−';
    this.btnZoomOut.title = 'Zoom out (manual)';

    this.btnAuto = document.createElement('button');
    this.btnAuto.type = 'button';
    this.btnAuto.className = 'minimap-btn active';
    this.btnAuto.textContent = 'Auto';
    this.btnAuto.title = 'Auto-scale from height or active pathway';

    this.btnZoomIn = document.createElement('button');
    this.btnZoomIn.type = 'button';
    this.btnZoomIn.className = 'minimap-btn';
    this.btnZoomIn.textContent = '+';
    this.btnZoomIn.title = 'Zoom in (manual)';

    btns.append(this.btnLayer, this.btnZoomOut, this.btnAuto, this.btnZoomIn);
    header.append(titleWrap, btns);

    this.viewport = document.createElement('div');
    this.viewport.className = 'minimap-viewport street';

    this.tileLayer = document.createElement('div');
    this.tileLayer.className = 'minimap-tiles';
    this.viewport.appendChild(this.tileLayer);

    const svgNS = 'http://www.w3.org/2000/svg';
    this.svg = document.createElementNS(svgNS, 'svg');
    this.svg.setAttribute('class', 'minimap-svg');

    this.gridGroup = document.createElementNS(svgNS, 'g');
    this.svg.appendChild(this.gridGroup);

    this.trailLine = document.createElementNS(svgNS, 'polyline');
    this.trailLine.setAttribute('fill', 'none');
    this.trailLine.setAttribute('stroke', 'rgba(125, 211, 252, 0.58)');
    this.trailLine.setAttribute('stroke-width', '1.8');
    this.trailLine.setAttribute('stroke-dasharray', '3 3');
    this.trailLine.setAttribute('stroke-linecap', 'round');
    this.trailLine.setAttribute('stroke-linejoin', 'round');
    this.svg.appendChild(this.trailLine);

    this.routeGlow = document.createElementNS(svgNS, 'polyline');
    this.routeGlow.setAttribute('fill', 'none');
    this.routeGlow.setAttribute('stroke', 'rgba(56, 189, 248, 0.36)');
    this.routeGlow.setAttribute('stroke-width', '6');
    this.routeGlow.setAttribute('stroke-linecap', 'round');
    this.routeGlow.setAttribute('stroke-linejoin', 'round');
    this.svg.appendChild(this.routeGlow);

    this.routeMain = document.createElementNS(svgNS, 'polyline');
    this.routeMain.setAttribute('fill', 'none');
    this.routeMain.setAttribute('stroke', '#38bdf8');
    this.routeMain.setAttribute('stroke-width', '2.1');
    this.routeMain.setAttribute('stroke-dasharray', '5 4');
    this.routeMain.setAttribute('stroke-linecap', 'round');
    this.routeMain.setAttribute('stroke-linejoin', 'round');
    this.svg.appendChild(this.routeMain);

    this.wpGroup = document.createElementNS(svgNS, 'g');
    this.svg.appendChild(this.wpGroup);

    this.acMarker = document.createElementNS(svgNS, 'polygon');
    this.acMarker.setAttribute('points', '0,-8 6,6 0,3 -6,6');
    this.acMarker.setAttribute('fill', '#e0f2fe');
    this.acMarker.setAttribute('stroke', '#0284c7');
    this.acMarker.setAttribute('stroke-width', '1.4');
    this.svg.appendChild(this.acMarker);

    this.viewport.appendChild(this.svg);

    const northChip = document.createElement('div');
    northChip.className = 'minimap-north';
    northChip.textContent = 'N';
    this.viewport.appendChild(northChip);

    const scaleWrap = document.createElement('div');
    scaleWrap.className = 'minimap-scalebar';
    this.scaleBarLine = document.createElement('div');
    this.scaleBarLine.className = 'minimap-scalebar-line';
    this.scaleBarLabel = document.createElement('span');
    this.scaleBarLabel.textContent = '1 km';
    scaleWrap.append(this.scaleBarLine, this.scaleBarLabel);
    this.viewport.appendChild(scaleWrap);

    container.append(header, this.viewport);
    this.bindEvents();
  }

  private bindEvents(): void {
    this.btnLayer.addEventListener('click', (e) => {
      e.stopPropagation();
      this.layer = this.layer === 'street' ? 'satellite' : 'street';
      this.btnLayer.textContent = this.layer === 'street' ? 'Sat' : 'Map';
      this.viewport.classList.toggle('street', this.layer === 'street');
      this.viewport.classList.toggle('satellite', this.layer === 'satellite');
      this.clearTiles();
      this.lastRenderedKey = '';
      if (this.lastState) this.render(this.lastState);
    });

    this.btnZoomIn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stepZoom(1);
    });

    this.btnZoomOut.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stepZoom(-1);
    });

    this.btnAuto.addEventListener('click', (e) => {
      e.stopPropagation();
      this.manualZoom = null;
      this.btnAuto.classList.add('active');
      this.lastRenderedKey = '';
      if (this.lastState) this.render(this.lastState);
    });

    this.viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.stepZoom(e.deltaY < 0 ? 1 : -1);
      },
      { passive: false }
    );
  }

  private stepZoom(delta: number): void {
    const base = this.manualZoom ?? this.currentZoom;
    this.manualZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(base + delta)));
    this.btnAuto.classList.remove('active');
    this.lastRenderedKey = '';
    if (this.lastState) this.render(this.lastState);
  }

  private clearTiles(): void {
    for (const img of this.tileEls.values()) img.remove();
    this.tileEls.clear();
  }

  public resetTrail(): void {
    this.trail.length = 0;
    this.lastRenderedKey = '';
  }

  public refreshSize(): void {
    if (!this.lastState) return;
    this.lastRenderedKey = '';
    this.render(this.lastState);
  }

  private tileUrl(z: number, x: number, y: number): string {
    if (this.layer === 'satellite') {
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    }
    return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  }

  private computeHeightZoom(aglM: number, latDeg: number, widthPx: number, radiusM: number): number {
    const scaleFactor = radiusM / 6371000;
    const desiredSpanM = Math.max(
      700 * Math.max(0.25, scaleFactor),
      Math.min(4500000, Math.pow(Math.max(30, aglM), 0.92) * 18)
    );
    const metersPerPx = desiredSpanM / Math.max(120, widthPx);
    const latCos = Math.max(0.15, Math.cos((clampLat(latDeg) * Math.PI) / 180));
    const eqMetersPerPxZ0 = EARTH_METERS_PER_PX_Z0 * scaleFactor;
    const rawZoom = Math.log2((eqMetersPerPxZ0 * latCos) / Math.max(0.05, metersPerPx));
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawZoom));
    // Hysteresis prevents tile flickering during gentle altitude oscillations
    if (Math.abs(clamped - this.currentZoom) < 0.35) {
      return this.currentZoom;
    }
    return Math.round(clamped);
  }

  private computeRouteFit(
    wps: PathwayWaypoint[],
    acLat: number,
    acLon: number,
    widthPx: number,
    heightPx: number
  ): { centerLat: number; centerLon: number; zoom: number } {
    let minLat = clampLat(acLat);
    let maxLat = minLat;
    let minLon = wrapLon(acLon);
    let maxLon = minLon;
    for (const wp of wps) {
      const la = clampLat(wp.lat);
      const lo = wrapLon(wp.lon);
      if (la < minLat) minLat = la;
      if (la > maxLat) maxLat = la;
      if (lo < minLon) minLon = lo;
      if (lo > maxLon) maxLon = lo;
    }
    const centerLat = (minLat + maxLat) * 0.5;
    const centerLon = (minLon + maxLon) * 0.5;
    const padW = Math.max(80, widthPx * 0.80);
    const padH = Math.max(60, heightPx * 0.78);

    let bestZoom = MIN_ZOOM;
    for (let z = MAX_ZOOM - 1; z >= MIN_ZOOM; z--) {
      const p1 = latLonToWorldPx(minLat, minLon, z);
      const p2 = latLonToWorldPx(maxLat, maxLon, z);
      if (Math.abs(p2.x - p1.x) <= padW && Math.abs(p2.y - p1.y) <= padH) {
        bestZoom = z;
        break;
      }
    }
    return { centerLat, centerLon, zoom: bestZoom };
  }

  public update(state: HudMiniMapState): void {
    this.lastState = state;
    const radiusM = getPlanetRadiusM(state.body);

    // Clear trail cleanly if switching pathway
    if (state.pathwayId !== this.lastPathwayId) {
      this.lastPathwayId = state.pathwayId ?? null;
      this.trail.length = 0;
    }

    // Record breadcrumb trail regardless of drawer visibility (~80m spacing, capped at 60)
    const lastPt = this.trail[this.trail.length - 1];
    if (
      !lastPt ||
      haversineM(lastPt.lat, lastPt.lon, state.lat, state.lon, radiusM) >= Math.max(60, state.aglM * 0.25)
    ) {
      this.trail.push({ lat: state.lat, lon: state.lon });
      if (this.trail.length > 60) this.trail.shift();
    }

    // Skip DOM/tile work completely while top-left drawer is collapsed
    const rect = this.viewport.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    this.width = Math.round(rect.width);
    this.height = Math.round(rect.height);

    const key = `${state.body}|${this.layer}|${this.manualZoom ?? 'a'}|${state.lat.toFixed(4)}|${state.lon.toFixed(4)}|${Math.round(state.headingDeg)}|${Math.round(state.aglM / 25)}|${state.pathwayId ?? ''}|${this.width}x${this.height}`;
    if (key === this.lastRenderedKey) return;
    this.lastRenderedKey = key;

    this.render(state);
  }

  private render(state: HudMiniMapState): void {
    const rect = this.viewport.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    this.width = Math.round(rect.width);
    this.height = Math.round(rect.height);

    const isEarth = state.body === 'earth';
    const radiusM = getPlanetRadiusM(state.body);
    const hasRoute = Boolean(state.pathwayWaypoints && state.pathwayWaypoints.length >= 2);
    const autoRouteFit = hasRoute && this.manualZoom === null;

    this.btnLayer.classList.toggle('hidden', !isEarth);
    this.viewport.classList.toggle('planetary', !isEarth);
    if (!isEarth) this.clearTiles();

    let centerLat = state.lat;
    let centerLon = state.lon;
    let z = this.currentZoom;

    if (this.manualZoom !== null) {
      z = this.manualZoom;
    } else if (autoRouteFit && state.pathwayWaypoints) {
      const fit = this.computeRouteFit(state.pathwayWaypoints, state.lat, state.lon, this.width, this.height);
      centerLat = fit.centerLat;
      centerLon = fit.centerLon;
      z = fit.zoom;
    } else {
      z = this.computeHeightZoom(state.aglM, state.lat, this.width, radiusM);
    }
    this.currentZoom = z;

    // Header title & live scale chip
    if (isEarth) {
      this.titleEl.textContent = hasRoute ? '🗺️ ROUTE MAP' : '🗺️ LOCAL MAP';
    } else {
      const pc = PLANET_CONFIGS[state.body];
      this.titleEl.textContent = `${pc?.emoji ?? '🪐'} ${(pc?.label ?? state.body).toUpperCase()}`;
    }

    const eqMetersPerPx =
      (EARTH_METERS_PER_PX_Z0 * (radiusM / 6371000) * Math.max(0.15, Math.cos((clampLat(centerLat) * Math.PI) / 180))) /
      Math.pow(2, z);
    const spanM = eqMetersPerPx * this.width;
    const modePrefix = this.manualZoom !== null ? 'Manual' : autoRouteFit ? 'Route' : 'Auto';
    this.scaleBadgeEl.textContent = `${modePrefix} · ${formatScaleDistance(spanM, state.units)}`;

    // Dynamic scale bar (target ~54 px wide)
    const barNice = pickNiceStep(eqMetersPerPx * 54, state.units);
    const barPx = Math.max(22, Math.min(82, Math.round(barNice.meters / Math.max(0.05, eqMetersPerPx))));
    this.scaleBarLine.style.width = `${barPx}px`;
    this.scaleBarLabel.textContent = barNice.label;

    const w = this.width;
    const h = this.height;
    const cw = latLonToWorldPx(centerLat, centerLon, z);
    const scaleW = TILE_SIZE * Math.pow(2, z);

    // Slippy tiles (Earth only)
    if (isEarth) {
      const nTiles = Math.pow(2, z);
      const minTileX = Math.floor((cw.x - w * 0.5) / TILE_SIZE);
      const maxTileX = Math.floor((cw.x + w * 0.5) / TILE_SIZE);
      const minTileY = Math.max(0, Math.floor((cw.y - h * 0.5) / TILE_SIZE));
      const maxTileY = Math.min(nTiles - 1, Math.floor((cw.y + h * 0.5) / TILE_SIZE));

      const keepKeys = new Set<string>();
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        for (let tx = minTileX; tx <= maxTileX; tx++) {
          const wrappedX = ((tx % nTiles) + nTiles) % nTiles;
          const tkey = `${this.layer}_${z}_${tx}_${ty}`;
          keepKeys.add(tkey);

          let img = this.tileEls.get(tkey);
          if (!img) {
            img = document.createElement('img');
            img.className = 'minimap-tile';
            img.draggable = false;
            img.alt = '';
            img.decoding = 'async';
            img.crossOrigin = 'anonymous';
            img.src = this.tileUrl(z, wrappedX, ty);
            this.tileLayer.appendChild(img);
            this.tileEls.set(tkey, img);
          }
          const left = Math.round(tx * TILE_SIZE - (cw.x - w * 0.5));
          const top = Math.round(ty * TILE_SIZE - (cw.y - h * 0.5));
          img.style.transform = `translate3d(${left}px, ${top}px, 0)`;
        }
      }
      for (const [tkey, img] of this.tileEls.entries()) {
        if (!keepKeys.has(tkey)) {
          img.remove();
          this.tileEls.delete(tkey);
        }
      }
    }

    // SVG overlays
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const project = (lat: number, lon: number): [number, number] => {
      const pw = latLonToWorldPx(lat, lon, z);
      let dx = pw.x - cw.x;
      if (dx > scaleW * 0.5) dx -= scaleW;
      if (dx < -scaleW * 0.5) dx += scaleW;
      return [w * 0.5 + dx, h * 0.5 + (pw.y - cw.y)];
    };

    // Planetary radar graticule & range rings
    while (this.gridGroup.firstChild) this.gridGroup.removeChild(this.gridGroup.firstChild);
    if (!isEarth) {
      const svgNS = 'http://www.w3.org/2000/svg';
      const accent =
        state.body === 'mars'
          ? 'rgba(251, 146, 60, 0.28)'
          : state.body === 'titan'
          ? 'rgba(250, 204, 21, 0.26)'
          : 'rgba(125, 211, 252, 0.26)';
      const [ax, ay] = project(state.lat, state.lon);
      for (const r of [28, 56, 86]) {
        const ring = document.createElementNS(svgNS, 'circle');
        ring.setAttribute('cx', ax.toFixed(1));
        ring.setAttribute('cy', ay.toFixed(1));
        ring.setAttribute('r', String(r));
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', accent);
        ring.setAttribute('stroke-width', '1');
        ring.setAttribute('stroke-dasharray', '3 3');
        this.gridGroup.appendChild(ring);
      }
      for (const frac of [0.25, 0.5, 0.75]) {
        const vl = document.createElementNS(svgNS, 'line');
        vl.setAttribute('x1', (w * frac).toFixed(1));
        vl.setAttribute('y1', '0');
        vl.setAttribute('x2', (w * frac).toFixed(1));
        vl.setAttribute('y2', String(h));
        vl.setAttribute('stroke', 'rgba(148, 163, 184, 0.14)');
        this.gridGroup.appendChild(vl);
        const hl = document.createElementNS(svgNS, 'line');
        hl.setAttribute('x1', '0');
        hl.setAttribute('y1', (h * frac).toFixed(1));
        hl.setAttribute('x2', String(w));
        hl.setAttribute('y2', (h * frac).toFixed(1));
        hl.setAttribute('stroke', 'rgba(148, 163, 184, 0.14)');
        this.gridGroup.appendChild(hl);
      }
    }

    // Active pathway route & waypoint dots
    while (this.wpGroup.firstChild) this.wpGroup.removeChild(this.wpGroup.firstChild);
    if (hasRoute && state.pathwayWaypoints) {
      const svgNS = 'http://www.w3.org/2000/svg';
      const wps = state.pathwayWaypoints;
      const pts: string[] = [];
      for (let i = 0; i < wps.length; i++) {
        const [sx, sy] = project(wps[i].lat, wps[i].lon);
        pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);

        if (state.pathwayIsLoop && i === wps.length - 1) continue;
        const dot = document.createElementNS(svgNS, 'circle');
        dot.setAttribute('cx', sx.toFixed(1));
        dot.setAttribute('cy', sy.toFixed(1));
        const isStart = i === 0;
        const isEnd = !state.pathwayIsLoop && i === wps.length - 1;
        dot.setAttribute('r', isStart || isEnd ? '4' : '2.4');
        dot.setAttribute('fill', isStart ? '#34d399' : isEnd ? '#fb7185' : '#bae6fd');
        dot.setAttribute('stroke', '#07111e');
        dot.setAttribute('stroke-width', '1');
        this.wpGroup.appendChild(dot);
      }
      if (state.pathwayIsLoop && pts.length >= 2) {
        pts.push(pts[0]);
      }
      const ptStr = pts.join(' ');
      this.routeGlow.setAttribute('points', ptStr);
      this.routeMain.setAttribute('points', ptStr);
    } else {
      this.routeGlow.setAttribute('points', '');
      this.routeMain.setAttribute('points', '');
    }

    // Breadcrumb trail
    if (this.trail.length >= 2) {
      const tPts = this.trail.map((p) => {
        const [tx, ty] = project(p.lat, p.lon);
        return `${tx.toFixed(1)},${ty.toFixed(1)}`;
      });
      this.trailLine.setAttribute('points', tPts.join(' '));
    } else {
      this.trailLine.setAttribute('points', '');
    }

    // Aircraft chevron marker
    const [ax, ay] = project(state.lat, state.lon);
    this.acMarker.setAttribute(
      'transform',
      `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${Math.round(state.headingDeg)})`
    );
  }
}
