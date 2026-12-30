import * as THREE from 'three';
import { AircraftConfig, ControlInputs, FlightState } from '../types';

export class CockpitInstruments {
  public panelTexture: THREE.CanvasTexture;
  public hudTexture: THREE.CanvasTexture | null = null;
  public mfdLeftTexture: THREE.CanvasTexture | null = null;
  public mfdRightTexture: THREE.CanvasTexture | null = null;

  private panelCanvas: HTMLCanvasElement;
  private panelCtx: CanvasRenderingContext2D;

  private hudCanvas: HTMLCanvasElement | null = null;
  private hudCtx: CanvasRenderingContext2D | null = null;

  private mfdLeftCanvas: HTMLCanvasElement | null = null;
  private mfdLeftCtx: CanvasRenderingContext2D | null = null;

  private mfdRightCanvas: HTMLCanvasElement | null = null;
  private mfdRightCtx: CanvasRenderingContext2D | null = null;

  private config: AircraftConfig;
  private accumDt = 1; // Draw immediately on frame 1
  private hogClock = 0;

  constructor(config: AircraftConfig) {
    this.config = config;

    this.panelCanvas = document.createElement('canvas');
    // Efficiency: Fighter Jet only uses panelCanvas for the compact UFC annunciator (256x144 vs 1024x512!)
    this.panelCanvas.width = config.hasHud ? 384 : 1024;
    this.panelCanvas.height = config.hasHud ? 216 : 512;
    this.panelCtx = this.panelCanvas.getContext('2d')!;
    this.panelTexture = new THREE.CanvasTexture(this.panelCanvas);
    this.panelTexture.colorSpace = THREE.SRGBColorSpace;
    this.panelTexture.anisotropy = 4;

    if (config.hasHud) {
      this.hudCanvas = document.createElement('canvas');
      this.hudCanvas.width = 512;
      this.hudCanvas.height = 512;
      this.hudCtx = this.hudCanvas.getContext('2d')!;
      this.hudTexture = new THREE.CanvasTexture(this.hudCanvas);
      this.hudTexture.colorSpace = THREE.SRGBColorSpace;

      this.mfdLeftCanvas = document.createElement('canvas');
      this.mfdLeftCanvas.width = 512;
      this.mfdLeftCanvas.height = 512;
      this.mfdLeftCtx = this.mfdLeftCanvas.getContext('2d')!;
      this.mfdLeftTexture = new THREE.CanvasTexture(this.mfdLeftCanvas);
      this.mfdLeftTexture.colorSpace = THREE.SRGBColorSpace;
      this.mfdLeftTexture.anisotropy = 4;

      this.mfdRightCanvas = document.createElement('canvas');
      this.mfdRightCanvas.width = 512;
      this.mfdRightCanvas.height = 512;
      this.mfdRightCtx = this.mfdRightCanvas.getContext('2d')!;
      this.mfdRightTexture = new THREE.CanvasTexture(this.mfdRightCanvas);
      this.mfdRightTexture.colorSpace = THREE.SRGBColorSpace;
      this.mfdRightTexture.anisotropy = 4;
    }
  }

  public update(dt: number, state: FlightState, controls: ControlInputs, inVr = false): void {
    this.accumDt += dt;
    this.hogClock += dt;
    // Refresh ~20Hz in Quest 2 VR (saves GPU texture upload bandwidth) and ~25Hz on desktop
    const interval = inVr ? 0.05 : 0.04;
    if (this.accumDt < interval) return;
    this.accumDt = 0;

    const powered = controls.masterSwitch;
    const avionics = controls.masterSwitch && controls.avionicsSwitch;

    if (this.config.id === 'heart_of_gold') {
      this.drawHeartOfGoldBridge(state, controls, powered, avionics);
      return;
    }

    if (this.config.hasHud) {
      this.drawFighterHud(state, controls, avionics);
      this.drawFighterMfdLeft(state, controls, avionics);
      this.drawFighterMfdRight(state, controls, powered);
      this.drawFighterUfc(state, controls, powered);
    } else if (this.config.id === 'bushplane') {
      this.drawCarbonCubG3X(state, controls, powered, avionics);
    } else {
      this.drawSixPackPanel(state, controls, powered, avionics);
    }
  }

  private drawSixPackPanel(
    state: FlightState,
    controls: ControlInputs,
    powered: boolean,
    avionics: boolean
  ): void {
    const ctx = this.panelCtx;
    const W = this.panelCanvas.width;
    const H = this.panelCanvas.height;

    // Brushed aluminum instrument backing
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, this.config.id === 'bushplane' ? '#1f252d' : '#161c26');
    bgGrad.addColorStop(1, '#0d1118');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let y = 0; y < H; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    const r = 82;
    this.drawAirspeedGauge(ctx, 130, 128, r, state.airspeedKts);
    this.drawAttitudeGauge(
      ctx,
      320,
      128,
      r,
      powered ? state.pitchDeg : 0,
      powered ? state.rollDeg : 0,
      powered
    );
    this.drawAltimeterGauge(ctx, 510, 128, r, state.altitudeFt);

    this.drawTurnCoordinator(ctx, 130, 322, r, state.rollDeg, state.slipDeg, powered);
    this.drawHeadingGauge(ctx, 320, 322, r, state.headingDeg, powered);
    this.drawVsiGauge(ctx, 510, 322, r, state.verticalSpeedFpm);

    // Right column: Tachometer + Fuel + Flaps/Trim + Garmin GPS/HSI Display
    this.drawTachometer(ctx, 710, 128, 72, state.engineRpmNorm * 2700);
    this.drawMiniBarGauge(
      ctx,
      822,
      62,
      172,
      58,
      'FUEL',
      `${state.fuelPct.toFixed(0)}%`,
      state.fuelPct / 100,
      state.fuelPct < 15 ? '#ef4444' : '#38bdf8'
    );
    this.drawMiniBarGauge(
      ctx,
      822,
      134,
      172,
      58,
      'FLAPS / TRIM',
      `${controls.flaps * 10}° · T ${(controls.trim * 100).toFixed(0)}%`,
      controls.flaps / 3,
      '#10b981'
    );

    // Garmin-style MFD / Moving-Compass GPS Bezel
    ctx.fillStyle = '#060e1a';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.fillRect(642, 214, 352, 264);
    ctx.strokeRect(642, 214, 352, 264);

