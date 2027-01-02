import { PathwayWaypoint } from '../world/FamousPathways';

export type MapLayerKind = 'street' | 'satellite';

export interface PathwayMapPickerCallbacks {
  onAddPoint: (lat: number, lon: number) => void;
  onMovePoint: (index: number, lat: number, lon: number) => void;
}

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 17;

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

function worldPxToLatLon(wx: number, wy: number, zoom: number): { lat: number; lon: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lon = wrapLon((wx / scale) * 360 - 180);
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = clampLat((180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
  return { lat, lon };
}

/**
 * Lightweight zero-dependency interactive 2D Web Mercator waypoint picker.
 * Click map to add Start/Waypoint/End, drag pins to reposition, pan/zoom, Street/Satellite toggle.
 */
export class PathwayMapPicker {
  private readonly viewport: HTMLElement;
  private readonly tileLayer: HTMLElement;
  private readonly svgLayer: SVGSVGElement;
  private readonly polylineGlow: SVGPolylineElement;
  private readonly polylineMain: SVGPolylineElement;
  private readonly pinLayer: HTMLElement;
  private readonly cb: PathwayMapPickerCallbacks;

  private layer: MapLayerKind = 'street';
  private centerLat = -33.8568;
  private centerLon = 151.2153;
  private zoom = 11;
  private waypoints: PathwayWaypoint[] = [];

  private width = 460;
  private height = 270;
  private readonly tileEls = new Map<string, HTMLImageElement>();
  private readonly pinEls: HTMLElement[] = [];

  // Pan & pin drag state
  private isPanning = false;
  private panMoved = false;
  private panStartX = 0;
  private panStartY = 0;
  private panStartWorldX = 0;
  private panStartWorldY = 0;
  private draggingPinIdx = -1;

  constructor(container: HTMLElement, callbacks: PathwayMapPickerCallbacks) {
    this.cb = callbacks;
    this.viewport = document.createElement('div');
    this.viewport.className = 'pw-map-viewport';

    this.tileLayer = document.createElement('div');
    this.tileLayer.className = 'pw-map-tiles';
    this.viewport.appendChild(this.tileLayer);

    const svgNS = 'http://www.w3.org/2000/svg';
    this.svgLayer = document.createElementNS(svgNS, 'svg');
    this.svgLayer.setAttribute('class', 'pw-map-svg');
    this.polylineGlow = document.createElementNS(svgNS, 'polyline');
    this.polylineGlow.setAttribute('fill', 'none');
    this.polylineGlow.setAttribute('stroke', 'rgba(14, 165, 233, 0.45)');
    this.polylineGlow.setAttribute('stroke-width', '7');
    this.polylineGlow.setAttribute('stroke-linecap', 'round');
    this.polylineGlow.setAttribute('stroke-linejoin', 'round');
    this.polylineMain = document.createElementNS(svgNS, 'polyline');
    this.polylineMain.setAttribute('fill', 'none');
    this.polylineMain.setAttribute('stroke', '#7dd3fc');
    this.polylineMain.setAttribute('stroke-width', '2.5');
    this.polylineMain.setAttribute('stroke-dasharray', '6 5');
    this.polylineMain.setAttribute('stroke-linecap', 'round');
    this.polylineMain.setAttribute('stroke-linejoin', 'round');
    this.svgLayer.appendChild(this.polylineGlow);
    this.svgLayer.appendChild(this.polylineMain);
    this.viewport.appendChild(this.svgLayer);

    this.pinLayer = document.createElement('div');
    this.pinLayer.className = 'pw-map-pins';
    this.viewport.appendChild(this.pinLayer);

    container.innerHTML = '';
    container.appendChild(this.viewport);

    this.bindEvents();
    this.refreshSize();
  }

  public setLayer(layer: MapLayerKind): void {
    if (this.layer === layer) return;
    this.layer = layer;
    for (const img of this.tileEls.values()) {
      img.remove();
    }
    this.tileEls.clear();
    this.render();
  }

  public getLayer(): MapLayerKind {
    return this.layer;
  }

  public zoomBy(delta: number): void {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(this.zoom + delta)));
    this.render();
  }

  public setView(lat: number, lon: number, zoom?: number): void {
    this.centerLat = clampLat(lat);
    this.centerLon = wrapLon(lon);
    if (typeof zoom === 'number') {
      this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
    }
    this.render();
  }

  public setWaypoints(waypoints: PathwayWaypoint[], autoFit = false): void {
    this.waypoints = waypoints;
    if (autoFit && waypoints.length > 0) {
      this.fitWaypoints(waypoints);
    } else {
      this.render();
    }
  }

  public fitWaypoints(waypoints: PathwayWaypoint[]): void {
    if (waypoints.length === 0) return;
    if (waypoints.length === 1) {
      this.setView(waypoints[0].lat, waypoints[0].lon, 12);
      return;
    }
    this.measure();
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const wp of waypoints) {
      minLat = Math.min(minLat, wp.lat);
      maxLat = Math.max(maxLat, wp.lat);
      minLon = Math.min(minLon, wp.lon);
      maxLon = Math.max(maxLon, wp.lon);
    }
    this.centerLat = clampLat((minLat + maxLat) * 0.5);
    this.centerLon = wrapLon((minLon + maxLon) * 0.5);

    const pad = 54;
    const availW = Math.max(80, this.width - pad * 2);
    const availH = Math.max(80, this.height - pad * 2);
    let bestZoom = MIN_ZOOM;
    for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
      const a = latLonToWorldPx(maxLat, minLon, z);
      const b = latLonToWorldPx(minLat, maxLon, z);
      if (Math.abs(b.x - a.x) <= availW && Math.abs(b.y - a.y) <= availH) {
        bestZoom = z;
        break;
      }
    }
    this.zoom = bestZoom;
    this.render();
  }

  public refreshSize(): void {
    this.measure();
    this.render();
  }

  private measure(): void {
    const rect = this.viewport.getBoundingClientRect();
    if (rect.width > 20 && rect.height > 20) {
      this.width = rect.width;
      this.height = rect.height;
    }
  }

  private tileUrl(z: number, x: number, y: number): string {
    if (this.layer === 'satellite') {
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    }
    return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  }

  private screenToLatLon(clientX: number, clientY: number): { lat: number; lon: number } {
    const rect = this.viewport.getBoundingClientRect();
    const dx = clientX - rect.left - rect.width * 0.5;
    const dy = clientY - rect.top - rect.height * 0.5;
    const centerW = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    return worldPxToLatLon(centerW.x + dx, centerW.y + dy, this.zoom);
  }

  private bindEvents(): void {
    this.viewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('.pw-map-pin')) return;
      this.isPanning = true;
      this.panMoved = false;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      const cw = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
      this.panStartWorldX = cw.x;
      this.panStartWorldY = cw.y;
      this.viewport.setPointerCapture(e.pointerId);
    });

    this.viewport.addEventListener('pointermove', (e) => {
      if (this.draggingPinIdx >= 0) {
        const ll = this.screenToLatLon(e.clientX, e.clientY);
        const wp = this.waypoints[this.draggingPinIdx];
        if (wp) {
          wp.lat = ll.lat;
          wp.lon = ll.lon;
          this.renderOverlays();
        }
        return;
      }
      if (!this.isPanning) return;
      const dx = e.clientX - this.panStartX;
      const dy = e.clientY - this.panStartY;
      if (Math.hypot(dx, dy) >= 5) {
        this.panMoved = true;
      }
      if (this.panMoved) {
        const maxY = TILE_SIZE * Math.pow(2, this.zoom);
        const nextWy = Math.max(0, Math.min(maxY, this.panStartWorldY - dy));
        const ll = worldPxToLatLon(this.panStartWorldX - dx, nextWy, this.zoom);
        this.centerLat = ll.lat;
        this.centerLon = ll.lon;
        this.render();
      }
    });

    const endInteraction = (e: PointerEvent) => {
      if (this.draggingPinIdx >= 0) {
        const idx = this.draggingPinIdx;
        this.draggingPinIdx = -1;
        this.pinEls[idx]?.classList.remove('dragging');
        const wp = this.waypoints[idx];
        if (wp) {
          this.cb.onMovePoint(idx, wp.lat, wp.lon);
        }
        return;
      }
      if (!this.isPanning) return;
      this.isPanning = false;
      if (!this.panMoved) {
        const ll = this.screenToLatLon(e.clientX, e.clientY);
        this.cb.onAddPoint(ll.lat, ll.lon);
      }
    };

    this.viewport.addEventListener('pointerup', endInteraction);
    this.viewport.addEventListener('pointercancel', endInteraction);

    this.viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.deltaY < 0 ? 1 : -1;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom + dir));
        if (nextZoom === this.zoom) return;

        // Keep cursor position pinned geographically during zoom!
        const rect = this.viewport.getBoundingClientRect();
        const offsetX = e.clientX - rect.left - rect.width * 0.5;
        const offsetY = e.clientY - rect.top - rect.height * 0.5;
        const cursorGeo = this.screenToLatLon(e.clientX, e.clientY);
        this.zoom = nextZoom;
        const cursorNewW = latLonToWorldPx(cursorGeo.lat, cursorGeo.lon, this.zoom);
        const newCenter = worldPxToLatLon(cursorNewW.x - offsetX, cursorNewW.y - offsetY, this.zoom);
        this.centerLat = newCenter.lat;
        this.centerLon = newCenter.lon;
        this.render();
      },
      { passive: false }
    );
  }

  private render(): void {
    this.measure();
    const w = this.width;
    const h = this.height;
    const z = this.zoom;
    const nTiles = Math.pow(2, z);
    const cw = latLonToWorldPx(this.centerLat, this.centerLon, z);
    const minTileX = Math.floor((cw.x - w * 0.5) / TILE_SIZE);
    const maxTileX = Math.floor((cw.x + w * 0.5) / TILE_SIZE);
    const minTileY = Math.max(0, Math.floor((cw.y - h * 0.5) / TILE_SIZE));
    const maxTileY = Math.min(nTiles - 1, Math.floor((cw.y + h * 0.5) / TILE_SIZE));

    const keepKeys = new Set<string>();
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        const wrappedX = ((tx % nTiles) + nTiles) % nTiles;
        const key = `${this.layer}_${z}_${tx}_${ty}`;
        keepKeys.add(key);

        let img = this.tileEls.get(key);
        if (!img) {
          img = document.createElement('img');
          img.className = 'pw-map-tile';
          img.draggable = false;
          img.alt = '';
          img.decoding = 'async';
          img.crossOrigin = 'anonymous';
          img.src = this.tileUrl(z, wrappedX, ty);
          this.tileLayer.appendChild(img);
          this.tileEls.set(key, img);
        }
        const left = Math.round(tx * TILE_SIZE - (cw.x - w * 0.5));
        const top = Math.round(ty * TILE_SIZE - (cw.y - h * 0.5));
        img.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      }
    }

    for (const [key, img] of this.tileEls.entries()) {
      if (!keepKeys.has(key)) {
        img.remove();
        this.tileEls.delete(key);
      }
    }

    this.renderOverlays();
  }

  private renderOverlays(): void {
    const w = this.width;
    const h = this.height;
    const cw = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    const scaleW = TILE_SIZE * Math.pow(2, this.zoom);
    this.svgLayer.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const pts: string[] = [];
    const n = this.waypoints.length;

    // Grow or shrink pooled pin elements
    while (this.pinEls.length < n) {
      const idx = this.pinEls.length;
      const pin = document.createElement('div');
      pin.className = 'pw-map-pin';
      pin.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        this.draggingPinIdx = idx;
        pin.classList.add('dragging');
        this.viewport.setPointerCapture(e.pointerId);
      });
      this.pinLayer.appendChild(pin);
      this.pinEls.push(pin);
    }
    while (this.pinEls.length > n) {
      const old = this.pinEls.pop();
      old?.remove();
    }

    for (let i = 0; i < n; i++) {
      const wp = this.waypoints[i];
      const pw = latLonToWorldPx(wp.lat, wp.lon, this.zoom);
      let dx = pw.x - cw.x;
      if (dx > scaleW * 0.5) dx -= scaleW;
      if (dx < -scaleW * 0.5) dx += scaleW;
      const sx = w * 0.5 + dx;
      const sy = h * 0.5 + (pw.y - cw.y);
      pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);

      const pin = this.pinEls[i];
      const isStart = i === 0;
      const isEnd = n >= 2 && i === n - 1;
      pin.className = `pw-map-pin${isStart ? ' start' : isEnd ? ' end' : ''}${
        this.draggingPinIdx === i ? ' dragging' : ''
      }`;
      pin.textContent = isStart ? 'S' : isEnd ? 'E' : String(i + 1);
      const baseTitle = wp.label || (isStart ? 'Start' : isEnd ? 'End' : `Waypoint ${i + 1}`);
      pin.title = wp.aglM !== undefined ? `${baseTitle} (${wp.aglM} m AGL)` : baseTitle;
      pin.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }

    const ptStr = pts.join(' ');
    this.polylineGlow.setAttribute('points', ptStr);
    this.polylineMain.setAttribute('points', ptStr);
  }
}
