export type HotasAxisRole = 'pitch' | 'roll' | 'yaw' | 'throttle' | 'lookX' | 'lookY';

export type HotasButtonAction =
  | 'waterDrop'
  | 'gear'
  | 'flapsDown'
  | 'flapsUp'
  | 'airbrake'
  | 'autopilot'
  | 'whale'
  | 'marvin'
  | 'centerView';

export interface AxisBinding {
  deviceKey: string;
  axisIndex: number;
  invert: boolean;
}

export interface ButtonBinding {
  deviceKey: string;
  buttonIndex: number;
}

export interface HotasConfig {
  deadzone: number;
  enablePovHat: boolean;
  axes: Partial<Record<HotasAxisRole, AxisBinding>>;
  buttons: Partial<Record<HotasButtonAction, ButtonBinding>>;
}

export interface HotasDeviceInfo {
  index: number;
  deviceKey: string;
  id: string;
  mapping: string;
  numAxes: number;
  numButtons: number;
  roleHint: 'throttle' | 'rudder' | 'stick' | 'gamepad';
}

export interface HotasFrameOutput {
  connected: boolean;
  deviceCount: number;
  primaryName: string;
  hasStickInput: boolean;
  pitch: number;
  roll: number;
  yaw: number;
  throttleValue: number | null;
  throttleRaw: number | null;
  throttleDelta: number;
  lookX: number;
  lookY: number;
  waterDropHeld: boolean;
  boostHeld: boolean;
  actionsTriggered: HotasButtonAction[];
}

export interface HotasLiveSnapshot {
  devices: HotasDeviceInfo[];
  config: HotasConfig;
  capturingAxis: HotasAxisRole | null;
  capturingButton: HotasButtonAction | null;
  axisValues: Record<HotasAxisRole, number | null>;
  buttonPressed: Record<HotasButtonAction, boolean>;
}

const STORAGE_KEY = 'fszoom_hotas_config_v1';

export const HOTAS_AXIS_ROLES: HotasAxisRole[] = [
  'pitch',
  'roll',
  'yaw',
  'throttle',
  'lookX',
  'lookY'
];

export const HOTAS_BUTTON_ACTIONS: HotasButtonAction[] = [
  'waterDrop',
  'gear',
  'flapsDown',
  'flapsUp',
  'airbrake',
  'autopilot',
  'whale',
  'marvin',
  'centerView'
];

interface ResolvedGamepad {
  gp: Gamepad;
  info: HotasDeviceInfo;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function defaultConfig(): HotasConfig {
  return {
    deadzone: 0.06,
    enablePovHat: true,
    axes: {},
    buttons: {}
  };
}

function classifyRole(gp: Gamepad): HotasDeviceInfo['roleHint'] {
  if (gp.mapping === 'standard') return 'gamepad';
  const id = gp.id.toLowerCase();
  if (/rudder|pedal|crosswind|\btpr\b|t-rudder/.test(id)) return 'rudder';
  if (
    /throttle|twcs|stecs|bravo|omni|warthog.*thr|x56.*thr|x52.*thr/.test(id) &&
    !/stick|joystick/.test(id)
  ) {
    return 'throttle';
  }
  return 'stick';
}

function shortenGamepadName(id: string): string {
  const cleaned = id.replace(/\s*\([^)]*(?:vendor|product)[^)]*\)/gi, '').trim();
  if (cleaned.length <= 36) return cleaned || 'Gamepad';
  return cleaned.slice(0, 34).trim() + '…';
}

export class HotasManager {
  private config: HotasConfig;
  private knownDeviceKeys = new Set<string>();
  private prevButtonStates = new Map<string, boolean[]>();
  private throttleLatchKey: string | null = null;
  private lastThrottleRaw: number | null = null;
  private throttleLatched = false;
  private hasAutoDetectedOnce = false;

  // Interactive bind capture state
  private capturingAxis: HotasAxisRole | null = null;
  private capturingButton: HotasButtonAction | null = null;
  private captureAxisSnapshot = new Map<string, number[]>();
  private captureButtonSnapshot = new Map<string, boolean[]>();

