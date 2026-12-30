import * as THREE from 'three';
import { CelestialBody, LightingMode, UnitSystem, WeatherMode } from '../types';
import { APP_VERSION } from '../version';

export type VrPaletteTab = 'quick' | 'routes' | 'world';

export interface VrPalettePathwayItem {
  id: string;
  name: string;
  country: string;
  isCustom?: boolean;
}

export interface VrPaletteState {
  tab: VrPaletteTab;
  celestialBody: CelestialBody;
  aircraftShortName: string;
  locationName: string;
  hideAircraft: boolean;
  pureMapView: boolean;
  enablePlaceLabels: boolean;
  enableAnimatedWater: boolean;
  enableAtcRadio: boolean;
  enableGuideVoice: boolean;
  pathwayScenarioActive: boolean;
  pathwayId: string;
  pathwayName: string;
  pathwayPaused: boolean;
  pathwayReversed: boolean;
  pathwayAutoAtmosphere: boolean;
  targetSpeedKmh: number;
  targetAglM: number;
  pathways: VrPalettePathwayItem[];
  routePage: number;
  weatherMode: WeatherMode;
  lightingMode: LightingMode;
  unitSystem: UnitSystem;
  bushfireActive: boolean;
  bushfireRetardant: boolean;
  pinPlantMode: boolean;
  plantedPinCount: number;
}

export type VrPaletteAction =
  | { type: 'tab'; tab: VrPaletteTab }
  | { type: 'close' }
  | { type: 'toggle_place_labels' }
  | { type: 'toggle_water' }
  | { type: 'toggle_hide_aircraft' }
  | { type: 'toggle_pure_map' }
  | { type: 'where_am_i' }
  | { type: 'facts' }
  | { type: 'toggle_atc' }
  | { type: 'toggle_guide_voice' }
  | { type: 'recenter' }
  | { type: 'reset_flight' }
  | { type: 'cycle_aircraft' }
  | { type: 'exit_vr' }
  | { type: 'fire_toggle_payload' }
  | { type: 'fire_next_wave' }
  | { type: 'set_speed'; kmh: number }
  | { type: 'set_agl'; aglM: number }
  | { type: 'toggle_ap_pause' }
  | { type: 'toggle_ap_reverse' }
  | { type: 'toggle_pathway_atmo' }
  | { type: 'toggle_pin_plant' }
  | { type: 'launch_pathway'; id: string }
  | { type: 'route_page'; page: number }
  | { type: 'set_weather'; mode: WeatherMode }
  | { type: 'set_lighting'; mode: LightingMode }
  | { type: 'set_units'; units: UnitSystem }
  | { type: 'set_body'; body: CelestialBody }
  | { type: 'pin_undo' }
  | { type: 'pin_clear' }
  | { type: 'pin_save_fly' };

interface HitRect {
  id: string;
  // Normalized canvas coords [0..1] with origin top-left
  x: number;
  y: number;
  w: number;
  h: number;
  action: VrPaletteAction;
  slider?: 'speed' | 'agl';
}