    if (!avionics) {
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 21px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(powered ? 'AVIONICS OFF' : 'MASTER BATT OFF', 818, 342);
      ctx.font = '14px monospace';
      ctx.fillText('Flip MASTER & AVIONICS switches', 818, 374);
    } else {
      const cx = 818;
      const cy = 358;
      ctx.save();
      ctx.beginPath();
      ctx.rect(646, 218, 344, 256);
      ctx.clip();

      // Subtle dark radar gradient
      const radGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 130);
      radGrad.addColorStop(0, '#0c233a');
      radGrad.addColorStop(1, '#040a12');
      ctx.fillStyle = radGrad;
      ctx.fillRect(646, 218, 344, 256);

      // Range rings & compass ticks
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 1.5;
      for (const rad of [38, 76, 114]) {
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(THREE.MathUtils.degToRad(-state.headingDeg));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      for (let d = 0; d < 360; d += 15) {
        const a = THREE.MathUtils.degToRad(d - 90);
        const inner = d % 45 === 0 ? 102 : 108;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * 114, Math.sin(a) * 114);
        ctx.stroke();
      }
      // North pointer
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -96);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('N', 0, -100);
      ctx.restore();

      // Crisp yellow aircraft symbol
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx - 10, cy + 10);
      ctx.lineTo(cx, cy + 5);
      ctx.lineTo(cx + 10, cy + 10);
      ctx.closePath();
      ctx.fill();

      // Top telemetry strip
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(646, 218, 344, 34);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`HDG ${Math.round(state.headingDeg).toString().padStart(3, '0')}°`, 658, 241);
      ctx.fillText(`GS ${Math.round(state.airspeedKts)}kt`, 766, 241);
      ctx.fillText(`ALT ${Math.round(state.altitudeFt)}ft`, 868, 241);

      if (state.warnings.length > 0 || state.cautions.length > 0) {
        const msg = state.warnings[0] || state.cautions[0];
        ctx.fillStyle = state.warnings.length > 0 ? '#dc2626' : '#d97706';
        ctx.fillRect(662, 438, 312, 28);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 16px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(msg, 818, 458);
      }
      ctx.restore();
    }

    // Bottom annunciator strip
    ctx.fillStyle = '#0a0f18';
    ctx.fillRect(28, 432, 590, 46);
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    const badges: Array<[string, boolean, boolean?]> = [
      ['MASTER', controls.masterSwitch],
      ['AVIONICS', controls.avionicsSwitch && controls.masterSwitch],
      ['ENGINE', state.engineRunning],
      ['PARK BRK', controls.parkingBrake, true],
      [`MIX ${Math.round(controls.mixture * 100)}%`, controls.mixture > 0.2]
    ];
    badges.forEach(([txt, on, isAmber], idx) => {
      const bx = 40 + idx * 114;
      ctx.fillStyle = on ? (isAmber ? '#92400e' : '#065f46') : '#1e293b';
      ctx.fillRect(bx, 441, 106, 28);
      ctx.fillStyle = on ? (isAmber ? '#fde68a' : '#6ee7b7') : '#94a3b8';
      ctx.fillText(txt, bx + 53, 460);
    });

    this.panelTexture.needsUpdate = true;
  }

  private drawGaugeFrame(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, title: string): void {
    ctx.save();
    // Outer machined aluminum bezel + 4 corner screw heads
    ctx.beginPath();
    ctx.arc(x, y, r + 7, 0, Math.PI * 2);
    const bezelGrad = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    bezelGrad.addColorStop(0, '#475569');
    bezelGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Recessed dial face
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#070b12';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Corner mounting screws
    ctx.fillStyle = '#64748b';
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      ctx.beginPath();
      ctx.arc(x + dx * (r - 2), y + dy * (r - 2), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (title) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, x, y - r * 0.48);
    }
    ctx.restore();
  }

  private drawGlassSheen(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r - 2, -Math.PI * 0.82, -Math.PI * 0.18);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  private drawNeedle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    len: number,
    width: number,
    color = '#ffffff'
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(angle) * 14, y - Math.sin(angle) * 14);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.restore();
  }

  private drawAirspeedGauge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kts: number): void {
    this.drawGaugeFrame(ctx, x, y, r, 'AIRSPEED KTS');
    const maxKts = Math.ceil(this.config.vneKts / 20) * 20 + 20;
    const angleFor = (v: number) =>
      -Math.PI * 0.5 + (THREE.MathUtils.clamp(v, 0, maxKts) / maxKts) * Math.PI * 1.85;

    // White flap operating range arc
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(x, y, r - 15, angleFor(this.config.stallSpeedFlapsKts), angleFor(this.config.flapMaxKts));
    ctx.stroke();

    // Green normal / Yellow caution / Red Vne arcs
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(x, y, r - 9, angleFor(this.config.stallSpeedKts), angleFor(this.config.vneKts * 0.85));
    ctx.stroke();

    ctx.strokeStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(x, y, r - 9, angleFor(this.config.vneKts * 0.85), angleFor(this.config.vneKts));
    ctx.stroke();

    ctx.strokeStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(x, y, r - 9, angleFor(this.config.vneKts), angleFor(this.config.vneKts + 8));
    ctx.stroke();

    ctx.strokeStyle = '#e2e8f0';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    for (let v = 0; v <= maxKts; v += 20) {
      const a = angleFor(v);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r - 17), y + Math.sin(a) * (r - 17));
      ctx.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
      ctx.stroke();
      if (v % 40 === 0 && v < maxKts) {
        ctx.fillText(String(v), x + Math.cos(a) * (r - 29), y + Math.sin(a) * (r - 29) + 4);
      }
    }

    this.drawNeedle(ctx, x, y, angleFor(kts), r - 14, 3.5);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`${Math.round(kts)}`, x, y + 34);
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawAttitudeGauge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    pitchDeg: number,
    rollDeg: number,
    powered: boolean
  ): void {
    this.drawGaugeFrame(ctx, x, y, r, '');
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(x, y);
    ctx.rotate(THREE.MathUtils.degToRad(-rollDeg));
    const pitchPx = THREE.MathUtils.clamp(pitchDeg, -45, 45) * 2.2;

    // Sky & Ground with subtle atmospheric horizon gradient
    ctx.fillStyle = powered ? '#0284c7' : '#1e293b';
    ctx.fillRect(-r * 2, -r * 2 + pitchPx, r * 4, r * 2);
    ctx.fillStyle = powered ? '#7c3a14' : '#0f172a';
    ctx.fillRect(-r * 2, pitchPx, r * 4, r * 2);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-r * 1.5, pitchPx);
    ctx.lineTo(r * 1.5, pitchPx);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    for (const deg of [-20, -10, 10, 20]) {
      const py = pitchPx - deg * 2.2;
      const w = Math.abs(deg) === 10 ? 18 : 28;
      ctx.beginPath();
      ctx.moveTo(-w, py);
      ctx.lineTo(w, py);
      ctx.stroke();
    }

    // Bank index sky pointer triangle
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, -(r - 4));
    ctx.lineTo(-6, -(r - 14));
    ctx.lineTo(6, -(r - 14));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Fixed upper bank scale ticks (10, 20, 30, 60 deg)
    ctx.save();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    for (const bDeg of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) {
      const a = THREE.MathUtils.degToRad(bDeg - 90);
      const len = bDeg % 30 === 0 ? 10 : 6;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r - len), y + Math.sin(a) * (r - len));
      ctx.lineTo(x + Math.cos(a) * (r - 1), y + Math.sin(a) * (r - 1));
      ctx.stroke();
    }
    ctx.restore();

    // Fixed yellow miniature aircraft reference
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 32, y);
    ctx.lineTo(x - 10, y);
    ctx.lineTo(x - 10, y + 7);
    ctx.moveTo(x + 32, y);
    ctx.lineTo(x + 10, y);
    ctx.lineTo(x + 10, y + 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawAltimeterGauge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, altFt: number): void {
    this.drawGaugeFrame(ctx, x, y, r, 'ALT FT');
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '13px monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      ctx.fillText(String(i), x + Math.cos(a) * (r - 20), y + Math.sin(a) * (r - 20) + 4);
    }

    // Kollsman barometric pressure window
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + 22, y - 8, 36, 16);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '10px monospace';
    ctx.fillText('29.92', x + 40, y + 3);

    const a100 = -Math.PI / 2 + ((altFt % 1000) / 1000) * Math.PI * 2;
    const a1000 = -Math.PI / 2 + ((altFt % 10000) / 10000) * Math.PI * 2;
    const a10000 = -Math.PI / 2 + ((altFt % 100000) / 100000) * Math.PI * 2;

    this.drawNeedle(ctx, x, y, a10000, r - 48, 2, '#38bdf8');
    this.drawNeedle(ctx, x, y, a1000, r - 35, 5, '#cbd5e1');
    this.drawNeedle(ctx, x, y, a100, r - 14, 3, '#ffffff');

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`${Math.round(altFt)}`, x, y + 34);
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawTurnCoordinator(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    rollDeg: number,
    slipDeg: number,
    powered: boolean
  ): void {
    this.drawGaugeFrame(ctx, x, y, r, 'TURN COORD');
    ctx.save();
    ctx.translate(x, y - 6);
    ctx.rotate(THREE.MathUtils.degToRad(powered ? THREE.MathUtils.clamp(rollDeg * 0.65, -35, 35) : 0));
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(42, 0);
    ctx.moveTo(0, -14);
    ctx.lineTo(0, 6);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x - 36, y + 28, 72, 16);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 9, y + 28);
    ctx.lineTo(x - 9, y + 44);
    ctx.moveTo(x + 9, y + 28);
    ctx.lineTo(x + 9, y + 44);
    ctx.stroke();

    const ballX = x + THREE.MathUtils.clamp(slipDeg * 2.5, -26, 26);
    ctx.beginPath();
    ctx.arc(ballX, y + 36, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawHeadingGauge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    headingDeg: number,
    powered: boolean
  ): void {
    this.drawGaugeFrame(ctx, x, y, r, '');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(THREE.MathUtils.degToRad(powered ? -headingDeg : 0));

    ctx.strokeStyle = '#e2e8f0';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    const labels: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    for (let deg = 0; deg < 360; deg += 15) {
      const a = THREE.MathUtils.degToRad(deg - 90);
      const isMajor = deg % 30 === 0;
      ctx.lineWidth = isMajor ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - (isMajor ? 12 : 7)), Math.sin(a) * (r - (isMajor ? 12 : 7)));
      ctx.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2));
      ctx.stroke();
      if (isMajor) {
        const txt = labels[deg] ?? String(deg / 10);
        ctx.fillStyle = deg === 0 ? '#f97316' : '#e2e8f0';
        ctx.fillText(txt, Math.cos(a) * (r - 24), Math.sin(a) * (r - 24) + 4);
      }
    }
    ctx.restore();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(x, y - r + 4);
    ctx.lineTo(x - 6, y - r + 16);
    ctx.lineTo(x + 6, y - r + 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(headingDeg).toString().padStart(3, '0')}°`, x, y + 6);
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawVsiGauge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fpm: number): void {
    this.drawGaugeFrame(ctx, x, y, r, 'VSI x100');
    const norm = THREE.MathUtils.clamp(fpm / 2000, -1, 1);
    const a = Math.PI + norm * (Math.PI * 0.82);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    for (const v of [-20, -10, 0, 10, 20]) {
      const ta = Math.PI + (v / 20) * (Math.PI * 0.82);
      ctx.fillText(String(Math.abs(v)), x + Math.cos(ta) * (r - 20), y + Math.sin(ta) * (r - 20) + 4);
    }

    this.drawNeedle(ctx, x, y, a, r - 15, 3);
    ctx.fillStyle = fpm >= 0 ? '#4ade80' : '#fb923c';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`${Math.round(fpm)}`, x, y + 34);
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawTachometer(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rpm: number): void {
    this.drawGaugeFrame(ctx, x, y, r, 'RPM');
    const a = Math.PI * 0.75 + THREE.MathUtils.clamp(rpm / 3000, 0, 1) * Math.PI * 1.5;
    this.drawNeedle(ctx, x, y, a, r - 14, 3, '#38bdf8');
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(rpm)}`, x, y + 28);
    this.drawGlassSheen(ctx, x, y, r);
  }

  private drawMiniBarGauge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    valueText: string,
    frac: number,
    color: string
  ): void {
    ctx.fillStyle = '#070b12';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 8, y + 18);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'right';
    ctx.fillText(valueText, x + w - 8, y + 18);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x + 8, y + 30, w - 16, 16);
    ctx.fillStyle = color;
    ctx.fillRect(x + 8, y + 30, (w - 16) * THREE.MathUtils.clamp(frac, 0, 1), 16);
  }

  // ==================== CARBON CUB STOL — GARMIN G3X TOUCH GLASS EFIS ====================

  private drawCarbonCubG3X(
    state: FlightState,
    controls: ControlInputs,
    powered: boolean,
    avionics: boolean
  ): void {
    const ctx = this.panelCtx;
    const W = this.panelCanvas.width;
    const H = this.panelCanvas.height;

    // Carbon-fiber dark panel surround
    ctx.fillStyle = '#0c1118';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 1;
    for (let i = -H; i < W; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + H, H);
      ctx.stroke();
    }

    // Outer G3X Touch Glass Bezel (Left PFD + Right MFD/Engine)
    ctx.fillStyle = '#050a12';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.fillRect(16, 14, 992, 412);
    ctx.strokeRect(16, 14, 992, 412);

    // Subtle bezel title + corner screws
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GARMIN G3X TOUCH · STOL GLASS EFIS', W / 2, 32);

    const sx = 24;
    const sy = 40;
    const sw = 976;
    const sh = 378;

    if (!powered) {
      ctx.fillStyle = '#020610';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 28px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('G3X EFIS POWER OFF', W / 2, sy + sh / 2 - 10);
      ctx.font = '16px monospace';
      ctx.fillText('Flip MASTER & AVIONICS switches to energize display', W / 2, sy + sh / 2 + 24);
    } else if (!avionics) {
      ctx.fillStyle = '#040b16';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('AVIONICS BUS OFF · STANDBY', W / 2, sy + sh / 2 - 12);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '16px monospace';
      ctx.fillText(
        `IAS ${Math.round(state.airspeedKts)} KT   ALT ${Math.round(state.altitudeFt)} FT   RPM ${Math.round(state.engineRpmNorm * 2700)}`,
        W / 2,
        sy + sh / 2 + 24
      );
    } else {
      // ----- LEFT HALF: SYNTHETIC-VISION PRIMARY FLIGHT DISPLAY (PFD) -----
      const pfdX = sx;
      const pfdY = sy;
      const pfdW = 560;
      const pfdH = sh;
      const pfdCx = pfdX + pfdW / 2;
      const pfdCy = pfdY + pfdH / 2 + 12;

      ctx.save();
      ctx.beginPath();
      ctx.rect(pfdX, pfdY, pfdW, pfdH);
      ctx.clip();

      // Rotating sky / terrain artificial horizon
      ctx.save();
      ctx.translate(pfdCx, pfdCy);
      ctx.rotate(THREE.MathUtils.degToRad(-state.rollDeg));
      const pitchPx = THREE.MathUtils.clamp(state.pitchDeg * 4.8, -160, 160);

      const skyGrad = ctx.createLinearGradient(0, -320, 0, pitchPx);
      skyGrad.addColorStop(0, '#07407a');
      skyGrad.addColorStop(1, '#2ca6df');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-450, -450, 900, 450 + pitchPx);

      const gndGrad = ctx.createLinearGradient(0, pitchPx, 0, 320);
      gndGrad.addColorStop(0, '#7c4c26');
      gndGrad.addColorStop(1, '#3b210e');
      ctx.fillStyle = gndGrad;
      ctx.fillRect(-450, pitchPx, 900, 450);

      // Crisp horizon & pitch ladder lines
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-360, pitchPx);
      ctx.lineTo(360, pitchPx);
      ctx.stroke();

      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      for (const deg of [-20, -10, 10, 20, 30]) {
        const py = pitchPx - deg * 4.8;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-54, py);
        ctx.lineTo(54, py);
        ctx.stroke();
        ctx.fillText(String(Math.abs(deg)), -60, py + 4);
      }
      ctx.restore();

      // Yellow aircraft chevron reference
      ctx.strokeStyle = '#facc15';
      ctx.fillStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pfdCx - 58, pfdCy);
      ctx.lineTo(pfdCx - 22, pfdCy);
      ctx.lineTo(pfdCx - 22, pfdCy + 10);
      ctx.moveTo(pfdCx + 58, pfdCy);
      ctx.lineTo(pfdCx + 22, pfdCy);
      ctx.lineTo(pfdCx + 22, pfdCy + 10);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pfdCx, pfdCy - 2);
      ctx.lineTo(pfdCx - 14, pfdCy + 12);
      ctx.lineTo(pfdCx + 14, pfdCy + 12);
      ctx.closePath();
      ctx.fill();

      // Top Heading Tape Strip
      ctx.fillStyle = 'rgba(6, 13, 24, 0.85)';
      ctx.fillRect(pfdX + 86, pfdY + 4, pfdW - 172, 34);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(pfdX + 86, pfdY + 4, pfdW - 172, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`HDG ${Math.round(state.headingDeg).toString().padStart(3, '0')}°`, pfdCx, pfdY + 28);

      // Left Airspeed Tape (KTS)
      ctx.fillStyle = 'rgba(6, 13, 24, 0.82)';
      ctx.fillRect(pfdX + 6, pfdY + 44, 84, pfdH - 54);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.strokeRect(pfdX + 6, pfdY + 44, 84, pfdH - 54);
      // STOL speed range color band
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(pfdX + 82, pfdY + 60, 6, 150);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(pfdX + 76, pfdY + 140, 5, 110);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(pfdX + 82, pfdY + 245, 6, 65);

      const iasCenterY = pfdY + pfdH / 2 + 12;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.fillRect(pfdX + 8, iasCenterY - 22, 76, 44);
      ctx.strokeRect(pfdX + 8, iasCenterY - 22, 76, 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(state.airspeedKts)}`, pfdX + 46, iasCenterY + 9);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('IAS KT', pfdX + 46, pfdY + 60);

      // Right Altitude & VSI Tape (FT)
      ctx.fillStyle = 'rgba(6, 13, 24, 0.82)';
      ctx.fillRect(pfdX + pfdW - 96, pfdY + 44, 90, pfdH - 54);
      ctx.strokeStyle = '#475569';
      ctx.strokeRect(pfdX + pfdW - 96, pfdY + 44, 90, pfdH - 54);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.fillRect(pfdX + pfdW - 94, iasCenterY - 22, 86, 44);
      ctx.strokeRect(pfdX + pfdW - 94, iasCenterY - 22, 86, 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(`${Math.round(state.altitudeFt)}`, pfdX + pfdW - 51, iasCenterY + 8);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('ALT FT', pfdX + pfdW - 51, pfdY + 60);
      ctx.fillStyle = state.verticalSpeedFpm >= 0 ? '#4ade80' : '#fb923c';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(
        `${state.verticalSpeedFpm >= 0 ? '+' : ''}${Math.round(state.verticalSpeedFpm)}`,
        pfdX + pfdW - 51,
        pfdY + pfdH - 22
      );

      // STOL AoA Lift-Reserve Indicator (critical for backcountry landings!)
      const aoaFrac = THREE.MathUtils.clamp(state.aoaDeg / this.config.criticalAoaDeg, 0, 1.2);
      ctx.fillStyle = 'rgba(6, 13, 24, 0.84)';
      ctx.fillRect(pfdCx - 96, pfdY + pfdH - 42, 192, 32);
      ctx.strokeStyle = aoaFrac > 0.85 ? '#ef4444' : '#334155';
      ctx.strokeRect(pfdCx - 96, pfdY + pfdH - 42, 192, 32);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('STOL AoA', pfdCx - 88, pfdY + pfdH - 22);
      for (let seg = 0; seg < 8; seg++) {
        const lit = aoaFrac > (seg + 0.5) / 8;
        ctx.fillStyle = !lit ? '#1e293b' : seg < 4 ? '#22c55e' : seg < 6 ? '#f59e0b' : '#ef4444';
        ctx.fillRect(pfdCx - 18 + seg * 13, pfdY + pfdH - 35, 10, 18);
      }

      ctx.restore();

      // ----- RIGHT HALF: MOVING-COMPASS GPS MFD + ENGINE STRIP -----
      const mfdX = pfdX + pfdW + 10;
      const mfdY = sy;
      const mfdW = sw - pfdW - 10;
      const mfdH = sh;

      // Top Engine EIS Strip (RPM, Fuel, Flaps/Trim)
      const rpmVal = Math.round(state.engineRpmNorm * 2700);
      this.drawMiniBarGauge(ctx, mfdX, mfdY, 196, 66, 'CC340 RPM', `${rpmVal}`, rpmVal / 2800, '#22c55e');
      this.drawMiniBarGauge(
        ctx,
        mfdX + 206,
        mfdY,
        mfdW - 206,
        66,
        'FUEL',
        `${state.fuelPct.toFixed(0)}%`,
        state.fuelPct / 100,
        state.fuelPct < 15 ? '#ef4444' : '#38bdf8'
      );
      this.drawMiniBarGauge(
        ctx,
        mfdX,
        mfdY + 74,
        mfdW,
        54,
        'STOL FLAPS / ELEV TRIM',
        `${controls.flaps * 10}° · TRIM ${(controls.trim * 100).toFixed(0)}%`,
        controls.flaps / 3,
        '#38bdf8'
      );

      // Moving-Compass Backcountry GPS Map
      const mapY = mfdY + 136;
      const mapH = mfdH - 136;
      const mapCx = mfdX + mfdW / 2;
      const mapCy = mapY + mapH / 2 + 12;

      ctx.save();
      ctx.beginPath();
      ctx.rect(mfdX, mapY, mfdW, mapH);
      ctx.clip();

      const mapGrad = ctx.createRadialGradient(mapCx, mapCy, 8, mapCx, mapCy, 145);
      mapGrad.addColorStop(0, '#0e2a38');
      mapGrad.addColorStop(1, '#051019');
      ctx.fillStyle = mapGrad;
      ctx.fillRect(mfdX, mapY, mfdW, mapH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(mfdX, mapY, mfdW, mapH);

      // Range rings + rotating heading rose
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 1.5;
      for (const rad of [38, 74, 108]) {
        ctx.beginPath();
        ctx.arc(mapCx, mapCy, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(mapCx, mapCy);
      ctx.rotate(THREE.MathUtils.degToRad(-state.headingDeg));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      for (let d = 0; d < 360; d += 15) {
        const a = THREE.MathUtils.degToRad(d - 90);
        const inner = d % 45 === 0 ? 96 : 102;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * 108, Math.sin(a) * 108);
        ctx.stroke();
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -88);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('N', 0, -93);
      ctx.restore();

      // Yellow Bush Plane Icon
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(mapCx, mapCy - 14);
      ctx.lineTo(mapCx - 11, mapCy + 9);
      ctx.lineTo(mapCx, mapCy + 4);
      ctx.lineTo(mapCx + 11, mapCy + 9);
      ctx.closePath();
      ctx.fill();

      // Top GPS telemetry strip
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(mfdX + 2, mapY + 2, mfdW - 4, 30);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`GS ${Math.round(state.airspeedKts)}kt`, mfdX + 10, mapY + 22);
      ctx.fillText(`AGL ${Math.round(state.aglM * 3.28)}ft`, mfdX + 120, mapY + 22);
      ctx.fillText(`G ${state.gForce.toFixed(1)}`, mfdX + 258, mapY + 22);

      if (state.warnings.length > 0 || state.cautions.length > 0) {
        const msg = state.warnings[0] || state.cautions[0];
        ctx.fillStyle = state.warnings.length > 0 ? '#dc2626' : '#d97706';
        ctx.fillRect(mfdX + 24, mapY + mapH - 34, mfdW - 48, 26);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 15px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(msg, mapCx, mapY + mapH - 16);
      }
      ctx.restore();
    }

    // Bottom Full-Width Backlit Annunciator Strip
    ctx.fillStyle = '#090e16';
    ctx.fillRect(16, 434, 992, 62);
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    const badges: Array<[string, boolean, boolean?]> = [
      ['MASTER', controls.masterSwitch],
      ['AVIONICS', controls.avionicsSwitch && controls.masterSwitch],
      [state.engineCranking ? 'CRANKING' : 'ENGINE', state.engineRunning || state.engineCranking, state.engineCranking],
      ['PARK BRK', controls.parkingBrake, true],
      [`MIX ${Math.round(controls.mixture * 100)}%`, controls.mixture > 0.2]
    ];
    badges.forEach(([txt, on, isAmber], idx) => {
      const bx = 30 + idx * 196;
      ctx.fillStyle = on ? (isAmber ? '#92400e' : '#065f46') : '#1e293b';
      ctx.fillRect(bx, 446, 182, 38);
      ctx.strokeStyle = on ? (isAmber ? '#f59e0b' : '#22c55e') : '#334155';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(bx, 446, 182, 38);
      ctx.fillStyle = on ? '#ffffff' : '#64748b';
      ctx.fillText(txt, bx + 91, 471);
    });

    this.panelTexture.needsUpdate = true;
  }

  // ==================== FIGHTER JET HOLOGRAPHIC HUD, MFDs & UFC ====================

  private drawFighterHud(state: FlightState, controls: ControlInputs, avionics: boolean): void {
    if (!this.hudCtx || !this.hudCanvas || !this.hudTexture) return;
    const ctx = this.hudCtx;
    const W = this.hudCanvas.width;
    const H = this.hudCanvas.height;
    ctx.clearRect(0, 0, W, H);

    if (!avionics) {
      this.hudTexture.needsUpdate = true;
      return;
    }

    const green = '#22ff88';
    ctx.strokeStyle = green;
    ctx.fillStyle = green;
    ctx.lineWidth = 2.3;
    ctx.font = 'bold 18px monospace';

    const cx = W / 2;
    const cy = H / 2;

    // Rotating pitch ladder
    ctx.save();
    ctx.beginPath();
    ctx.rect(96, 78, W - 192, H - 156);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(THREE.MathUtils.degToRad(-state.rollDeg));

    const pxPerDeg = 6.2;
    for (let deg = -60; deg <= 60; deg += 10) {
      const py = (state.pitchDeg - deg) * pxPerDeg;
      if (Math.abs(py) > 220) continue;
      if (deg === 0) {
        ctx.beginPath();
        ctx.moveTo(-118, py);
        ctx.lineTo(-28, py);
        ctx.moveTo(28, py);
        ctx.lineTo(118, py);
        ctx.stroke();
      } else {
        if (deg < 0) ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(-64, py);
        ctx.lineTo(-24, py);
        ctx.lineTo(-24, py + (deg > 0 ? 8 : -8));
        ctx.moveTo(64, py);
        ctx.lineTo(24, py);
        ctx.lineTo(24, py + (deg > 0 ? 8 : -8));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '13px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(String(deg), -70, py + 4);
      }
    }
    ctx.restore();

    // Fixed aircraft bore-sight waterline (-v-)
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy);
    ctx.lineTo(cx - 6, cy);
    ctx.lineTo(cx, cy + 7);
    ctx.lineTo(cx + 6, cy);
    ctx.lineTo(cx + 18, cy);
    ctx.stroke();

    // Flight path marker (velocity vector) + AoA E-bracket
    const fpY = THREE.MathUtils.clamp(cy + state.aoaDeg * 4.0, 118, H - 118);
    const fpX = THREE.MathUtils.clamp(cx + state.slipDeg * 4.0, 128, W - 128);
    ctx.beginPath();
    ctx.arc(fpX, fpY, 9, 0, Math.PI * 2);
    ctx.moveTo(fpX - 24, fpY);
    ctx.lineTo(fpX - 9, fpY);
    ctx.moveTo(fpX + 9, fpY);
    ctx.lineTo(fpX + 24, fpY);
    ctx.moveTo(fpX, fpY - 9);
    ctx.lineTo(fpX, fpY - 19);
    ctx.stroke();

    // Scrolling top heading tape
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - 115, 16, 230, 48);
    ctx.clip();
    const pxPerHdgDeg = 5.5;
    const baseHdg = Math.floor(state.headingDeg / 10) * 10;
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    for (let d = baseHdg - 30; d <= baseHdg + 30; d += 10) {
      const tx = cx + (d - state.headingDeg) * pxPerHdgDeg;
      const normD = ((d % 360) + 360) % 360;
      ctx.beginPath();
      ctx.moveTo(tx, 48);
      ctx.lineTo(tx, 60);
      ctx.stroke();
      const lbl =
        normD === 0 ? 'N' : normD === 90 ? 'E' : normD === 180 ? 'S' : normD === 270 ? 'W' : String(normD / 10).padStart(2, '0');
      ctx.fillText(lbl, tx, 42);
    }
    ctx.restore();
    // Current heading caret
    ctx.beginPath();
    ctx.moveTo(cx, 62);
    ctx.lineTo(cx - 6, 71);
    ctx.lineTo(cx + 6, 71);
    ctx.closePath();
    ctx.fill();

    // Speed box (left) + Mach / G / AoA
    ctx.strokeRect(12, cy - 22, 82, 44);
    ctx.font = 'bold 21px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(state.airspeedKts)}`, 86, cy + 7);
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`M ${state.mach.toFixed(2)}`, 88, cy + 46);
    ctx.fillText(`G ${state.gForce.toFixed(1)}`, 88, cy + 68);
    ctx.fillText(`α ${state.aoaDeg.toFixed(1)}°`, 88, cy + 90);

    // Altitude box (right) + AGL & VSI
    ctx.font = 'bold 21px monospace';
    ctx.strokeRect(W - 102, cy - 22, 90, 44);
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(state.altitudeFt)}`, W - 96, cy + 7);
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`R ${Math.round(state.aglM * 3.28)}`, W - 100, cy + 46);
    ctx.fillText(`V ${Math.round(state.verticalSpeedFpm / 100)}`, W - 100, cy + 68);

    // Bottom status flags
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    const flags: string[] = [];
    if (state.afterburnerActive) flags.push('A/B LIT');
    if (controls.gearDown) flags.push('GEAR');
    if (controls.flaps > 0) flags.push(`FLAP ${controls.flaps}`);
    if (controls.airbrake) flags.push('SPD BRK');
    ctx.fillText(flags.join('  '), cx, H - 54);

    if (state.warnings.length > 0) {
      ctx.fillStyle = '#ff4444';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(state.warnings[0], cx, H - 18);
    }

    this.hudTexture.needsUpdate = true;
  }

  private drawFighterMfdLeft(state: FlightState, controls: ControlInputs, avionics: boolean): void {
    if (!this.mfdLeftCtx || !this.mfdLeftTexture) return;
    const ctx = this.mfdLeftCtx;
    ctx.fillStyle = '#040a08';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 500);

    if (!avionics) {
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('LEFT DDI OFFLINE', 256, 260);
      this.mfdLeftTexture.needsUpdate = true;
      return;
    }

    // Outer HSI compass ring around tactical Attitude Indicator
    ctx.save();
    ctx.translate(256, 205);
    ctx.rotate(THREE.MathUtils.degToRad(-state.headingDeg));
    ctx.strokeStyle = 'rgba(34, 255, 136, 0.4)';
    ctx.lineWidth = 2;
    for (let d = 0; d < 360; d += 15) {
      const a = THREE.MathUtils.degToRad(d - 90);
      const inner = d % 30 === 0 ? 152 : 160;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * 168, Math.sin(a) * 168);
      ctx.stroke();
    }
    ctx.restore();

    this.drawAttitudeGauge(ctx, 256, 205, 136, state.pitchDeg, state.rollDeg, true);
    ctx.fillStyle = '#22ff88';
    ctx.font = 'bold 21px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`PITCH ${state.pitchDeg.toFixed(1)}°   BANK ${state.rollDeg.toFixed(1)}°`, 256, 405);
    ctx.fillText(`VSI ${Math.round(state.verticalSpeedFpm)} FPM   TRIM ${Math.round(controls.trim * 100)}%`, 256, 442);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`HDG ${Math.round(state.headingDeg).toString().padStart(3, '0')}° · MACH ${state.mach.toFixed(2)}`, 256, 478);

    this.mfdLeftTexture.needsUpdate = true;
  }

  private drawFighterMfdRight(state: FlightState, controls: ControlInputs, powered: boolean): void {
    if (!this.mfdRightCtx || !this.mfdRightTexture) return;
    const ctx = this.mfdRightCtx;
    ctx.fillStyle = '#040a08';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 500);

    if (!powered) {
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ENG DDI OFFLINE', 256, 260);
      this.mfdRightTexture.needsUpdate = true;
      return;
    }

    ctx.fillStyle = '#22ff88';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('F404-GE-402 TWIN TURBOFAN', 256, 44);

    const n1 = Math.round(state.engineRpmNorm * 100);
    const egt = state.engineRunning
      ? Math.round(420 + state.engineRpmNorm * 480)
      : state.engineCranking
      ? Math.round(45 + state.engineRpmNorm * 900)
      : 45;
    const barColor = state.afterburnerActive ? '#f97316' : '#22ff88';
    this.drawMiniBarGauge(ctx, 32, 66, 214, 68, 'L-ENG N1', `${n1}%`, Math.min(1, state.engineRpmNorm / 1.2), barColor);
    this.drawMiniBarGauge(ctx, 266, 66, 214, 68, 'R-ENG N1', `${n1}%`, Math.min(1, state.engineRpmNorm / 1.2), barColor);
    this.drawMiniBarGauge(ctx, 32, 150, 448, 66, 'EGT CORE TEMP', `${egt} °C`, egt / 1050, egt > 880 ? '#ef4444' : '#38bdf8');
    this.drawMiniBarGauge(ctx, 32, 232, 448, 66, 'INTERNAL FUEL', `${state.fuelPct.toFixed(1)}%`, state.fuelPct / 100, '#38bdf8');

    // Crisp 2x2 configuration status tiles
    const tiles: Array<[string, string, boolean, string]> = [
      ['GEAR', controls.gearDown ? 'DOWN' : 'UP', controls.gearDown, '#22ff88'],
      ['FLAPS', controls.flaps === 0 ? 'AUTO' : `NOTCH ${controls.flaps}`, controls.flaps > 0, '#38bdf8'],
      ['SPD BRK', controls.airbrake ? 'OUT' : 'IN', controls.airbrake, '#f59e0b'],
      ['AFTERBURNER', state.afterburnerActive ? 'LIT!' : 'STBY', state.afterburnerActive, '#f97316']
    ];
    tiles.forEach(([lbl, val, active, col], i) => {
      const tx = 32 + (i % 2) * 230;
      const ty = 324 + Math.floor(i / 2) * 84;
      ctx.fillStyle = active ? 'rgba(16, 185, 129, 0.14)' : '#091118';
      ctx.strokeStyle = active ? col : '#334155';
      ctx.lineWidth = 2.5;
      ctx.fillRect(tx, ty, 218, 70);
      ctx.strokeRect(tx, ty, 218, 70);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, tx + 109, ty + 24);
      ctx.fillStyle = active ? col : '#64748b';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(val, tx + 109, ty + 54);
    });

    this.mfdRightTexture.needsUpdate = true;
  }

  private drawFighterUfc(state: FlightState, controls: ControlInputs, powered: boolean): void {
    const ctx = this.panelCtx;
    const W = this.panelCanvas.width;
    const H = this.panelCanvas.height;

    ctx.fillStyle = '#060c10';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, W - 6, H - 6);

    // Bold 2x2 backlit fighter annunciator grid (super readable in VR & desktop!)
    const engLabel = state.engineRunning ? 'ENG RUN' : state.engineCranking ? 'ENG CRANK' : 'ENG OFF';
    const engOn = state.engineRunning || state.engineCranking;
    const engColor = state.engineRunning ? '#22ff88' : '#f59e0b';
    const cells: Array<[string, boolean, string]> = [
      [`BATT ${controls.masterSwitch ? 'ON' : 'OFF'}`, controls.masterSwitch, '#22ff88'],
      [`AVION ${controls.avionicsSwitch && powered ? 'ON' : 'OFF'}`, controls.avionicsSwitch && powered, '#38bdf8'],
      [engLabel, engOn, engColor],
      [`BRK ${controls.parkingBrake ? 'SET' : 'REL'}`, controls.parkingBrake, '#f59e0b']
    ];
    cells.forEach(([txt, on, col], i) => {
      const cx = 14 + (i % 2) * 182;
      const cy = 16 + Math.floor(i / 2) * 94;
      ctx.fillStyle = on ? 'rgba(16, 185, 129, 0.16)' : '#0f172a';
      ctx.strokeStyle = on ? col : '#334155';
      ctx.lineWidth = 3;
      ctx.fillRect(cx, cy, 172, 82);
      ctx.strokeRect(cx, cy, 172, 82);
      ctx.fillStyle = on ? col : '#64748b';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, cx + 86, cy + 43);
    });

    this.panelTexture.needsUpdate = true;
  }

  private drawHeartOfGoldBridge(
    state: FlightState,
    controls: ControlInputs,
    powered: boolean,
    avionics: boolean
  ): void {
    const ctx = this.panelCtx;
    const W = this.panelCanvas.width;
    const H = this.panelCanvas.height;
    const t = this.hogClock;
    const overdrive = state.afterburnerActive;

    // Sleek dark-sapphire & brushed-gold holographic bridge display
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#091124');
    bg.addColorStop(1, '#04070f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Golden frame border
    ctx.strokeStyle = overdrive ? '#e879f9' : '#facc15';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    // Top banner: Friendly DON'T PANIC (or pulsing Improbability Factor in overdrive!)
    const bannerGrad = ctx.createLinearGradient(20, 0, W - 20, 0);
    if (overdrive) {
      bannerGrad.addColorStop(0, 'rgba(217,70,239,0.28)');
      bannerGrad.addColorStop(0.5, 'rgba(250,204,21,0.34)');
      bannerGrad.addColorStop(1, 'rgba(56,189,248,0.28)');
    } else {
      bannerGrad.addColorStop(0, 'rgba(250,204,21,0.08)');
      bannerGrad.addColorStop(0.5, 'rgba(250,204,21,0.22)');
      bannerGrad.addColorStop(1, 'rgba(250,204,21,0.08)');
    }
    ctx.fillStyle = bannerGrad;
    ctx.fillRect(18, 16, W - 36, 62);
    ctx.strokeStyle = overdrive ? '#f0abfc' : 'rgba(250,204,21,0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 16, W - 36, 62);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!powered) {
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 34px "Segoe UI", sans-serif';
      ctx.fillText('IMPROBABILITY FIELD STANDBY', W / 2, 47);
    } else if (overdrive) {
      const pulse = Math.sin(t * 9) > 0;
      ctx.fillStyle = pulse ? '#fef08a' : '#f0abfc';
      ctx.font = 'bold 32px "Segoe UI", sans-serif';
      ctx.fillText('IMPROBABILITY FACTOR: 2^276,709 : 1', W / 2, 47);
    } else {
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 40px "Segoe UI", sans-serif';
      ctx.fillText("DON'T PANIC", W / 2, 48);
    }

    // Left panel: Holographic Attitude Horizon & Heading Arc
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(24, 96, 260, 392, 16);
    ctx.fillStyle = '#070f1e';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56,189,248,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const cx = 154;
    const cy = 248;
    const hr = 104;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, hr, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-THREE.MathUtils.degToRad(powered ? state.rollDeg : 0));
    const py = powered ? state.pitchDeg * 2.2 : 0;
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(-160, -160 + py, 320, 160);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-160, py, 320, 160);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-140, py);
    ctx.lineTo(140, py);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1.5;
    for (const deg of [-30, -15, 15, 30]) {
      const ly = py - deg * 2.2;
      ctx.beginPath();
      ctx.moveTo(-28, ly);
      ctx.lineTo(28, ly);
      ctx.stroke();
    }
    ctx.restore();

    // Fixed gold wings reticle
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy);
    ctx.lineTo(cx - 12, cy);
    ctx.lineTo(cx, cy + 8);
    ctx.lineTo(cx + 12, cy);
    ctx.lineTo(cx + 46, cy);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`HDG ${String(Math.round((state.headingDeg + 360) % 360)).padStart(3, '0')}°`, cx, 405);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`PITCH ${state.pitchDeg.toFixed(0)}° · BANK ${state.rollDeg.toFixed(0)}°`, cx, 444);
    ctx.restore();

    // Center panel: Brownian Motion / Hot Cup of Tea Oscilloscope + Flight Telemetry
    ctx.fillStyle = '#070f1e';
    ctx.strokeStyle = 'rgba(250,204,21,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(304, 96, 400, 392, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 17px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('QUANTUM BROWNIAN TEA OSCILLOSCOPE', 504, 126);

    // Waveform box
    ctx.fillStyle = '#030812';
    ctx.fillRect(326, 142, 356, 134);
    ctx.strokeStyle = 'rgba(56,189,248,0.3)';
    ctx.lineWidth = 1;
    for (let gx = 326; gx <= 682; gx += 44) {
      ctx.beginPath();
      ctx.moveTo(gx, 142);
      ctx.lineTo(gx, 276);
      ctx.stroke();
    }
    ctx.strokeStyle = overdrive ? '#f0abfc' : avionics ? '#22d3ee' : '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const amp = powered ? (overdrive ? 48 : 16 + controls.throttle * 26) : 2;
    for (let i = 0; i <= 88; i++) {
      const fx = 326 + (i / 88) * 356;
      const u = i / 88;
      const wave =
        Math.sin(u * 14 + t * (overdrive ? 15 : 5)) * 0.55 +
        Math.sin(u * 31 - t * (overdrive ? 23 : 9)) * 0.30 +
        Math.cos(u * 7 + t * 3.1) * 0.15;
      const fy = 209 + wave * amp;
      if (i === 0) ctx.moveTo(fx, fy);
      else ctx.lineTo(fx, fy);
    }
    ctx.stroke();

    // Big Speed / Alt / VSI / Drive mode tiles
    const kmh = state.airspeedMps * 3.6;
    const driveMode = !powered
      ? 'FIELD OFF'
      : controls.airbrake || kmh < 8
      ? 'HOVER'
      : overdrive
      ? 'OVERDRIVE'
      : 'CRUISE';
    const driveCol = !powered
      ? '#ef4444'
      : driveMode === 'OVERDRIVE'
      ? '#f0abfc'
      : driveMode === 'HOVER'
      ? '#38bdf8'
      : '#facc15';
    const hogTiles: Array<[string, string, string]> = [
      ['SPEED', `${Math.round(kmh)} km/h`, '#f8fafc'],
      ['MACH', `${state.mach.toFixed(2)} M`, '#7dd3fc'],
      ['ALTITUDE', `${Math.round(state.altitudeM)} m`, '#fef08a'],
      ['DRIVE', driveMode, driveCol]
    ];
    hogTiles.forEach(([lbl, val, col], idx) => {
      const tx = 326 + (idx % 2) * 184;
      const ty = 296 + Math.floor(idx / 2) * 86;
      ctx.fillStyle = '#0c162b';
      ctx.strokeStyle = 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 2;
      ctx.fillRect(tx, ty, 172, 74);
      ctx.strokeRect(tx, ty, 172, 74);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, tx + 86, ty + 24);
      ctx.fillStyle = col;
      ctx.font = 'bold 23px monospace';
      ctx.fillText(val, tx + 86, ty + 52);
    });

    // Right panel: Marvin Co-Pilot Status + Towel + Answer 42
    ctx.fillStyle = '#070f1e';
    ctx.strokeStyle = 'rgba(16,185,129,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(724, 96, 276, 392, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MARVIN STATUS', 862, 130);

    const moods = [
      'BRAIN SIZE: PLANET',
      'DIODES: ACHING',
      'MOOD: GLOOMY',
      'WHY BOTHER?'
    ];
    const moodText = moods[Math.floor(t / 4.2) % moods.length];
    ctx.fillStyle = '#041216';
    ctx.fillRect(744, 152, 236, 56);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(744, 152, 236, 56);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(moodText, 862, 182);

    // Towel & 42 badges
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(744, 224, 236, 46);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('TOWEL: LOCATED ✓', 862, 248);

    ctx.fillStyle = '#1c1917';
    ctx.fillRect(744, 282, 236, 52);
    ctx.strokeStyle = '#facc15';
    ctx.strokeRect(744, 282, 236, 52);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 24px monospace';
    ctx.fillText('ANSWER: 42', 862, 309);

    // Status pills
    const pills: Array<[string, boolean, string]> = [
      [`DRIVE ${controls.masterSwitch ? 'ON' : 'OFF'}`, controls.masterSwitch, '#22c55e'],
      [`SUB-ETHA ${avionics ? 'ON' : 'OFF'}`, avionics, '#38bdf8'],
      [`DAMPENER ${controls.airbrake ? 'HOLD' : 'AUTO'}`, controls.airbrake, '#f59e0b']
    ];
    pills.forEach(([txt, on, col], i) => {
      const py2 = 352 + i * 42;
      ctx.fillStyle = on ? 'rgba(16,185,129,0.16)' : '#0f172a';
      ctx.strokeStyle = on ? col : '#334155';
      ctx.fillRect(744, py2, 236, 33);
      ctx.strokeRect(744, py2, 236, 33);
      ctx.fillStyle = on ? col : '#64748b';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(txt, 862, py2 + 17);
    });

    this.panelTexture.needsUpdate = true;
  }

  public dispose(): void {
    this.panelTexture.dispose();
    this.hudTexture?.dispose();
    this.mfdLeftTexture?.dispose();
    this.mfdRightTexture?.dispose();
  }
}