  // Optional connect/disconnect callback for UI badges & toasts
  public onConnectionChange?: (devices: HotasDeviceInfo[], added?: HotasDeviceInfo) => void;
  public onConfigChange?: () => void;

  private lastUiAxisValues: Record<HotasAxisRole, number | null> = {
    pitch: null,
    roll: null,
    yaw: null,
    throttle: null,
    lookX: null,
    lookY: null
  };
  private lastUiButtonPressed: Record<HotasButtonAction, boolean> = {
    waterDrop: false,
    gear: false,
    flapsDown: false,
    flapsUp: false,
    airbrake: false,
    autopilot: false,
    whale: false,
    marvin: false,
    centerView: false
  };
  private lastDevices: HotasDeviceInfo[] = [];

  private readonly handleConnected = (e: GamepadEvent): void => {
    const resolved = this.getResolvedGamepads();
    const addedInfo = resolved.find((r) => r.gp.index === e.gamepad.index)?.info;
    this.lastDevices = resolved.map((r) => r.info);
    if (addedInfo && !this.knownDeviceKeys.has(addedInfo.deviceKey)) {
      this.knownDeviceKeys.add(addedInfo.deviceKey);
      this.autoDetectMappings(false, resolved);
    }
    this.onConnectionChange?.(this.lastDevices, addedInfo);
  };

  private readonly handleDisconnected = (): void => {
    const resolved = this.getResolvedGamepads();
    this.lastDevices = resolved.map((r) => r.info);
    this.onConnectionChange?.(this.lastDevices);
  };