const CANVAS_W = 1160;
const CANVAS_H = 780;
const PANEL_W = 0.58;
const PANEL_H = 0.39;
const ROUTES_PER_PAGE = 6;

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxPx: number): string {
  if (ctx.measureText(text).width <= maxPx) return text;
  let out = text;
  while (out.length > 2 && ctx.measureText(`${out}…`).width > maxPx) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export class VrQuickPalette {
  public readonly root = new THREE.Group();
  public readonly panelMesh: THREE.Mesh;
  public readonly wristBadgeMesh: THREE.Mesh;
  public visible = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private cursorDot: THREE.Mesh;
  private hitRects: HitRect[] = [];
  private hoveredId: string | null = null;
  private activeSlider: 'speed' | 'agl' | null = null;
  private lastSig = '';
  private currentState: VrPaletteState;
  private wristCanvas: HTMLCanvasElement;
  private wristTex: THREE.CanvasTexture;
  private wristLastSig = '';

  constructor(initialState: VrPaletteState) {
    this.currentState = initialState;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    this.panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      new THREE.MeshBasicMaterial({
        map: this.tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.panelMesh.renderOrder = 25;
    this.root.add(this.panelMesh);

    this.cursorDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.0085, 16),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        depthTest: false
      })
    );
    this.cursorDot.position.z = 0.003;
    this.cursorDot.renderOrder = 30;
    this.cursorDot.visible = false;
    this.root.add(this.cursorDot);

    this.root.visible = false;

    // Compact Wrist Launcher Badge mounted on left VR controller
    this.wristCanvas = document.createElement('canvas');
    this.wristCanvas.width = 256;
    this.wristCanvas.height = 112;
    this.wristTex = new THREE.CanvasTexture(this.wristCanvas);
    this.wristTex.colorSpace = THREE.SRGBColorSpace;
    this.wristBadgeMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.11, 0.048),
      new THREE.MeshBasicMaterial({
        map: this.wristTex,
        transparent: true,
        side: THREE.DoubleSide
      })
    );
    this.wristBadgeMesh.visible = false;
    this.drawWristBadge(false);
    this.renderPanel();
  }

  public drawWristBadge(active: boolean): void {
    const sig = active ? '1' : '0';
    if (sig === this.wristLastSig) return;
    this.wristLastSig = sig;
    const ctx = this.wristCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 112);
    roundRect(ctx, 4, 4, 248, 104, 22);
    ctx.fillStyle = active ? 'rgba(14, 165, 233, 0.88)' : 'rgba(7, 17, 30, 0.88)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = active ? '#e0f2fe' : '#38bdf8';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(active ? '⚡ OPEN' : '⚡ MENU', 128, 46);
    ctx.font = '20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('Zap or Left Y', 128, 82);
    this.wristTex.needsUpdate = true;
  }

  public setVisible(open: boolean): void {
    this.visible = open;
    this.root.visible = open;
    if (!open) {
      this.clearHover();
    }
  }

  public setState(state: VrPaletteState): void {
    this.currentState = state;
    const sig = [
      state.tab,
      this.hoveredId ?? '',
      state.aircraftShortName,
      state.locationName,
      state.hideAircraft ? 1 : 0,
      state.pureMapView ? 1 : 0,
      state.enablePlaceLabels ? 1 : 0,
      state.enableAnimatedWater ? 1 : 0,
      state.enableAtcRadio ? 1 : 0,
      state.enableGuideVoice ? 1 : 0,
      state.pathwayScenarioActive ? 1 : 0,
      state.pathwayId,
      state.pathwayPaused ? 1 : 0,
      state.pathwayReversed ? 1 : 0,
      state.pathwayAutoAtmosphere ? 1 : 0,
      Math.round(state.targetSpeedKmh),
      Math.round(state.targetAglM),
      state.routePage,
      state.pathways.length,
      state.weatherMode,
      state.lightingMode,
      state.unitSystem,
      state.bushfireActive ? 1 : 0,
      state.bushfireRetardant ? 1 : 0,
      state.pinPlantMode ? 1 : 0,
      state.plantedPinCount
    ].join('|');

    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.renderPanel();
  }

  public clearHover(): void {
    this.cursorDot.visible = false;
    this.activeSlider = null;
    if (this.hoveredId !== null) {
      this.hoveredId = null;
      this.lastSig = '';
      this.renderPanel();
    }
  }

  public raycastAndHover(
    raycaster: THREE.Raycaster,
    isTriggerDown: boolean,
    triggerJustPressed: boolean
  ): { hit: boolean; action?: VrPaletteAction; haptic?: boolean } {
    if (!this.visible) return { hit: false };
    raycaster.far = 3.5;
    const hits = raycaster.intersectObject(this.panelMesh, false);
    if (hits.length === 0 || !hits[0].uv) {
      if (!isTriggerDown) this.activeSlider = null;
      this.clearHover();
      return { hit: false };
    }

    const uv = hits[0].uv;
    const nx = uv.x;
    const ny = 1 - uv.y; // flip Three.js UV y to canvas top-down y

    this.cursorDot.position.set((nx - 0.5) * PANEL_W, (0.5 - ny) * PANEL_H, 0.004);
    this.cursorDot.visible = true;

    let hitRect: HitRect | null = null;
    for (let i = this.hitRects.length - 1; i >= 0; i--) {
      const r = this.hitRects[i];
      if (nx >= r.x && nx <= r.x + r.w && ny >= r.y && ny <= r.y + r.h) {
        hitRect = r;
        break;
      }
    }

    const nextHoverId = hitRect ? hitRect.id : null;
    let haptic = false;
    if (nextHoverId !== this.hoveredId) {
      this.hoveredId = nextHoverId;
      haptic = nextHoverId !== null;
      this.lastSig = '';
      this.renderPanel();
    }

    if (!isTriggerDown) {
      this.activeSlider = null;
    }

    // Smooth continuous laser dragging on Speed / AGL sliders
    if (hitRect?.slider && (triggerJustPressed || (isTriggerDown && this.activeSlider === hitRect.slider))) {
      this.activeSlider = hitRect.slider;
      const frac = THREE.MathUtils.clamp((nx - hitRect.x) / hitRect.w, 0, 1);
      if (hitRect.slider === 'speed') {
        const kmh = Math.round((50 + frac * (1200 - 50)) / 10) * 10;
        return { hit: true, action: { type: 'set_speed', kmh }, haptic: triggerJustPressed };
      } else {
        const aglM = Math.round((40 + frac * (1500 - 40)) / 10) * 10;
        return { hit: true, action: { type: 'set_agl', aglM }, haptic: triggerJustPressed };
      }
    }

    if (triggerJustPressed && hitRect) {
      return { hit: true, action: hitRect.action, haptic: true };
    }

    return { hit: true, haptic };
  }

  private addRect(
    id: string,
    px: number,
    py: number,
    pw: number,
    ph: number,
    action: VrPaletteAction,
    slider?: 'speed' | 'agl'
  ): void {
    this.hitRects.push({
      id,
      x: px / CANVAS_W,
      y: py / CANVAS_H,
      w: pw / CANVAS_W,
      h: ph / CANVAS_H,
      action,
      slider
    });
  }

  private drawTile(
    ctx: CanvasRenderingContext2D,
    id: string,
    px: number,
    py: number,
    pw: number,
    ph: number,
    icon: string,
    label: string,
    action: VrPaletteAction,
    opts?: { active?: boolean; accent?: string; sub?: string }
  ): void {
    const hovered = this.hoveredId === id;
    const active = Boolean(opts?.active);
    const accent = opts?.accent || '#38bdf8';

    roundRect(ctx, px, py, pw, ph, 18);
    ctx.fillStyle = hovered
      ? 'rgba(56, 189, 248, 0.28)'
      : active
      ? 'rgba(14, 165, 233, 0.24)'
      : 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.lineWidth = hovered ? 4 : active ? 3 : 2;
    ctx.strokeStyle = hovered ? '#e0f2fe' : active ? accent : 'rgba(148, 163, 184, 0.28)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (opts?.sub) {
      ctx.font = '44px -apple-system, BlinkMacSystemFont, "Segoe UI Emoji", sans-serif';
      ctx.fillText(icon, px + pw * 0.5, py + ph * 0.34);
      ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = active ? '#e0f2fe' : '#f1f5f9';
      ctx.fillText(truncateText(ctx, label, pw - 22), px + pw * 0.5, py + ph * 0.67);
      ctx.font = '20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(truncateText(ctx, opts.sub, pw - 22), px + pw * 0.5, py + ph * 0.86);
    } else {
      ctx.font = ph < 92 ? '30px -apple-system, BlinkMacSystemFont, "Segoe UI Emoji", sans-serif' : '46px -apple-system, BlinkMacSystemFont, "Segoe UI Emoji", sans-serif';
      ctx.fillText(icon, px + pw * 0.5, py + ph * (ph < 92 ? 0.36 : 0.38));
      ctx.font = ph < 92 ? 'bold 21px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' : 'bold 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = active ? '#e0f2fe' : '#f1f5f9';
      ctx.fillText(truncateText(ctx, label, pw - 18), px + pw * 0.5, py + ph * (ph < 92 ? 0.72 : 0.74));
    }

    this.addRect(id, px, py, pw, ph, action);
  }

  private drawSlider(
    ctx: CanvasRenderingContext2D,
    id: string,
    px: number,
    py: number,
    pw: number,
    ph: number,
    label: string,
    valueText: string,
    frac: number,
    accent: string,
    slider: 'speed' | 'agl'
  ): void {
    const hovered = this.hoveredId === id;
    roundRect(ctx, px, py, pw, ph, 16);
    ctx.fillStyle = hovered ? 'rgba(30, 41, 59, 0.96)' : 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.lineWidth = hovered ? 3.5 : 2;
    ctx.strokeStyle = hovered ? '#e0f2fe' : 'rgba(148, 163, 184, 0.3)';
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(label, px + 20, py + 28);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(valueText, px + pw - 20, py + 28);

    const trackX = px + 20;
    const trackW = pw - 40;
    const trackY = py + ph - 26;
    roundRect(ctx, trackX, trackY - 7, trackW, 14, 7);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.fill();

    const fillW = Math.max(14, trackW * THREE.MathUtils.clamp(frac, 0, 1));
    roundRect(ctx, trackX, trackY - 7, fillW, 14, 7);
    ctx.fillStyle = accent;
    ctx.fill();

    // Thumb knob
    const knobX = trackX + trackW * THREE.MathUtils.clamp(frac, 0, 1);
    ctx.beginPath();
    ctx.arc(knobX, trackY, hovered ? 16 : 13, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = accent;
    ctx.stroke();

    this.addRect(
      id,
      px,
      py,
      pw,
      ph,
      slider === 'speed' ? { type: 'set_speed', kmh: 200 } : { type: 'set_agl', aglM: 200 },
      slider
    );
  }

  private renderPanel(): void {
    this.hitRects.length = 0;
    const ctx = this.ctx;
    const s = this.currentState;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Outer glass shell
    roundRect(ctx, 8, 8, CANVAS_W - 16, CANVAS_H - 16, 30);
    ctx.fillStyle = 'rgba(7, 15, 28, 0.94)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = s.pinPlantMode ? '#fbbf24' : 'rgba(56, 189, 248, 0.72)';
    ctx.stroke();

    // Top Tab Bar
    const tabY = 28;
    const tabH = 68;
    const tabs: Array<{ id: VrPaletteTab; label: string }> = [
      { id: 'quick', label: '⚡ Quick' },
      { id: 'routes', label: '🗺️ Routes' },
      { id: 'world', label: '🌤️ World' }
    ];
    let tx = 30;
    for (const t of tabs) {
      const tw = 270;
      const active = s.tab === t.id;
      const hovered = this.hoveredId === `tab_${t.id}`;
      roundRect(ctx, tx, tabY, tw, tabH, 16);
      ctx.fillStyle = hovered
        ? 'rgba(56, 189, 248, 0.34)'
        : active
        ? 'rgba(14, 165, 233, 0.28)'
        : 'rgba(15, 23, 42, 0.75)';
      ctx.fill();
      ctx.lineWidth = hovered || active ? 3 : 2;
      ctx.strokeStyle = hovered ? '#e0f2fe' : active ? '#38bdf8' : 'rgba(148, 163, 184, 0.25)';
      ctx.stroke();

      ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = active ? '#e0f2fe' : '#cbd5e1';
      ctx.fillText(t.label, tx + tw * 0.5, tabY + tabH * 0.5);
      this.addRect(`tab_${t.id}`, tx, tabY, tw, tabH, { type: 'tab', tab: t.id });
      tx += tw + 16;
    }

    // Close button (top-right)
    const cx = CANVAS_W - 110;
    const hoveredClose = this.hoveredId === 'close';
    roundRect(ctx, cx, tabY, 80, tabH, 16);
    ctx.fillStyle = hoveredClose ? 'rgba(239, 68, 68, 0.5)' : 'rgba(51, 65, 85, 0.7)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = hoveredClose ? '#fecaca' : 'rgba(148, 163, 184, 0.35)';
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✕', cx + 40, tabY + tabH * 0.5);
    this.addRect('close', cx, tabY, 80, tabH, { type: 'close' });

    // Body divider
    ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.fillRect(30, 114, CANVAS_W - 60, 2);

    if (s.tab === 'quick') {
      this.renderQuickTab(ctx, s);
    } else if (s.tab === 'routes') {
      this.renderRoutesTab(ctx, s);
    } else {
      this.renderWorldTab(ctx, s);
    }

    this.tex.needsUpdate = true;
  }

  private renderQuickTab(ctx: CanvasRenderingContext2D, s: VrPaletteState): void {
    const gap = 18;
    const cols = 4;
    const padX = 32;
    const tileW = (CANVAS_W - padX * 2 - gap * (cols - 1)) / cols;
    const tileH = 152;
    const startY = 140;

    const tiles: Array<{
      id: string;
      icon: string;
      label: string;
      action: VrPaletteAction;
      active?: boolean;
      accent?: string;
      sub?: string;
    }> = [
      { id: 'q_names', icon: '🗺️', label: 'Place Names', action: { type: 'toggle_place_labels' }, active: s.enablePlaceLabels, accent: '#34d399' },
      { id: 'q_water', icon: '🌊', label: 'Anim Water', action: { type: 'toggle_water' }, active: s.enableAnimatedWater, accent: '#38bdf8' },
      { id: 'q_plane', icon: '✈️', label: s.hideAircraft ? 'Plane: OFF' : 'Plane: ON', action: { type: 'toggle_hide_aircraft' }, active: !s.hideAircraft, accent: '#38bdf8' },
      { id: 'q_map', icon: '👁️', label: 'Pure Map', action: { type: 'toggle_pure_map' }, active: s.pureMapView, accent: '#f59e0b' },

      { id: 'q_where', icon: '📍', label: 'Where Am I', action: { type: 'where_am_i' } },
      { id: 'q_facts', icon: '💡', label: 'Facts & Pins', action: { type: 'facts' } },
      { id: 'q_atc', icon: '📻', label: 'ATC Radio', action: { type: 'toggle_atc' }, active: s.enableAtcRadio, accent: '#34d399' },
      { id: 'q_guide', icon: '🗣️', label: 'Guide Voice', action: { type: 'toggle_guide_voice' }, active: s.enableGuideVoice, accent: '#34d399' },

      { id: 'q_recenter', icon: '🎯', label: 'Recenter', action: { type: 'recenter' } },
      { id: 'q_reset', icon: '🔄', label: 'Reset Flight', action: { type: 'reset_flight' } },
      { id: 'q_ac', icon: '🛩️', label: 'Aircraft', sub: s.aircraftShortName, action: { type: 'cycle_aircraft' } },
      { id: 'q_exit', icon: '🚪', label: 'Exit VR', action: { type: 'exit_vr' }, accent: '#f87171' }
    ];

    tiles.forEach((t, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const px = padX + col * (tileW + gap);
      const py = startY + row * (tileH + gap);
      this.drawTile(ctx, t.id, px, py, tileW, tileH, t.icon, t.label, t.action, {
        active: t.active,
        accent: t.accent,
        sub: t.sub
      });
    });

    // Bottom contextual strip
    const footY = 668;
    if (s.bushfireActive) {
      this.drawTile(
        ctx,
        'q_fire_pay',
        32,
        footY,
        536,
        78,
        s.bushfireRetardant ? '🟥' : '💧',
        s.bushfireRetardant ? 'Switch to Water' : 'Switch to Retardant',
        { type: 'fire_toggle_payload' },
        { active: s.bushfireRetardant, accent: '#fb7185' }
      );
      this.drawTile(
        ctx,
        'q_fire_wave',
        592,
        footY,
        536,
        78,
        '🔥',
        'Next Fire Outbreak',
        { type: 'fire_next_wave' },
        { accent: '#f97316' }
      );
    } else {
      ctx.font = '24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(
        `Fszoom v${APP_VERSION} · ${s.locationName} · L-Y or Left Wrist toggles Palette`,
        CANVAS_W * 0.5,
        footY + 40
      );
    }
  }

  private renderRoutesTab(ctx: CanvasRenderingContext2D, s: VrPaletteState): void {
    // Speed & AGL laser sliders
    const sliderW = (CANVAS_W - 84) * 0.5;
    const speedFrac = (s.targetSpeedKmh - 50) / (1200 - 50);
    const aglFrac = (s.targetAglM - 40) / (1500 - 40);
    this.drawSlider(
      ctx,
      'sl_speed',
      32,
      138,
      sliderW,
      86,
      'SPEED (drag laser)',
      `${Math.round(s.targetSpeedKmh)} km/h`,
      speedFrac,
      '#38bdf8',
      'speed'
    );
    this.drawSlider(
      ctx,
      'sl_agl',
      32 + sliderW + 20,
      138,
      sliderW,
      86,
      'HEIGHT AGL (drag laser)',
      `${Math.round(s.targetAglM)} m`,
      aglFrac,
      '#34d399',
      'agl'
    );

    // 4 Action chips
    const chipGap = 14;
    const chipW = (CANVAS_W - 64 - chipGap * 3) / 4;
    const chipY = 242;
    const chipH = 78;
    this.drawTile(
      ctx,
      'r_pause',
      32,
      chipY,
      chipW,
      chipH,
      s.pathwayPaused ? '▶️' : '⏸️',
      s.pathwayPaused ? 'Resume AP' : 'Pause AP',
      { type: 'toggle_ap_pause' },
      { active: s.pathwayPaused, accent: '#fbbf24' }
    );
    this.drawTile(
      ctx,
      'r_rev',
      32 + chipW + chipGap,
      chipY,
      chipW,
      chipH,
      '⇄',
      s.pathwayReversed ? 'Reversed' : 'Reverse',
      { type: 'toggle_ap_reverse' },
      { active: s.pathwayReversed }
    );
    this.drawTile(
      ctx,
      'r_atmo',
      32 + (chipW + chipGap) * 2,
      chipY,
      chipW,
      chipH,
      '✨',
      'Scenic Sky',
      { type: 'toggle_pathway_atmo' },
      { active: s.pathwayAutoAtmosphere, accent: '#a78bfa' }
    );
    this.drawTile(
      ctx,
      'r_pin',
      32 + (chipW + chipGap) * 3,
      chipY,
      chipW,
      chipH,
      '📍',
      s.pinPlantMode ? `Planting (${s.plantedPinCount})` : 'Plant 3D Pin',
      { type: 'toggle_pin_plant' },
      { active: s.pinPlantMode, accent: '#fbbf24' }
    );

    // 3x2 Pathway cards
    const totalPages = Math.max(1, Math.ceil(s.pathways.length / ROUTES_PER_PAGE));
    const page = THREE.MathUtils.clamp(s.routePage, 0, totalPages - 1);
    const slice = s.pathways.slice(page * ROUTES_PER_PAGE, (page + 1) * ROUTES_PER_PAGE);
    const pGap = 16;
    const pW = (CANVAS_W - 64 - pGap * 2) / 3;
    const pH = 148;
    const pStartY = 342;

    slice.forEach((pw, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const px = 32 + col * (pW + pGap);
      const py = pStartY + row * (pH + pGap);
      const isSelected = s.pathwayScenarioActive && s.pathwayId === pw.id;
      this.drawTile(
        ctx,
        `pw_${pw.id}`,
        px,
        py,
        pW,
        pH,
        pw.isCustom ? '⭐' : '🗺️',
        pw.name,
        { type: 'launch_pathway', id: pw.id },
        { active: isSelected, accent: '#34d399', sub: pw.country }
      );
    });

    // Pagination footer
    const pgY = 674;
    this.drawTile(
      ctx,
      'pg_prev',
      32,
      pgY,
      200,
      72,
      '◀',
      'Prev',
      { type: 'route_page', page: Math.max(0, page - 1) }
    );
    ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `Page ${page + 1} / ${totalPages}  (${s.pathways.length} trails)`,
      CANVAS_W * 0.5,
      pgY + 36
    );
    this.drawTile(
      ctx,
      'pg_next',
      CANVAS_W - 232,
      pgY,
      200,
      72,
      '▶',
      'Next',
      { type: 'route_page', page: Math.min(totalPages - 1, page + 1) }
    );
  }

  private renderWorldTab(ctx: CanvasRenderingContext2D, s: VrPaletteState): void {
    const labelStyle = (text: string, y: number) => {
      ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(text, 34, y);
    };

    labelStyle('PLANET / WORLD (PLAID WARP IN-FLIGHT)', 136);
    const bodies: Array<{ id: CelestialBody; icon: string; label: string; accent: string }> = [
      { id: 'earth', icon: '🌍', label: 'Earth', accent: '#38bdf8' },
      { id: 'moon', icon: '🌙', label: 'Moon', accent: '#cbd5e1' },
      { id: 'mars', icon: '🔴', label: 'Mars', accent: '#f97316' },
      { id: 'titan', icon: '🪐', label: 'Titan', accent: '#f59e0b' },
      { id: 'enceladus', icon: '❄️', label: 'Encel', accent: '#7dd3fc' },
      { id: 'europa', icon: '🧊', label: 'Europa', accent: '#fde68a' }
    ];
    const bodyGap = 10;
    const bTopW = (CANVAS_W - 64 - bodyGap * 5) / 6;
    bodies.forEach((b, i) => {
      this.drawTile(
        ctx,
        `body_${b.id}`,
        32 + i * (bTopW + bodyGap),
        154,
        bTopW,
        74,
        b.icon,
        b.label,
        { type: 'set_body', body: b.id },
        { active: s.celestialBody === b.id, accent: b.accent }
      );
    });

    labelStyle('WEATHER', 252);
    const weathers: Array<{ mode: WeatherMode; icon: string; label: string }> = [
      { mode: 'live', icon: '🌐', label: 'Live' },
      { mode: 'clear', icon: '☀️', label: 'Clear' },
      { mode: 'partly_cloudy', icon: '⛅', label: 'Clouds' },
      { mode: 'rain', icon: '🌧️', label: 'Rain' },
      { mode: 'storm', icon: '⛈️', label: 'Storm' }
    ];
    const wGap = 14;
    const wW = (CANVAS_W - 64 - wGap * 4) / 5;
    weathers.forEach((w, i) => {
      this.drawTile(
        ctx,
        `wx_${w.mode}`,
        32 + i * (wW + wGap),
        270,
        wW,
        78,
        w.icon,
        w.label,
        { type: 'set_weather', mode: w.mode },
        { active: s.weatherMode === w.mode }
      );
    });

    labelStyle('LIGHTING', 370);
    const lights: Array<{ mode: LightingMode; icon: string; label: string }> = [
      { mode: 'live', icon: '🌐', label: 'Live' },
      { mode: 'sunrise', icon: '🌅', label: 'Dawn' },
      { mode: 'day', icon: '☀️', label: 'Day' },
      { mode: 'golden', icon: '🌇', label: 'Golden' },
      { mode: 'night', icon: '🌙', label: 'Night' }
    ];
    lights.forEach((l, i) => {
      this.drawTile(
        ctx,
        `lt_${l.mode}`,
        32 + i * (wW + wGap),
        388,
        wW,
        78,
        l.icon,
        l.label,
        { type: 'set_lighting', mode: l.mode },
        { active: s.lightingMode === l.mode, accent: '#fbbf24' }
      );
    });

    labelStyle('UNITS', 488);
    const units: Array<{ id: UnitSystem; icon: string; label: string }> = [
      { id: 'metric', icon: '📏', label: 'Metric' },
      { id: 'aviation', icon: '✈️', label: 'Aviation' },
      { id: 'imperial', icon: '🇺🇸', label: 'Imperial' }
    ];
    const uW = (CANVAS_W - 64 - 28) / 3;
    units.forEach((u, i) => {
      this.drawTile(
        ctx,
        `un_${u.id}`,
        32 + i * (uW + 14),
        506,
        uW,
        70,
        u.icon,
        u.label,
        { type: 'set_units', units: u.id },
        { active: s.unitSystem === u.id, accent: '#34d399' }
      );
    });

    labelStyle(`VR 3D LASER WAYPOINT BUILDER  (${s.plantedPinCount} planted)`, 600);
    const bGap = 14;
    const bW = (CANVAS_W - 64 - bGap * 3) / 4;
    this.drawTile(
      ctx,
      'pin_mode',
      32,
      628,
      bW,
      110,
      '📍',
      s.pinPlantMode ? 'Planting ON' : 'Plant Pins',
      { type: 'toggle_pin_plant' },
      { active: s.pinPlantMode, accent: '#fbbf24' }
    );
    this.drawTile(ctx, 'pin_undo', 32 + bW + bGap, 628, bW, 110, '↩️', 'Undo Pin', {
      type: 'pin_undo'
    });
    this.drawTile(
      ctx,
      'pin_clear',
      32 + (bW + bGap) * 2,
      628,
      bW,
      110,
      '🗑️',
      'Clear Pins',
      { type: 'pin_clear' }
    );
    this.drawTile(
      ctx,
      'pin_fly',
      32 + (bW + bGap) * 3,
      628,
      bW,
      110,
      '🚀',
      s.plantedPinCount >= 2 ? 'Save & Fly' : 'Need 2+ Pins',
      { type: 'pin_save_fly' },
      { active: s.plantedPinCount >= 2, accent: '#10b981' }
    );
  }

  public dispose(): void {
    this.panelMesh.geometry.dispose();
    (this.panelMesh.material as THREE.Material).dispose();
    this.tex.dispose();
    this.cursorDot.geometry.dispose();
    (this.cursorDot.material as THREE.Material).dispose();
    this.wristBadgeMesh.geometry.dispose();
    (this.wristBadgeMesh.material as THREE.Material).dispose();
    this.wristTex.dispose();
  }
}