  constructor() {
    this.config = this.loadConfig();
    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', this.handleConnected);
      window.addEventListener('gamepaddisconnected', this.handleDisconnected);
    }
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', this.handleConnected);
      window.removeEventListener('gamepaddisconnected', this.handleDisconnected);
    }
  }

  private loadConfig(): HotasConfig {
    try {
      if (typeof localStorage === 'undefined') return defaultConfig();
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultConfig();
      const parsed = JSON.parse(raw) as Partial<HotasConfig>;
      return {
        deadzone: clamp(typeof parsed.deadzone === 'number' ? parsed.deadzone : 0.06, 0, 0.25),
        enablePovHat: typeof parsed.enablePovHat === 'boolean' ? parsed.enablePovHat : true,
        axes: parsed.axes && typeof parsed.axes === 'object' ? { ...parsed.axes } : {},
        buttons: parsed.buttons && typeof parsed.buttons === 'object' ? { ...parsed.buttons } : {}
      };
    } catch {
      return defaultConfig();
    }
  }

  private saveConfig(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
      }
    } catch {
      // ignore storage quota errors
    }
    this.onConfigChange?.();
  }

  public getConfig(): HotasConfig {
    return this.config;
  }

  public getDevices(): HotasDeviceInfo[] {
    return this.lastDevices;
  }

  public resetThrottleLatch(): void {
    this.lastThrottleRaw = null;
    this.throttleLatched = false;
  }

  public setDeadzone(dz: number): void {
    this.config.deadzone = clamp(dz, 0, 0.25);
    this.saveConfig();
  }

  public setEnablePovHat(en: boolean): void {
    this.config.enablePovHat = en;
    this.saveConfig();
  }

  public setAxisInvert(role: HotasAxisRole, invert: boolean): void {
    const binding = this.config.axes[role];
    if (!binding) return;
    binding.invert = invert;
    this.saveConfig();
  }

  public clearAxis(role: HotasAxisRole): void {
    delete this.config.axes[role];
    if (role === 'throttle') {
      this.resetThrottleLatch();
    }
    this.saveConfig();
  }

  public clearButton(action: HotasButtonAction): void {
    delete this.config.buttons[action];
    this.saveConfig();
  }

  public startCaptureAxis(role: HotasAxisRole): void {
    this.capturingButton = null;
    this.capturingAxis = role;
    this.captureAxisSnapshot.clear();
    const resolved = this.getResolvedGamepads();
    for (const r of resolved) {
      this.captureAxisSnapshot.set(r.info.deviceKey, Array.from(r.gp.axes));
    }
  }

  public startCaptureButton(action: HotasButtonAction): void {
    this.capturingAxis = null;
    this.capturingButton = action;
    this.captureButtonSnapshot.clear();
    const resolved = this.getResolvedGamepads();
    for (const r of resolved) {
      this.captureButtonSnapshot.set(
        r.info.deviceKey,
        Array.from(r.gp.buttons, (b) => b.pressed)
      );
    }
  }

  public cancelCapture(): void {
    this.capturingAxis = null;
    this.capturingButton = null;
  }

  public isCapturing(): boolean {
    return this.capturingAxis !== null || this.capturingButton !== null;
  }

  public resetToAutoDetect(): void {
    this.cancelCapture();
    this.autoDetectMappings(true);
  }

  private getResolvedGamepads(): ResolvedGamepad[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    const raw = navigator.getGamepads();
    const seen = new Map<string, number>();
    const out: ResolvedGamepad[] = [];
    for (let i = 0; i < raw.length; i++) {
      const gp = raw[i];
      if (!gp || !gp.connected) continue;
      const baseKey = gp.id.trim() || `gamepad-${gp.index}`;
      const count = (seen.get(baseKey) ?? 0) + 1;
      seen.set(baseKey, count);
      const deviceKey = count > 1 ? `${baseKey} #${count}` : baseKey;
      out.push({
        gp,
        info: {
          index: gp.index,
          deviceKey,
          id: gp.id.trim() || `Controller ${gp.index + 1}`,
          mapping: gp.mapping || 'non-standard',
          numAxes: gp.axes.length,
          numButtons: gp.buttons.length,
          roleHint: classifyRole(gp)
        }
      });
    }
    return out;
  }

  public autoDetectMappings(force = false, preResolved?: ResolvedGamepad[]): void {
    const resolved = preResolved ?? this.getResolvedGamepads();
    if (!resolved.length) return;

    if (force) {
      this.config.axes = {};
      this.config.buttons = {};
      this.resetThrottleLatch();
    }

    const sticks = resolved.filter((r) => r.info.roleHint === 'stick');
    const throttles = resolved.filter((r) => r.info.roleHint === 'throttle');
    const rudders = resolved.filter((r) => r.info.roleHint === 'rudder');
    const gamepads = resolved.filter((r) => r.info.roleHint === 'gamepad');

    // 1. Dedicated Flight Stick
    const primaryStick = sticks[0];
    if (primaryStick) {
      const dk = primaryStick.info.deviceKey;
      const id = primaryStick.info.id.toLowerCase();
      const nAx = primaryStick.gp.axes.length;
      const nBtn = primaryStick.gp.buttons.length;

      if ((force || !this.config.axes.roll) && nAx > 0) {
        this.config.axes.roll = { deviceKey: dk, axisIndex: 0, invert: false };
      }
      if ((force || !this.config.axes.pitch) && nAx > 1) {
        this.config.axes.pitch = { deviceKey: dk, axisIndex: 1, invert: false };
      }

      if (/extreme 3d|16000/.test(id)) {
        if ((force || !this.config.axes.yaw) && nAx > 5) {
          this.config.axes.yaw = { deviceKey: dk, axisIndex: 5, invert: false };
        }
        if (force || !this.config.axes.throttle) {
          if (nAx > 6) {
            this.config.axes.throttle = { deviceKey: dk, axisIndex: 6, invert: true };
          } else if (nAx >= 3) {
            this.config.axes.throttle = { deviceKey: dk, axisIndex: 2, invert: true };
          }
        }
      } else if (/t\.?flight|hotas/.test(id)) {
        if ((force || !this.config.axes.throttle) && nAx > 2) {
          this.config.axes.throttle = { deviceKey: dk, axisIndex: 2, invert: true };
        }
        if (force || !this.config.axes.yaw) {
          if (nAx > 5) {
            this.config.axes.yaw = { deviceKey: dk, axisIndex: 5, invert: false };
          } else if (nAx > 3) {
            this.config.axes.yaw = { deviceKey: dk, axisIndex: 3, invert: false };
          }
        }
      } else {
        if (nAx >= 4) {
          if (force || !this.config.axes.throttle) {
            this.config.axes.throttle = { deviceKey: dk, axisIndex: 2, invert: true };
          }
          if (force || !this.config.axes.yaw) {
            this.config.axes.yaw = { deviceKey: dk, axisIndex: 3, invert: false };
          }
        } else if (nAx === 3 && (force || !this.config.axes.throttle)) {
          this.config.axes.throttle = { deviceKey: dk, axisIndex: 2, invert: true };
        }
      }

      const defaultStickBtns: Array<[HotasButtonAction, number]> = [
        ['waterDrop', 0],
        ['airbrake', 1],
        ['flapsDown', 2],
        ['gear', 3],
        ['autopilot', 4],
        ['whale', 5],
        ['marvin', 6],
        ['flapsUp', 7],
        ['centerView', 8]
      ];
      for (const [act, idx] of defaultStickBtns) {
        if ((force || !this.config.buttons[act]) && idx < nBtn) {
          this.config.buttons[act] = { deviceKey: dk, buttonIndex: idx };
        }
      }
    }

    // 2. Dedicated Throttle (overrides stick's mini-slider throttle!)
    const primaryThr = throttles[0];
    if (primaryThr) {
      const dk = primaryThr.info.deviceKey;
      const id = primaryThr.info.id.toLowerCase();
      const nAx = primaryThr.gp.axes.length;
      const existingThr = this.config.axes.throttle;
      const onOtherDevice = existingThr && existingThr.deviceKey !== dk;
      if (force || !existingThr || onOtherDevice) {
        const axIdx = /twcs|warthog/.test(id) && nAx > 2 ? 2 : 0;
        if (nAx > axIdx) {
          this.config.axes.throttle = { deviceKey: dk, axisIndex: axIdx, invert: true };
          this.resetThrottleLatch();
        }
      }
    }

    // 3. Dedicated Rudder Pedals (overrides stick twist!)
    const primaryRudder = rudders[0];
    if (primaryRudder) {
      const dk = primaryRudder.info.deviceKey;
      const nAx = primaryRudder.gp.axes.length;
      const existingYaw = this.config.axes.yaw;
      const onOtherDevice = existingYaw && existingYaw.deviceKey !== dk;
      if (force || !existingYaw || onOtherDevice) {
        const axIdx = nAx > 2 ? 2 : 0;
        if (nAx > axIdx) {
          this.config.axes.yaw = { deviceKey: dk, axisIndex: axIdx, invert: false };
        }
      }
    }

    // 4. Standard Gamepad (Xbox / PS / generic) when no flight stick is connected
    if (!primaryStick && gamepads.length > 0) {
      const pad = gamepads[0];
      const dk = pad.info.deviceKey;
      const nAx = pad.gp.axes.length;
      const nBtn = pad.gp.buttons.length;

      if ((force || !this.config.axes.roll) && nAx > 0) {
        this.config.axes.roll = { deviceKey: dk, axisIndex: 0, invert: false };
      }
      if ((force || !this.config.axes.pitch) && nAx > 1) {
        this.config.axes.pitch = { deviceKey: dk, axisIndex: 1, invert: false };
      }
      if ((force || !this.config.axes.lookX) && nAx > 2) {
        this.config.axes.lookX = { deviceKey: dk, axisIndex: 2, invert: false };
      }
      if ((force || !this.config.axes.lookY) && nAx > 3) {
        this.config.axes.lookY = { deviceKey: dk, axisIndex: 3, invert: false };
      }

      const defaultPadBtns: Array<[HotasButtonAction, number]> = [
        ['waterDrop', 0],
        ['airbrake', 1],
        ['flapsDown', 2],
        ['gear', 3],
        ['autopilot', 8],
        ['whale', 9],
        ['marvin', 10],
        ['centerView', 11]
      ];
      for (const [act, idx] of defaultPadBtns) {
        if ((force || !this.config.buttons[act]) && idx < nBtn) {
          this.config.buttons[act] = { deviceKey: dk, buttonIndex: idx };
        }
      }
    }

    this.hasAutoDetectedOnce = true;
    this.saveConfig();
  }

  private applyDeadzone(val: number): number {
    const dz = this.config.deadzone;
    const abs = Math.abs(val);
    if (abs <= dz) return 0;
    return Math.sign(val) * ((abs - dz) / Math.max(0.001, 1 - dz));
  }

  private readAxisRaw(
    byKey: Map<string, ResolvedGamepad>,
    binding: AxisBinding | undefined
  ): number | null {
    if (!binding) return null;
    const r = byKey.get(binding.deviceKey);
    if (!r) return null;
    const v = r.gp.axes[binding.axisIndex];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    return binding.invert ? -v : v;
  }

  private readButtonPressed(
    byKey: Map<string, ResolvedGamepad>,
    binding: ButtonBinding | undefined
  ): boolean {
    if (!binding) return false;
    const r = byKey.get(binding.deviceKey);
    if (!r) return false;
    return Boolean(r.gp.buttons[binding.buttonIndex]?.pressed);
  }

  public poll(): HotasFrameOutput {
    const resolved = this.getResolvedGamepads();
    const prevCount = this.lastDevices.length;
    this.lastDevices = resolved.map((r) => r.info);

    if (resolved.length === 0) {
      if (prevCount > 0) {
        this.onConnectionChange?.(this.lastDevices);
      }
      this.prevButtonStates.clear();
      for (const role of HOTAS_AXIS_ROLES) this.lastUiAxisValues[role] = null;
      for (const act of HOTAS_BUTTON_ACTIONS) this.lastUiButtonPressed[act] = false;
      return {
        connected: false,
        deviceCount: 0,
        primaryName: '',
        hasStickInput: false,
        pitch: 0,
        roll: 0,
        yaw: 0,
        throttleValue: null,
        throttleRaw: null,
        throttleDelta: 0,
        lookX: 0,
        lookY: 0,
        waterDropHeld: false,
        boostHeld: false,
        actionsTriggered: []
      };
    }

    // Track newly seen devices (Chrome/Edge often report gamepads only on first button/axis move!)
    let newlyAdded: HotasDeviceInfo | undefined;
    for (const r of resolved) {
      if (!this.knownDeviceKeys.has(r.info.deviceKey)) {
        this.knownDeviceKeys.add(r.info.deviceKey);
        newlyAdded = r.info;
      }
    }
    if (!this.hasAutoDetectedOnce || newlyAdded) {
      const hasAnyBinding =
        Object.keys(this.config.axes).length > 0 ||
        Object.keys(this.config.buttons).length > 0;
      if (!hasAnyBinding || newlyAdded) {
        this.autoDetectMappings(false, resolved);
      }
    }
    if (newlyAdded || prevCount !== resolved.length) {
      this.onConnectionChange?.(this.lastDevices, newlyAdded);
    }

    const byKey = new Map<string, ResolvedGamepad>();
    for (const r of resolved) byKey.set(r.info.deviceKey, r);

    // Handle active interactive capture
    if (this.capturingAxis !== null) {
      for (const r of resolved) {
        const snap = this.captureAxisSnapshot.get(r.info.deviceKey);
        for (let i = 0; i < r.gp.axes.length; i++) {
          const val = r.gp.axes[i];
          const base = snap && typeof snap[i] === 'number' ? snap[i] : 0;
          if (Number.isFinite(val) && Math.abs(val - base) > 0.35) {
            const role = this.capturingAxis;
            this.config.axes[role] = {
              deviceKey: r.info.deviceKey,
              axisIndex: i,
              invert: role === 'throttle'
            };
            if (role === 'throttle') this.resetThrottleLatch();
            this.capturingAxis = null;
            this.saveConfig();
            break;
          }
        }
        if (this.capturingAxis === null) break;
      }
    } else if (this.capturingButton !== null) {
      for (const r of resolved) {
        const snap = this.captureButtonSnapshot.get(r.info.deviceKey);
        for (let i = 0; i < r.gp.buttons.length; i++) {
          const pressed = Boolean(r.gp.buttons[i]?.pressed);
          const wasPressed = snap ? Boolean(snap[i]) : false;
          if (pressed && !wasPressed) {
            this.config.buttons[this.capturingButton] = {
              deviceKey: r.info.deviceKey,
              buttonIndex: i
            };
            this.capturingButton = null;
            this.saveConfig();
            break;
          }
        }
        if (this.capturingButton === null) break;
      }
    }

    // Read bound axes
    const pitchRaw = this.readAxisRaw(byKey, this.config.axes.pitch);
    const rollRaw = this.readAxisRaw(byKey, this.config.axes.roll);
    const yawRaw = this.readAxisRaw(byKey, this.config.axes.yaw);
    const thrAxisRaw = this.readAxisRaw(byKey, this.config.axes.throttle);
    const lookXRaw = this.readAxisRaw(byKey, this.config.axes.lookX);
    const lookYRaw = this.readAxisRaw(byKey, this.config.axes.lookY);

    const pitch = pitchRaw !== null ? clamp(this.applyDeadzone(pitchRaw), -1, 1) : 0;
    const roll = rollRaw !== null ? clamp(this.applyDeadzone(rollRaw), -1, 1) : 0;
    let yaw = yawRaw !== null ? clamp(this.applyDeadzone(yawRaw), -1, 1) : 0;

    // Standard gamepad bumpers LB/RB yaw fallback when no yaw axis is bound
    const standardPad = resolved.find((r) => r.info.roleHint === 'gamepad');
    let throttleDelta = 0;
    if (standardPad) {
      if (yawRaw === null) {
        const lb = standardPad.gp.buttons[4]?.pressed ? 1 : 0;
        const rb = standardPad.gp.buttons[5]?.pressed ? 1 : 0;
        yaw = rb - lb;
      }
      if (thrAxisRaw === null) {
        const lt = standardPad.gp.buttons[6]?.value ?? 0;
        const rt = standardPad.gp.buttons[7]?.value ?? 0;
        throttleDelta = rt - lt;
      }
    }

    // Non-fighting throttle latch (only drives cockpit throttle once moved!)
    let throttleRaw: number | null = null;
    let throttleValue: number | null = null;
    const thrKey = this.config.axes.throttle
      ? `${this.config.axes.throttle.deviceKey}:${this.config.axes.throttle.axisIndex}:${this.config.axes.throttle.invert ? 1 : 0}`
      : null;
    if (thrKey !== this.throttleLatchKey) {
      this.throttleLatchKey = thrKey;
      this.resetThrottleLatch();
    }
    if (thrAxisRaw !== null) {
      throttleRaw = clamp((thrAxisRaw + 1) * 0.5, 0, 1);
      if (this.lastThrottleRaw === null) {
        this.lastThrottleRaw = throttleRaw;
        this.throttleLatched = false;
      } else {
        const moved = Math.abs(throttleRaw - this.lastThrottleRaw);
        if (!this.throttleLatched && moved > 0.025) {
          this.throttleLatched = true;
          this.lastThrottleRaw = throttleRaw;
          throttleValue = throttleRaw;
        } else if (this.throttleLatched && moved > 0.008) {
          this.lastThrottleRaw = throttleRaw;
          throttleValue = throttleRaw;
        }
      }
    }

    // Camera look (bound lookX/lookY + optional POV hat / D-pad)
    let lookX = lookXRaw !== null ? clamp(this.applyDeadzone(lookXRaw), -1, 1) : 0;
    let lookY = lookYRaw !== null ? clamp(this.applyDeadzone(lookYRaw), -1, 1) : 0;
    if (this.config.enablePovHat) {
      let hatX = 0;
      let hatY = 0;
      for (const r of resolved) {
        if (r.info.mapping !== 'standard' && r.gp.axes.length >= 10) {
          const rawHat = r.gp.axes[9];
          if (Number.isFinite(rawHat) && rawHat >= -1.02 && rawHat <= 1.02) {
            const angle = ((rawHat + 1) / 2) * (Math.PI * 1.75);
            hatX = Math.sin(angle);
            hatY = Math.cos(angle);
            break;
          }
        } else if (r.info.mapping === 'standard' && r.gp.buttons.length >= 16) {
          const up = r.gp.buttons[12]?.pressed ? 1 : 0;
          const down = r.gp.buttons[13]?.pressed ? 1 : 0;
          const left = r.gp.buttons[14]?.pressed ? 1 : 0;
          const right = r.gp.buttons[15]?.pressed ? 1 : 0;
          if (up || down || left || right) {
            hatX = right - left;
            hatY = up - down;
            break;
          }
        }
      }
      if (Math.abs(hatX) > 0.05) lookX = hatX;
      if (Math.abs(hatY) > 0.05) lookY = hatY;
    }

    // Button states & rising-edge actions
    const actionsTriggered: HotasButtonAction[] = [];
    let waterDropHeld = false;

    for (const action of HOTAS_BUTTON_ACTIONS) {
      const binding = this.config.buttons[action];
      const pressed = this.readButtonPressed(byKey, binding);
      this.lastUiButtonPressed[action] = pressed;

      if (action === 'waterDrop') {
        waterDropHeld = pressed;
      } else if (binding && pressed) {
        const prevKey = `${binding.deviceKey}`;
        const prevArr = this.prevButtonStates.get(prevKey);
        const wasPressed = prevArr ? Boolean(prevArr[binding.buttonIndex]) : false;
        if (!wasPressed) {
          actionsTriggered.push(action);
        }
      }
    }

    // Save previous button snapshots for next frame's edge detection
    const nextPrev = new Map<string, boolean[]>();
    for (const r of resolved) {
      nextPrev.set(
        r.info.deviceKey,
        Array.from(r.gp.buttons, (b) => b.pressed)
      );
    }
    this.prevButtonStates = nextPrev;

    // Cache live values for Setup modal UI
    this.lastUiAxisValues.pitch = pitchRaw !== null ? clamp(pitchRaw, -1, 1) : null;
    this.lastUiAxisValues.roll = rollRaw !== null ? clamp(rollRaw, -1, 1) : null;
    this.lastUiAxisValues.yaw = yawRaw !== null ? clamp(yawRaw, -1, 1) : null;
    this.lastUiAxisValues.throttle = throttleRaw;
    this.lastUiAxisValues.lookX = lookXRaw !== null ? clamp(lookXRaw, -1, 1) : (Math.abs(lookX) > 0.01 ? lookX : null);
    this.lastUiAxisValues.lookY = lookYRaw !== null ? clamp(lookYRaw, -1, 1) : (Math.abs(lookY) > 0.01 ? lookY : null);

    const primary = resolved.find((r) => r.info.roleHint === 'stick') ?? resolved[0];
    return {
      connected: true,
      deviceCount: resolved.length,
      primaryName: shortenGamepadName(primary.info.id),
      hasStickInput: Math.abs(pitch) > 0 || Math.abs(roll) > 0 || Math.abs(yaw) > 0,
      pitch,
      roll,
      yaw,
      throttleValue,
      throttleRaw,
      throttleDelta,
      lookX,
      lookY,
      waterDropHeld,
      boostHeld: waterDropHeld,
      actionsTriggered
    };
  }

  public getLiveUiSnapshot(): HotasLiveSnapshot {
    return {
      devices: [...this.lastDevices],
      config: this.config,
      capturingAxis: this.capturingAxis,
      capturingButton: this.capturingButton,
      axisValues: { ...this.lastUiAxisValues },
      buttonPressed: { ...this.lastUiButtonPressed }
    };
  }
}
