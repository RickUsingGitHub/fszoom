import * as THREE from 'three';
import { AircraftConfig, ControlInputs, FlightMode, FlightState, InteractiveControl, ScenicCamMode } from '../types';
import { ArmsOutInput, SupermanPose } from '../physics/FlightDynamics';
import { HotasButtonAction, HotasFrameOutput, HotasManager } from './HotasManager';

interface GrabSession {
  control: InteractiveControl;
  handIndex: number; // 0 = left VR, 1 = right VR, -1 = mouse
  startHandPos: THREE.Vector3;
  startHandQuat: THREE.Quaternion;
  startPanelPos?: THREE.Vector3;
  startValue: number;
  startValueInitialized: boolean;
  startMouseX: number;
  startMouseY: number;
}

export type DesktopCameraPreset = 'pilot' | 'left' | 'center' | 'right';

export class CockpitInteractor {
  public readonly xrRig = new THREE.Group();
  public readonly hotas = new HotasManager();
  public hotasUiPaused = false;
  public onHotasAction?: (action: HotasButtonAction) => void;
  public lastHotasOutput: HotasFrameOutput = {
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
  public hoveredControl: InteractiveControl | null = null;
  public activeStatusHint = '';

  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;

  private controllers: THREE.Group[] = [];
  private controllerGrips: THREE.Group[] = [];
  private controllerRays: THREE.Line[] = [];
  private handMeshes: THREE.Mesh[] = [];
  private handAuras: THREE.Mesh[] = [];
  private wingGuides: THREE.Mesh[] = [];
  private xrHands: THREE.Group[] = [];

  private interactiveControls: InteractiveControl[] = [];
  // Cached mesh lists & O(1) lookup map (zero per-frame .map() allocations!)
  private desktopControlMeshes: THREE.Object3D[] = [];
  private vrAllControlMeshes: THREE.Object3D[] = [];
  private vrPanelOnlyMeshes: THREE.Object3D[] = [];
  private meshToControl = new Map<THREE.Object3D, InteractiveControl>();

  private activeGrabs: Map<number, GrabSession> = new Map();
  private keysPressed = new Set<string>();
  // Dedicated one-shot key queue so quick key taps between animation frames are NEVER lost!
  private queuedOneShotKeys = new Set<string>();

  // Seated VR calibration state (locks pilot viewpoint comfortably into the plane's seat!)
  private seatEyeOffset = new THREE.Vector3(0, 0.4, 0.14);
  private seatHeightOffsetM = 0.06;
  private vrSeatCalibrated = false;
  private vrCalibHeadPos = new THREE.Vector3();
  private readonly vrLiveHeadLocal = new THREE.Vector3(0, 1.35, 0);
  private vrLiveHeadRelYaw = 0;
  private vrCalibYaw = 0;
  private recenterBtnWasDown = false;
  private paletteBtnWasDown = false;
  private supermanToggleBtnWasDown = false;
  private pureMapBtnWasDown = false;
  private exitVrBtnWasDown = false;
  private vrPaletteOpen = false;
  private vrPinPlantMode = false;
  private vrTriggerDown: [boolean, boolean] = [false, false];
  private vrPinHoverAccum = 0;
  private scenicCamMode: ScenicCamMode = 'cockpit';
  private scenicOrbitAngle = 0;
  private scenicSwayClock = 0;
  private lastHoveredId: string | null = null;
  private readonly _yAxis = new THREE.Vector3(0, 1, 0);
  private readonly _rawPos = new THREE.Vector3();
  private readonly _rawQuat = new THREE.Quaternion();
  private readonly _rawEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _rotPos = new THREE.Vector3();

  // Desktop mouse & smooth cockpit view presets
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private isFreeLooking = false;
  private lookYaw = 0;
  private lookPitch = 0;
  private targetLookYaw = 0;
  private targetLookPitch = 0;
  private targetRigOffset = new THREE.Vector3();
  private currentRigOffset = new THREE.Vector3();
  private mouseArmsPitch = 0;
  private mouseArmsRoll = 0;
  private vrPanelRoot: THREE.Object3D | null = null;
  private vrEyePosInRig = new THREE.Vector3(0, 1.2, 0);
  private vrLiveHeadYaw = 0;
  private vrPanelCustomHorizDist = 0.60;
  private vrPanelCustomUpOffset = 0.60;
  private readonly _headFwd = new THREE.Vector3();
  private onVrPanelShrinkToggle?: () => void;
  private onCameraPresetChanged?: (preset: DesktopCameraPreset) => void;
  private onSeatHeightDelta?: (deltaM: number) => void;
  private onToggleHideAircraft?: () => void;
  private onTogglePureMapView?: () => void;
  private onExitVrSession?: () => void;
  private onVrGuideNext?: () => void;
  private onVrGuideClose?: () => void;
  private onVrVoicePttStart?: () => void;
  private onVrVoicePttEnd?: () => void;
  private onTogglePlaceLabels?: () => void;
  private onVrFireDropStart?: () => void;
  private onVrFireDropEnd?: () => void;
  private onVrPathwaySpeedDelta?: (deltaKmh: number) => void;
  private onVrPathwayAglDelta?: (deltaM: number) => void;
  private onToggleVrPalette?: () => void;
  private onVrPaletteRaycast?: (
    raycaster: THREE.Raycaster,
    handIndex: number,
    triggerDown: boolean,
    triggerJustPressed: boolean
  ) => boolean;
  private onVrWristBadgeRaycast?: (raycaster: THREE.Raycaster) => boolean;
  private onVrTerrainPinTrigger?: (raycaster: THREE.Raycaster, handIndex: number) => boolean;
  private onVrTerrainPinHover?: (raycaster: THREE.Raycaster | null) => void;
  public onImprobabilityTrigger: (() => void) | null = null;
  public onMarvinInteract: (() => void) | null = null;
  private vrPathwaySpeedAccum = 0;
  private vrPathwayAglAccum = 0;
  private vrPathwaySpeedHapticAccum = 0;
  private vrPathwayAglHapticAccum = 0;
  private bushfireActive = false;
  private vrDropHand: number | null = null;
  private controllerHandedness: Array<'left' | 'right' | 'none'> = ['none', 'none'];
  private voicePttHand: number | null = null;
  private onPinRaycast?: (raycaster: THREE.Raycaster) => number;
  private onPinClick?: (index: number) => void;
  private onPinHover?: (index: number) => void;
  private leftDownX = 0;
  private leftDownY = 0;
  private leftDownPinIdx = -1;
  private lastHoveredPinIdx = -1;

  // Superman mode state
  private supermanPose: SupermanPose = 'hover';
  private supermanBoostHoldSec = 0;
  private desktopCruiseLocked = false;
  private desktopSupermanActive = false;
  private supermanActiveDesktop = false;
  private superTravelActive = false;
  private pathwayAutopilotActive = false;
  private hideAircraftDesktop = false;
  private mouseLeftDown = false;
  private mouseRightDown = false;
  private mouseMiddleDown = false;
  private pendingSteerYaw = 0;
  private pendingSteerPitch = 0;
  private lastBoostActive = false;
  private hapticPulseAccum = 0;

  // Reusable math objects
  private readonly _tempMatrix = new THREE.Matrix4();
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _v4 = new THREE.Vector3();
  private readonly _v5 = new THREE.Vector3();
  private readonly _aimDir = new THREE.Vector3(0, 0, -1);
  private readonly _aimDirWorld = new THREE.Vector3(0, 0, -1);
  private readonly _q1 = new THREE.Quaternion();
  private readonly _e1 = new THREE.Euler(0, 0, 0, 'YXZ');

  private onControlClickAudio?: (kind?: 'switch' | 'servo') => void;
  private currentMode: FlightMode = 'cockpit_forgiving';

  constructor(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    onControlClickAudio?: (kind?: 'switch' | 'servo') => void
  ) {
    this.renderer = renderer;
    this.camera = camera;
    this.domElement = domElement;
    this.onControlClickAudio = onControlClickAudio;

    this.xrRig.add(this.camera);
    this.setupVrControllers();
    this.setupDesktopListeners();
  }

  public setInteractiveControls(controls: InteractiveControl[]): void {
    this.interactiveControls = controls;
    this.desktopControlMeshes = [];
    this.vrAllControlMeshes = [];
    this.vrPanelOnlyMeshes = [];
    this.meshToControl.clear();

    for (const c of controls) {
      this.meshToControl.set(c.mesh, c);
      this.vrAllControlMeshes.push(c.mesh);
      const isVrPanel =
        c.id === 'vr_panel_drag' ||
        c.id === 'vr_panel_shrink' ||
        c.id === 'vr_seat_up' ||
        c.id === 'vr_seat_down' ||
        c.id === 'vr_guide_next' ||
        c.id === 'vr_guide_close';
      if (isVrPanel) {
        this.vrPanelOnlyMeshes.push(c.mesh);
      } else {
        this.desktopControlMeshes.push(c.mesh);
      }
    }

    this.activeGrabs.clear();
    this.hoveredControl = null;
    this.lastHoveredId = null;
  }

  public setVrPanelHooks(
    panelRoot: THREE.Object3D,
    onShrinkToggle: () => void,
    onCameraPresetChanged?: (preset: DesktopCameraPreset) => void,
    onSeatHeightDelta?: (deltaM: number) => void
  ): void {
    this.vrPanelRoot = panelRoot;
    this.onVrPanelShrinkToggle = onShrinkToggle;
    this.onCameraPresetChanged = onCameraPresetChanged;
    this.onSeatHeightDelta = onSeatHeightDelta;
  }

  public setSeatHeightOffset(offsetM: number): void {
    this.seatHeightOffsetM = THREE.MathUtils.clamp(offsetM, -0.18, 0.28);
  }

  public setToggleHideAircraftHook(fn: () => void): void {
    this.onToggleHideAircraft = fn;
  }

  public setVrActionHooks(hooks: {
    onToggleHideAircraft?: () => void;
    onTogglePureMapView?: () => void;
    onExitVrSession?: () => void;
    onVrGuideNext?: () => void;
    onVrGuideClose?: () => void;
    onVrVoicePttStart?: () => void;
    onVrVoicePttEnd?: () => void;
    onTogglePlaceLabels?: () => void;
    onVrFireDropStart?: () => void;
    onVrFireDropEnd?: () => void;
    onVrPathwaySpeedDelta?: (deltaKmh: number) => void;
    onVrPathwayAglDelta?: (deltaM: number) => void;
    onToggleVrPalette?: () => void;
    onVrPaletteRaycast?: (
      raycaster: THREE.Raycaster,
      handIndex: number,
      triggerDown: boolean,
      triggerJustPressed: boolean
    ) => boolean;
    onVrWristBadgeRaycast?: (raycaster: THREE.Raycaster) => boolean;
    onVrTerrainPinTrigger?: (raycaster: THREE.Raycaster, handIndex: number) => boolean;
    onVrTerrainPinHover?: (raycaster: THREE.Raycaster | null) => void;
  }): void {
    if (hooks.onToggleHideAircraft) this.onToggleHideAircraft = hooks.onToggleHideAircraft;
    if (hooks.onTogglePureMapView) this.onTogglePureMapView = hooks.onTogglePureMapView;
    if (hooks.onExitVrSession) this.onExitVrSession = hooks.onExitVrSession;
    if (hooks.onVrGuideNext) this.onVrGuideNext = hooks.onVrGuideNext;
    if (hooks.onVrGuideClose) this.onVrGuideClose = hooks.onVrGuideClose;
    if (hooks.onVrVoicePttStart) this.onVrVoicePttStart = hooks.onVrVoicePttStart;
    if (hooks.onVrVoicePttEnd) this.onVrVoicePttEnd = hooks.onVrVoicePttEnd;
    if (hooks.onTogglePlaceLabels) this.onTogglePlaceLabels = hooks.onTogglePlaceLabels;
    if (hooks.onVrFireDropStart) this.onVrFireDropStart = hooks.onVrFireDropStart;
    if (hooks.onVrFireDropEnd) this.onVrFireDropEnd = hooks.onVrFireDropEnd;
    if (hooks.onVrPathwaySpeedDelta) this.onVrPathwaySpeedDelta = hooks.onVrPathwaySpeedDelta;
    if (hooks.onVrPathwayAglDelta) this.onVrPathwayAglDelta = hooks.onVrPathwayAglDelta;
    if (hooks.onToggleVrPalette) this.onToggleVrPalette = hooks.onToggleVrPalette;
    if (hooks.onVrPaletteRaycast) this.onVrPaletteRaycast = hooks.onVrPaletteRaycast;
    if (hooks.onVrWristBadgeRaycast) this.onVrWristBadgeRaycast = hooks.onVrWristBadgeRaycast;
    if (hooks.onVrTerrainPinTrigger) this.onVrTerrainPinTrigger = hooks.onVrTerrainPinTrigger;
    if (hooks.onVrTerrainPinHover) this.onVrTerrainPinHover = hooks.onVrTerrainPinHover;
  }

  public setVrPaletteOpen(open: boolean): void {
    this.vrPaletteOpen = open;
    if (open) {
      this.onVrTerrainPinHover?.(null);
    }
  }

  public setVrPinPlantMode(active: boolean): void {
    this.vrPinPlantMode = active;
    if (!active) {
      this.onVrTerrainPinHover?.(null);
    }
  }

  public setScenicCamMode(mode: ScenicCamMode): void {
    if (this.scenicCamMode !== mode) {
      this.scenicCamMode = mode;
      if (mode === 'cockpit') {
        this.targetLookYaw = 0;
        this.targetLookPitch = this.currentMode === 'arms_out' ? -0.02 : -0.18;
      } else {
        this.targetLookYaw = 0;
        this.targetLookPitch = 0;
      }
    }
  }

  public getScenicCamMode(): ScenicCamMode {
    return this.scenicCamMode;
  }

  public getControllerByHand(hand: 'left' | 'right'): THREE.Group | null {
    const idx = this.controllerHandedness.indexOf(hand);
    if (idx >= 0 && this.controllers[idx]) return this.controllers[idx];
    return this.controllers[hand === 'left' ? 0 : 1] ?? null;
  }

  public getLeftControllerWorldPose(outPos: THREE.Vector3, outQuat: THREE.Quaternion): boolean {
    const ctrl = this.getControllerByHand('left');
    if (!ctrl || !this.renderer.xr.isPresenting) return false;
    ctrl.getWorldPosition(outPos);
    ctrl.getWorldQuaternion(outQuat);
    return outPos.lengthSq() > 0.0001;
  }

  public setBushfireActive(active: boolean): void {
    this.bushfireActive = active;
    if (!active && this.vrDropHand !== null) {
      this.vrDropHand = null;
      this.onVrFireDropEnd?.();
    }
  }

  public setPathwayAutopilotActive(active: boolean): void {
    this.pathwayAutopilotActive = active;
    if (!active) {
      this.vrPathwaySpeedAccum = 0;
      this.vrPathwayAglAccum = 0;
      this.vrPathwaySpeedHapticAccum = 0;
      this.vrPathwayAglHapticAccum = 0;
    }
  }

  public setLandmarkPinHooks(
    onRaycast: (raycaster: THREE.Raycaster) => number,
    onClick: (index: number) => void,
    onHover?: (index: number) => void
  ): void {
    this.onPinRaycast = onRaycast;
    this.onPinClick = onClick;
    this.onPinHover = onHover;
  }

  public getVrHeadRigPose(): {
    eyePos: THREE.Vector3;
    yaw: number;
    draggingPanel: boolean;
    panelHorizDist: number;
    panelUpOffset: number;
  } {
    let draggingPanel = false;
    for (const grab of this.activeGrabs.values()) {
      if (grab.control.kind === 'draggable_panel') {
        draggingPanel = true;
        break;
      }
    }
    return {
      eyePos: this.vrEyePosInRig,
      yaw: this.vrLiveHeadYaw,
      draggingPanel,
      panelHorizDist: this.vrPanelCustomHorizDist,
      panelUpOffset: this.vrPanelCustomUpOffset
    };
  }

  private raycastLandmarkPinFromCamera(): number {
    if (!this.onPinRaycast) return -1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    this.raycaster.far = 180000;
    return this.onPinRaycast(this.raycaster);
  }

  public setInitialSupermanPose(pose: SupermanPose): void {
    this.supermanPose = pose;
  }

  public onExitVr(): void {
    this.xrRig.rotation.set(0, 0, 0);
    this.scenicCamMode = 'cockpit';
    this.vrPaletteOpen = false;
    this.vrPinPlantMode = false;
    this.vrTriggerDown = [false, false];
    this.lookYaw = 0;
    this.targetLookYaw = 0;
    this.lookPitch = this.currentMode === 'arms_out' ? -0.02 : -0.22;
    this.targetLookPitch = this.lookPitch;
    this.vrSeatCalibrated = false;
    this.vrLiveHeadRelYaw = 0;
    this.vrLiveHeadYaw = 0;
    this.clearTransientInputs();
  }

  public setDesktopCameraPreset(preset: DesktopCameraPreset, aircraftId: string): void {
    this.scenicCamMode = 'cockpit';
    this.onCameraPresetChanged?.(preset);
    if (preset === 'pilot') {
      this.targetLookYaw = 0;
      this.targetLookPitch = -0.22;
      this.targetRigOffset.set(0, 0, 0.04);
    } else if (preset === 'left') {
      this.targetLookYaw = aircraftId === 'cessna172' ? 0.34 : 0.62;
      this.targetLookPitch = aircraftId === 'cessna172' ? -0.46 : -0.58;
      this.targetRigOffset.set(aircraftId === 'cessna172' ? 0.02 : 0.08, 0.04, 0.06);
    } else if (preset === 'center') {
      this.targetLookYaw = aircraftId === 'cessna172' ? -0.34 : 0;
      this.targetLookPitch = -0.55;
      this.targetRigOffset.set(aircraftId === 'cessna172' ? 0.14 : 0, 0.02, 0.06);
    } else if (preset === 'right') {
      this.targetLookYaw = aircraftId === 'cessna172' ? -0.58 : -0.62;
      this.targetLookPitch = aircraftId === 'cessna172' ? -0.42 : -0.56;
      this.targetRigOffset.set(aircraftId === 'cessna172' ? 0.18 : -0.06, 0.04, 0.06);
    }
  }

  public setSeatOffset(eyeOffset: [number, number, number], mode: FlightMode = 'cockpit_forgiving'): void {
    this.currentMode = mode;
    this.seatEyeOffset.set(eyeOffset[0], eyeOffset[1], eyeOffset[2]);
    this.xrRig.position.set(
      this.seatEyeOffset.x,
      this.seatEyeOffset.y + this.seatHeightOffsetM,
      this.seatEyeOffset.z
    );
    this.xrRig.rotation.set(0, 0, 0);
    this.vrSeatCalibrated = false;
    this.lookYaw = 0;
    this.targetLookYaw = 0;
    this.lookPitch = mode === 'arms_out' ? -0.02 : -0.22;
    this.targetLookPitch = this.lookPitch;
    this.targetRigOffset.set(0, 0, mode === 'arms_out' ? 0 : 0.04);
    this.currentRigOffset.copy(this.targetRigOffset);
    this.mouseArmsPitch = 0;
    this.mouseArmsRoll = 0;
    this.onCameraPresetChanged?.('pilot');
  }

  public requestSeatRecenter(): void {
    this.vrSeatCalibrated = false;
  }

  public updateSeatedVrPose(xrFrame?: XRFrame): boolean {
    if (!xrFrame || !this.renderer.xr.isPresenting) return false;
    const refSpace = this.renderer.xr.getReferenceSpace();
    if (!refSpace) return false;
    const pose = xrFrame.getViewerPose(refSpace);
    if (!pose) return false;

    const p = pose.transform.position;
    const o = pose.transform.orientation;
    this._rawPos.set(p.x, p.y, p.z);
    this._rawQuat.set(o.x, o.y, o.z, o.w);

    let justRecentered = false;
    if (!this.vrSeatCalibrated) {
      this._rawEuler.setFromQuaternion(this._rawQuat, 'YXZ');
      this.vrCalibYaw = this._rawEuler.y;
      this.vrCalibHeadPos.copy(this._rawPos);
      this.vrSeatCalibrated = true;
      justRecentered = true;
    }

    this._rotPos
      .copy(this._rawPos)
      .sub(this.vrCalibHeadPos)
      .applyAxisAngle(this._yAxis, -this.vrCalibYaw);

    if (this._rotPos.length() > 0.65) {
      this.vrCalibHeadPos.copy(this._rawPos);
      this._rotPos.set(0, 0, 0);
      justRecentered = true;
    }

    const clampedX = THREE.MathUtils.clamp(this._rotPos.x, -0.28, 0.28);
    const clampedY = THREE.MathUtils.clamp(this._rotPos.y, -0.20, 0.20);
    const clampedZ = THREE.MathUtils.clamp(this._rotPos.z, -0.28, 0.28);

    this._rawEuler.setFromQuaternion(this._rawQuat, 'YXZ');
    this.vrLiveHeadRelYaw = this._rawEuler.y - this.vrCalibYaw;

    this._rotPos.copy(this._rawPos).applyAxisAngle(this._yAxis, -this.vrCalibYaw);
    this.vrLiveHeadLocal.copy(this._rotPos);
    this.xrRig.rotation.set(0, -this.vrCalibYaw, 0);
    this.xrRig.position.set(
      this.seatEyeOffset.x + clampedX - this._rotPos.x,
      this.seatEyeOffset.y + this.seatHeightOffsetM + clampedY - this._rotPos.y,
      this.seatEyeOffset.z + clampedZ - this._rotPos.z
    );
    this.vrEyePosInRig.set(
      this.seatEyeOffset.x + clampedX,
      this.seatEyeOffset.y + this.seatHeightOffsetM + clampedY,
      this.seatEyeOffset.z + clampedZ
    );
    this._headFwd.set(0, 0, -1).applyQuaternion(this._rawQuat).applyAxisAngle(this._yAxis, -this.vrCalibYaw);
    if (Math.hypot(this._headFwd.x, this._headFwd.z) > 0.25) {
      this.vrLiveHeadYaw = Math.atan2(-this._headFwd.x, -this._headFwd.z);
    }
    // Sync live HMD eye pose onto camera so 3d-tiles-renderer streams FULL-DETAIL tiles
    // along the exact direction your head is looking (down, left, right, straight ahead)!
    this.camera.position.copy(this._rawPos);
    this.camera.quaternion.copy(this._rawQuat);
    this.xrRig.updateMatrixWorld(true);

    return justRecentered;
  }

  private pulseHaptics(handIndex: number, intensity = 0.35, durationMs = 24): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    let idx = 0;
    for (const src of session.inputSources) {
      if (idx === handIndex || handIndex < 0) {
        const gp = src.gamepad as
          | (Gamepad & { hapticActuators?: Array<{ pulse: (v: number, d: number) => void }> })
          | undefined;
        gp?.hapticActuators?.[0]?.pulse?.(intensity, durationMs);
      }
      idx++;
    }
  }

  public resetDesktopMouseArms(): void {
    this.mouseArmsPitch = 0;
    this.mouseArmsRoll = 0;
    this.desktopCruiseLocked = false;
    this.supermanPose = 'hover';
    this.supermanBoostHoldSec = 0;
    this.lastBoostActive = false;
  }

  public setHideAircraft(hidden: boolean): void {
    this.hideAircraftDesktop = hidden;
    if (!hidden && !this.renderer.xr.isPresenting && (this.camera.fov < 48 || this.camera.fov > 94)) {
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov, 48, 94);
      this.camera.updateProjectionMatrix();
    }
  }

  public resetDesktopLook(): void {
    this.lookYaw = 0;
    this.targetLookYaw = 0;
    this.lookPitch = 0;
    this.targetLookPitch = 0;
    this.pendingSteerYaw = 0;
    this.pendingSteerPitch = 0;
    this.supermanBoostHoldSec = 0;
    this.vrPathwaySpeedAccum = 0;
    this.vrPathwayAglAccum = 0;
    this.vrPathwaySpeedHapticAccum = 0;
    this.vrPathwayAglHapticAccum = 0;
    this.leftDownPinIdx = -1;
    if (this.lastHoveredPinIdx !== -1) {
      this.lastHoveredPinIdx = -1;
      this.onPinHover?.(-1);
    }
    this.domElement.style.cursor = '';
  }

  public clearTransientInputs(): void {
    this.keysPressed.clear();
    this.queuedOneShotKeys.clear();
    this.pendingActions.length = 0;
    this.activeGrabs.clear();
    this.isFreeLooking = false;
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.mouseMiddleDown = false;
    this.pendingSteerYaw = 0;
    this.pendingSteerPitch = 0;
    this.supermanBoostHoldSec = 0;
    this.vrPathwaySpeedAccum = 0;
    this.vrPathwayAglAccum = 0;
    this.vrPathwaySpeedHapticAccum = 0;
    this.vrPathwayAglHapticAccum = 0;
    this.leftDownPinIdx = -1;
    if (this.lastHoveredPinIdx !== -1) {
      this.lastHoveredPinIdx = -1;
      this.onPinHover?.(-1);
    }
    this.domElement.style.cursor = '';
  }

  private setupVrControllers(): void {
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1.6)
    ]);

    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const grip = this.renderer.xr.getControllerGrip(i);
      const hand = this.renderer.xr.getHand(i);

      const rayMat = new THREE.LineBasicMaterial({
        color: i === 0 ? 0x38bdf8 : 0x10b981,
        transparent: true,
        opacity: 0.65
      });
      const ray = new THREE.Line(rayGeo, rayMat);
      controller.add(ray);

      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 12, 12),
        new THREE.MeshStandardMaterial({
          color: i === 0 ? 0x38bdf8 : 0x10b981,
          emissive: i === 0 ? 0x0c4a6e : 0x064e3b,
          roughness: 0.3
        })
      );
      controller.add(orb);

      // Lightweight glowing thrust aura cone shown only in VR Superman mode
      const auraGeo = new THREE.ConeGeometry(0.042, 0.16, 10, 1, true);
      auraGeo.rotateX(Math.PI / 2);
      const aura = new THREE.Mesh(
        auraGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      );
      aura.position.set(0, 0, -0.04);
      aura.visible = false;
      controller.add(aura);

      const wingGuide = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.014, 0.20),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0x38bdf8 : 0x34d399,
          transparent: true,
          opacity: 0.30
        })
      );
      wingGuide.position.set(i === 0 ? -0.25 : 0.25, 0, 0);
      wingGuide.visible = false;
      controller.add(wingGuide);

      const handIndex = i;
      controller.addEventListener('connected', (ev: unknown) => {
        const handed = (ev as { data?: { handedness?: 'left' | 'right' | 'none' } })?.data?.handedness;
        this.controllerHandedness[handIndex] = handed === 'left' || handed === 'right' ? handed : 'none';
      });
      controller.addEventListener('disconnected', () => {
        this.controllerHandedness[handIndex] = 'none';
      });
      controller.addEventListener('selectstart', () => this.onVrGrabStart(handIndex));
      controller.addEventListener('selectend', () => this.onVrGrabEnd(handIndex));
      controller.addEventListener('squeezestart', () => this.onVrSqueezeStart(handIndex));
      controller.addEventListener('squeezeend', () => this.onVrSqueezeEnd(handIndex));

      this.xrRig.add(controller, grip, hand);
      this.controllers.push(controller);
      this.controllerGrips.push(grip);
      this.controllerRays.push(ray);
      this.handMeshes.push(orb);
      this.handAuras.push(aura);
      this.wingGuides.push(wingGuide);
      this.xrHands.push(hand);
    }
  }

  private setupDesktopListeners(): void {
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.altKey) {
        // Ignore OS screenshot / system hotkeys (e.g. Win+Shift+S, Cmd+Shift+4) so they never nudge throttle or pitch!
        for (const code of [
          'ShiftLeft',
          'ShiftRight',
          'ControlLeft',
          'ControlRight',
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'KeyR',
          'KeyF'
        ]) {
          this.keysPressed.delete(code);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (tag === 'INPUT') {
        const inputType = (target as HTMLInputElement).type;
        if (inputType !== 'range' && inputType !== 'checkbox' && inputType !== 'button') return;
      }
      if (
        e.ctrlKey &&
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'KeyR',
          'KeyF',
          'KeyQ',
          'KeyE',
          'Space',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight'
        ].includes(e.code)
      ) {
        // Prevent browser Find/Save/Select shortcuts from interrupting Ctrl+Shift Superman boost
        e.preventDefault();
      }
      this.keysPressed.add(e.code);
      if (!e.repeat) {
        this.queuedOneShotKeys.add(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keysPressed.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.clearTransientInputs();
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    this.domElement.addEventListener('auxclick', (e) => {
      if (e.button === 1 && (this.desktopSupermanActive || this.supermanActiveDesktop)) e.preventDefault();
    });

    this.domElement.addEventListener('pointerdown', (e) => {
      // Clear any focused toolbar button so Space / Enter never triggers Reset Flight mid-air
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        document.activeElement.blur();
      }
      if (e.button === 0) {
        this.leftDownX = e.clientX;
        this.leftDownY = e.clientY;
        this.updatePointerNdc(e);
        this.leftDownPinIdx = this.raycastLandmarkPinFromCamera();
      }
      if (this.supermanActiveDesktop && !this.superTravelActive) {
        if (this.pathwayAutopilotActive) {
          if (e.button === 2) {
            this.mouseRightDown = true;
            this.pendingSteerYaw += this.lookYaw;
            this.pendingSteerPitch += this.lookPitch;
            this.lookYaw = 0;
            this.targetLookYaw = 0;
            this.lookPitch = 0;
            this.targetLookPitch = 0;
            this.isFreeLooking = true;
            return;
          }
          if (e.button === 1) {
            e.preventDefault();
            this.mouseMiddleDown = true;
            this.pendingSteerYaw += this.lookYaw;
            this.pendingSteerPitch += this.lookPitch;
            this.lookYaw = 0;
            this.targetLookYaw = 0;
            this.lookPitch = 0;
            this.targetLookPitch = 0;
            this.isFreeLooking = true;
            return;
          }
          if (e.button === 0) {
            this.mouseLeftDown = true;
            this.isFreeLooking = true;
            return;
          }
        } else {
          if (e.button === 0) {
            this.mouseLeftDown = true;
            this.isFreeLooking = true;
            return;
          }
          if (e.button === 2) {
            this.mouseRightDown = true;
            this.isFreeLooking = true;
            return;
          }
          if (e.button === 1) {
            e.preventDefault();
            this.mouseMiddleDown = true;
            this.isFreeLooking = true;
            return;
          }
        }
      }
      if (e.button === 2) {
        this.isFreeLooking = true;
        return;
      }
      if (e.button !== 0) return;

      this.updatePointerNdc(e);
      const hit = this.raycastFromCamera();
      if (hit) {
        this.leftDownPinIdx = -1; // Cockpit controls take priority over distant 3D pins
        this.startGrab(hit, -1, new THREE.Vector3(), new THREE.Quaternion(), e.clientX, e.clientY);
      } else {
        this.isFreeLooking = true;
      }
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.renderer.xr.isPresenting) return;
        const superSight = this.desktopSupermanActive || this.hideAircraftDesktop;
        const minFov = superSight ? 10 : 48;
        const maxFov = superSight ? 105 : 94;
        const factor = Math.exp(THREE.MathUtils.clamp(e.deltaY, -240, 240) * 0.0012);
        this.camera.fov = THREE.MathUtils.clamp(this.camera.fov * factor, minFov, maxFov);
        this.camera.updateProjectionMatrix();
      },
      { passive: true }
    );

    window.addEventListener('pointermove', (e) => {
      this.updatePointerNdc(e);

      const applyDeadzone = (v: number, dz = 0.14) =>
        Math.abs(v) < dz ? 0 : ((Math.abs(v) - dz) / (1 - dz)) * Math.sign(v);
      this.mouseArmsRoll = THREE.MathUtils.clamp(applyDeadzone(this.pointerNdc.x) * 1.1, -1, 1);
      this.mouseArmsPitch = THREE.MathUtils.clamp(applyDeadzone(this.pointerNdc.y) * 1.0, -1, 1);

      const fovScale = THREE.MathUtils.clamp(
        Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) /
          Math.tan(THREE.MathUtils.degToRad(72 * 0.5)),
        0.12,
        1.35
      );
      const lookSens = 0.0042 * fovScale;

      const steeringSupermanMouse =
        this.supermanActiveDesktop &&
        !this.superTravelActive &&
        (!this.pathwayAutopilotActive || this.mouseRightDown || this.mouseMiddleDown);

      if (steeringSupermanMouse) {
        if (this.mouseLeftDown || this.mouseRightDown || this.mouseMiddleDown) {
          if (this.lastHoveredPinIdx !== -1) {
            this.lastHoveredPinIdx = -1;
            this.onPinHover?.(-1);
            this.domElement.style.cursor = '';
          }
          this.pendingSteerYaw -= e.movementX * lookSens;
          this.pendingSteerPitch -= e.movementY * lookSens;
        } else if (!this.renderer.xr.isPresenting) {
          const pinIdx = this.raycastLandmarkPinFromCamera();
          if (pinIdx !== this.lastHoveredPinIdx) {
            this.lastHoveredPinIdx = pinIdx;
            this.onPinHover?.(pinIdx);
            this.domElement.style.cursor = pinIdx >= 0 ? 'pointer' : '';
          }
        }
        return;
      }

      if (this.isFreeLooking && (e.buttons & 7) === 0) {
        this.isFreeLooking = false;
        this.mouseLeftDown = false;
        this.mouseRightDown = false;
        this.mouseMiddleDown = false;
      }

      if (this.isFreeLooking) {
        if (this.lastHoveredPinIdx !== -1) {
          this.lastHoveredPinIdx = -1;
          this.onPinHover?.(-1);
          this.domElement.style.cursor = '';
        }
        if (this.currentMode === 'arms_out' || this.hideAircraftDesktop || this.superTravelActive) {
          // Unlimited 360° yaw — no ±180° wall!
          this.targetLookYaw -= e.movementX * lookSens;
          this.targetLookPitch = THREE.MathUtils.clamp(this.targetLookPitch - e.movementY * lookSens, -1.48, 1.48);
        } else if (this.pathwayAutopilotActive) {
          // Extra-wide cockpit sightseeing free-look while Autopilot flies the pathway!
          this.targetLookYaw = THREE.MathUtils.clamp(this.targetLookYaw - e.movementX * lookSens, -2.35, 2.35);
          this.targetLookPitch = THREE.MathUtils.clamp(this.targetLookPitch - e.movementY * lookSens, -1.15, 1.05);
        } else {
          this.targetLookYaw = THREE.MathUtils.clamp(this.targetLookYaw - e.movementX * lookSens, -1.65, 1.65);
          this.targetLookPitch = THREE.MathUtils.clamp(this.targetLookPitch - e.movementY * lookSens, -1.05, 0.95);
        }
        this.lookYaw = this.targetLookYaw;
        this.lookPitch = this.targetLookPitch;
        return;
      }

      if (this.activeGrabs.has(-1) && (e.buttons & 1) === 0) {
        this.endGrab(-1);
      }

      const mouseGrab = this.activeGrabs.get(-1);
      if (mouseGrab) {
        mouseGrab.startHandPos.set(e.clientX, e.clientY, 0);
      } else if (!this.renderer.xr.isPresenting) {
        const pinIdx = this.raycastLandmarkPinFromCamera();
        if (pinIdx !== this.lastHoveredPinIdx) {
          this.lastHoveredPinIdx = pinIdx;
          this.onPinHover?.(pinIdx);
          this.domElement.style.cursor = pinIdx >= 0 ? 'pointer' : '';
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      let clickedPinIdx = -1;
      if (e.button === 0) {
        if (
          this.leftDownPinIdx >= 0 &&
          Math.hypot(e.clientX - this.leftDownX, e.clientY - this.leftDownY) < 6
        ) {
          clickedPinIdx = this.leftDownPinIdx;
        }
        this.leftDownPinIdx = -1;
      }

      if (e.button === 0 || (e.buttons & 1) === 0) this.mouseLeftDown = false;
      if (e.button === 2 || (e.buttons & 2) === 0) this.mouseRightDown = false;
      if (e.button === 1 || (e.buttons & 4) === 0) this.mouseMiddleDown = false;

      if (this.supermanActiveDesktop && !this.superTravelActive) {
        this.isFreeLooking = this.mouseLeftDown || this.mouseRightDown || this.mouseMiddleDown;
        this.endGrab(-1);
        if (clickedPinIdx >= 0) this.onPinClick?.(clickedPinIdx);
        return;
      }

      if (e.button === 2) {
        this.isFreeLooking = false;
      }
      if (e.button === 0) {
        if ((e.buttons & 2) === 0) {
          this.isFreeLooking = false;
        }
        this.endGrab(-1);
        if (clickedPinIdx >= 0) this.onPinClick?.(clickedPinIdx);
      }
    });

    window.addEventListener('pointercancel', () => {
      this.endGrab(-1);
      this.isFreeLooking = false;
      this.mouseLeftDown = false;
      this.mouseRightDown = false;
      this.mouseMiddleDown = false;
      this.leftDownPinIdx = -1;
    });
  }

  private updatePointerNdc(e: PointerEvent): void {
    const rect = this.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private isEffectivelyVisible(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  private raycastFromCamera(): InteractiveControl | null {
    // Only test visible cockpit controls on desktop — never hit hidden aircraft or VR panel!
    if (this.desktopControlMeshes.length === 0) return null;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    this.raycaster.far = 3.0;
    const hits = this.raycaster.intersectObjects(this.desktopControlMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      if (this.isEffectivelyVisible(hits[i].object)) {
        return this.meshToControl.get(hits[i].object) ?? null;
      }
    }
    return null;
  }

  private raycastOrProximityFromController(handIndex: number, vrPanelOnly = false): InteractiveControl | null {
    const ctrl = this.controllers[handIndex];
    const targetMeshes = vrPanelOnly ? this.vrPanelOnlyMeshes : this.vrAllControlMeshes;
    if (!ctrl || targetMeshes.length === 0) return null;

    // 1. Proximity check first (natural hands-on reach!)
    ctrl.getWorldPosition(this._v1);
    let nearest: InteractiveControl | null = null;
    let nearestDist = 0.20;
    for (let i = 0; i < targetMeshes.length; i++) {
      const m = targetMeshes[i];
      if (!this.isEffectivelyVisible(m)) continue;
      m.getWorldPosition(this._v2);
      const d = this._v1.distanceTo(this._v2);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = this.meshToControl.get(m) ?? null;
      }
    }
    if (nearest) return nearest;

    // 2. Raycast fallback for switches and floating VR panel
    this._tempMatrix.identity().extractRotation(ctrl.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this._tempMatrix);
    this.raycaster.far = 2.0;

    const hits = this.raycaster.intersectObjects(targetMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      if (this.isEffectivelyVisible(hits[i].object)) {
        return this.meshToControl.get(hits[i].object) ?? null;
      }
    }
    return null;
  }

  private onVrGrabStart(handIndex: number): void {
    if (handIndex === 0 || handIndex === 1) {
      this.vrTriggerDown[handIndex] = true;
    }
    const ctrl = this.controllers[handIndex];
    if (ctrl) {
      this._tempMatrix.identity().extractRotation(ctrl.matrixWorld);
      this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
      this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this._tempMatrix);

      // Priority 1: VR Laser Quick Palette (blocks cockpit/superman behind it!)
      if (this.vrPaletteOpen && this.onVrPaletteRaycast) {
        if (this.onVrPaletteRaycast(this.raycaster, handIndex, true, true)) {
          this.pulseHaptics(handIndex, 0.32, 18);
          return;
        }
      }

      // Priority 2: Wrist Launcher Badge on Left Controller
      if (!this.vrPaletteOpen && this.onVrWristBadgeRaycast) {
        if (this.onVrWristBadgeRaycast(this.raycaster)) {
          this.onToggleVrPalette?.();
          this.pulseHaptics(handIndex, 0.4, 24);
          return;
        }
      }

      // Priority 3: VR Laser Terrain Waypoint Planting mode
      if (!this.vrPaletteOpen && this.vrPinPlantMode && this.onVrTerrainPinTrigger) {
        if (this.onVrTerrainPinTrigger(this.raycaster, handIndex)) {
          this.pulseHaptics(handIndex, 0.5, 35);
          return;
        }
      }
    }

    const panelOnly = this.currentMode === 'arms_out';
    const hit = this.raycastOrProximityFromController(handIndex, panelOnly);
    if (!hit) {
      if (this.onPinRaycast && ctrl) {
        this._tempMatrix.identity().extractRotation(ctrl.matrixWorld);
        this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
        this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this._tempMatrix);
        this.raycaster.far = 180000;
        this.raycaster.camera = this.camera;
        const pinIdx = this.onPinRaycast(this.raycaster);
        if (pinIdx >= 0) {
          this.onPinClick?.(pinIdx);
          this.pulseHaptics(handIndex, 0.4, 24);
          return;
        }
      }
      if (this.bushfireActive) {
        let handed = this.controllerHandedness[handIndex];
        if (handed === 'none') {
          const xrSession = this.renderer.xr.getSession();
          if (xrSession) {
            let idx = 0;
            for (const src of xrSession.inputSources) {
              if (idx === handIndex) {
                if (src.handedness === 'left' || src.handedness === 'right') handed = src.handedness;
                break;
              }
              idx++;
            }
          }
        }
        if (this.currentMode !== 'arms_out' || handed === 'left') {
          this.vrDropHand = handIndex;
          this.pulseHaptics(handIndex, 0.5, 45);
          this.onVrFireDropStart?.();
        }
      }
      return;
    }
    this.startGrab(
      hit,
      handIndex,
      ctrl.position.clone(),
      ctrl.quaternion.clone(),
      0,
      0
    );
  }

  private onVrSqueezeStart(handIndex: number): void {
    // In Cockpit mode, let Grip still grab levers/controls if pointing right at one
    if (this.currentMode !== 'arms_out') {
      const hit = this.raycastOrProximityFromController(handIndex, false);
      if (hit) {
        const ctrl = this.controllers[handIndex];
        this.startGrab(hit, handIndex, ctrl.position.clone(), ctrl.quaternion.clone(), 0, 0);
        return;
      }
    }
    // Left Grip = Toggle Google-style Map Place Names | Right Grip = Push-To-Talk Voice Command!
    let handed = this.controllerHandedness[handIndex];
    if (handed === 'none') {
      const xrSession = this.renderer.xr.getSession();
      if (xrSession) {
        let idx = 0;
        for (const src of xrSession.inputSources) {
          if (idx === handIndex) {
            if (src.handedness === 'left' || src.handedness === 'right') {
              handed = src.handedness;
            }
            break;
          }
          idx++;
        }
      }
    }
    if (handed === 'left' && this.onTogglePlaceLabels) {
      this.pulseHaptics(handIndex, 0.35, 22);
      this.onTogglePlaceLabels();
      return;
    }
    this.voicePttHand = handIndex;
    this.pulseHaptics(handIndex, 0.36, 28);
    this.onVrVoicePttStart?.();
  }

  private onVrSqueezeEnd(handIndex: number): void {
    if (this.voicePttHand === handIndex) {
      this.voicePttHand = null;
      this.pulseHaptics(handIndex, 0.2, 18);
      this.onVrVoicePttEnd?.();
    }
    this.onVrGrabEnd(handIndex);
  }

  private onVrGrabEnd(handIndex: number): void {
    if (handIndex === 0 || handIndex === 1) {
      this.vrTriggerDown[handIndex] = false;
    }
    if (this.vrDropHand === handIndex) {
      this.vrDropHand = null;
      this.onVrFireDropEnd?.();
    }
    this.endGrab(handIndex);
  }

  private pendingActions: Array<{ control: InteractiveControl; phase: 'click' | 'release' }> = [];

  private startGrab(
    control: InteractiveControl,
    handIndex: number,
    handPos: THREE.Vector3,
    handQuat: THREE.Quaternion,
    mouseX: number,
    mouseY: number
  ): void {
    if (control.id === 'vr_panel_shrink') {
      this.onVrPanelShrinkToggle?.();
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.45, 24);
      return;
    }
    if (
      control.id === 'vr_seat_up' ||
      control.id === 'vr_seat_down' ||
      control.id === 'seat_up' ||
      control.id === 'seat_down'
    ) {
      const isUp = control.id === 'vr_seat_up' || control.id === 'seat_up';
      this.onSeatHeightDelta?.(isUp ? 0.03 : -0.03);
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.4, 22);
      return;
    }
    if (control.id === 'vr_guide_next') {
      this.onVrGuideNext?.();
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.45, 24);
      return;
    }
    if (control.id === 'vr_guide_close') {
      this.onVrGuideClose?.();
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.45, 24);
      return;
    }
    if (control.id === 'improbability_btn') {
      this.onImprobabilityTrigger?.();
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.72, 48);
      return;
    }
    if (control.id === 'marvin_copilot') {
      this.onMarvinInteract?.();
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.38, 28);
      return;
    }

    if (control.kind === 'toggle' || control.kind === 'detent') {
      this.pendingActions.push({ control, phase: 'click' });
      this.onControlClickAudio?.(control.id === 'flaps' || control.id === 'gear' ? 'servo' : 'switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.55, 32);
      return;
    }

    if (control.kind === 'momentary') {
      this.pendingActions.push({ control, phase: 'click' });
      this.onControlClickAudio?.('switch');
      if (handIndex >= 0) this.pulseHaptics(handIndex, 0.45, 28);
    } else if (handIndex >= 0) {
      this.pulseHaptics(handIndex, 0.25, 20);
    }

    this.activeGrabs.set(handIndex, {
      control,
      handIndex,
      startHandPos: handIndex < 0 ? new THREE.Vector3(mouseX, mouseY, 0) : handPos.clone(),
      startHandQuat: handQuat.clone(),
      startPanelPos:
        control.kind === 'draggable_panel' && this.vrPanelRoot
          ? this.vrPanelRoot.position.clone()
          : undefined,
      startValue: 0,
      startValueInitialized: false,
      startMouseX: mouseX,
      startMouseY: mouseY
    });
  }

  private endGrab(handIndex: number): void {
    const grab = this.activeGrabs.get(handIndex);
    if (grab && grab.control.kind === 'momentary') {
      this.pendingActions.push({ control: grab.control, phase: 'release' });
    }
    this.activeGrabs.delete(handIndex);
  }

  public consumeOneShotKey(code: string): boolean {
    if (this.queuedOneShotKeys.has(code)) {
      this.queuedOneShotKeys.delete(code);
      return true;
    }
    return false;
  }

  public isKeyHeld(code: string): boolean {
    return this.keysPressed.has(code);
  }

  public updateDesktopLookOnly(dt: number): void {
    if (this.renderer.xr.isPresenting) return;
    this.superTravelActive = true;
    if (this.consumeOneShotKey('Digit0') || this.consumeOneShotKey('Numpad0')) {
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
    }
    const camLerp = 1 - Math.exp(-dt * 9);
    this.lookYaw = THREE.MathUtils.lerp(this.lookYaw, this.targetLookYaw, camLerp);
    this.lookPitch = THREE.MathUtils.lerp(this.lookPitch, this.targetLookPitch, camLerp);
    this.currentRigOffset.lerp(this.targetRigOffset, camLerp);

    this.xrRig.position.set(
      this.seatEyeOffset.x + this.currentRigOffset.x,
      this.seatEyeOffset.y + this.seatHeightOffsetM + this.currentRigOffset.y,
      this.seatEyeOffset.z + this.currentRigOffset.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.lookYaw;
    this.camera.rotation.x = this.lookPitch;
  }

  public isHotasWaterDropHeld(): boolean {
    return !this.hotasUiPaused && this.lastHotasOutput.waterDropHeld;
  }

  public update(
    dt: number,
    mode: FlightMode,
    config: AircraftConfig,
    controls: ControlInputs,
    state: FlightState,
    micThrottle: number,
    micEnabled: boolean,
    supermanMode = false,
    pureMapView = false
  ): { armsInput?: ArmsOutInput } {
    this.currentMode = mode;
    const inVr = this.renderer.xr.isPresenting;
    this.superTravelActive = false;

    const rawHotasOut = this.hotas.poll();
    this.lastHotasOutput = rawHotasOut;
    const applyHotas = !this.hotasUiPaused && !this.hotas.isCapturing();
    const hotasOut: HotasFrameOutput = applyHotas
      ? rawHotasOut
      : {
          ...rawHotasOut,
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

    // Handle one-shot HOTAS button actions
    for (const action of hotasOut.actionsTriggered) {
      if (action === 'gear' && config.hasRetractableGear) {
        controls.gearDown = !controls.gearDown;
        this.onControlClickAudio?.('servo');
      } else if (action === 'flapsDown') {
        controls.flaps = Math.min(3, controls.flaps + 1);
        this.onControlClickAudio?.('servo');
      } else if (action === 'flapsUp') {
        controls.flaps = Math.max(0, controls.flaps - 1);
        this.onControlClickAudio?.('servo');
      } else if (action === 'airbrake' && config.hasAirbrake) {
        controls.airbrake = !controls.airbrake;
        this.onControlClickAudio?.('servo');
      } else if (action === 'centerView') {
        this.setDesktopCameraPreset('pilot', config.id);
        this.targetLookYaw = 0;
        this.targetLookPitch = 0;
      } else {
        this.onHotasAction?.(action);
      }
    }

    this.supermanActiveDesktop = supermanMode && !inVr;
    const nextDesktopSuperman =
      this.supermanActiveDesktop &&
      (!this.pathwayAutopilotActive || this.mouseRightDown || this.mouseMiddleDown);
    if (nextDesktopSuperman !== this.desktopSupermanActive) {
      if (nextDesktopSuperman) {
        // Fold any existing free-look offset seamlessly into direct Superman orientation (zero snap!)
        this.pendingSteerYaw += this.lookYaw;
        this.pendingSteerPitch += this.lookPitch;
        this.lookYaw = 0;
        this.targetLookYaw = 0;
        this.lookPitch = 0;
        this.targetLookPitch = 0;
      } else {
        this.mouseLeftDown = false;
        this.mouseRightDown = false;
        this.mouseMiddleDown = false;
        this.pendingSteerYaw = 0;
        this.pendingSteerPitch = 0;
        this.supermanBoostHoldSec = 0;
        if (!inVr && !this.hideAircraftDesktop && (this.camera.fov < 48 || this.camera.fov > 94)) {
          this.camera.fov = THREE.MathUtils.clamp(this.camera.fov, 48, 94);
          this.camera.updateProjectionMatrix();
        }
      }
      this.desktopSupermanActive = nextDesktopSuperman;
    }

    // Live pilot seat height adjustment hotkeys (+ / - or PageUp / PageDown) in BOTH modes!
    if (this.consumeOneShotKey('Equal') || this.consumeOneShotKey('NumpadAdd') || this.consumeOneShotKey('PageUp')) {
      this.onSeatHeightDelta?.(0.03);
    }
    if (this.consumeOneShotKey('Minus') || this.consumeOneShotKey('NumpadSubtract') || this.consumeOneShotKey('PageDown')) {
      this.onSeatHeightDelta?.(-0.03);
    }

    // Desktop smooth camera look & preset glance interpolation (only outside XR)
    if (!inVr) {
      if (this.consumeOneShotKey('Digit0') || this.consumeOneShotKey('Numpad0')) {
        this.camera.fov = 72;
        this.camera.updateProjectionMatrix();
      }
      if (this.consumeOneShotKey('Digit1')) this.setDesktopCameraPreset('pilot', config.id);
      if (this.consumeOneShotKey('Digit2')) this.setDesktopCameraPreset('left', config.id);
      if (this.consumeOneShotKey('Digit3')) this.setDesktopCameraPreset('center', config.id);
      if (this.consumeOneShotKey('Digit4')) this.setDesktopCameraPreset('right', config.id);

      // HOTAS POV hat / camera look axes
      if (Math.abs(hotasOut.lookX) > 0.05 || Math.abs(hotasOut.lookY) > 0.05) {
        if (this.desktopSupermanActive) {
          this.pendingSteerYaw -= hotasOut.lookX * dt * 2.1;
          this.pendingSteerPitch += hotasOut.lookY * dt * 1.6;
        } else {
          this.targetLookYaw = THREE.MathUtils.clamp(
            this.targetLookYaw - hotasOut.lookX * dt * 2.1,
            -Math.PI * 0.88,
            Math.PI * 0.88
          );
          this.targetLookPitch = THREE.MathUtils.clamp(
            this.targetLookPitch + hotasOut.lookY * dt * 1.5,
            -1.05,
            1.15
          );
        }
      }

      const camLerp = 1 - Math.exp(-dt * 9);
      if (this.scenicCamMode === 'wingman' && !this.desktopSupermanActive) {
        this.scenicSwayClock += dt;
        this.lookYaw = THREE.MathUtils.lerp(this.lookYaw, this.targetLookYaw, camLerp);
        this.lookPitch = THREE.MathUtils.lerp(this.lookPitch, this.targetLookPitch, camLerp);
        const swayX = Math.sin(this.scenicSwayClock * 0.55) * 0.45;
        const swayY = Math.cos(this.scenicSwayClock * 0.42) * 0.25;
        this.xrRig.position.lerp(
          this._v1.set(9.5 + swayX, 2.8 + swayY, 13.5),
          1 - Math.exp(-dt * 4.5)
        );
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = 0.26 + this.lookYaw;
        this.camera.rotation.x = -0.09 + this.lookPitch;
      } else if (this.scenicCamMode === 'orbit' && !this.desktopSupermanActive) {
        this.scenicOrbitAngle += dt * 0.13;
        this.lookYaw = THREE.MathUtils.lerp(this.lookYaw, this.targetLookYaw, camLerp);
        this.lookPitch = THREE.MathUtils.lerp(this.lookPitch, this.targetLookPitch, camLerp);
        const radius = 19.0;
        const ang = this.scenicOrbitAngle + this.lookYaw;
        const height = THREE.MathUtils.clamp(5.2 - this.lookPitch * 12, 1.5, 16);
        const ox = Math.sin(ang) * radius;
        const oz = Math.cos(ang) * radius;
        this.xrRig.position.lerp(this._v1.set(ox, height, oz), 1 - Math.exp(-dt * 5.0));
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = ang;
        this.camera.rotation.x = -Math.atan2(height - 0.6, radius);
      } else if (this.desktopSupermanActive) {
        // Direct-look mode: camera stays locked forward while mouse-drag rotates FlightDynamics directly!
        this.lookYaw = 0;
        this.targetLookYaw = 0;
        this.lookPitch = 0;
        this.targetLookPitch = 0;
        this.currentRigOffset.lerp(this.targetRigOffset, camLerp);
        this.xrRig.position.set(
          this.seatEyeOffset.x + this.currentRigOffset.x,
          this.seatEyeOffset.y + this.seatHeightOffsetM + this.currentRigOffset.y,
          this.seatEyeOffset.z + this.currentRigOffset.z
        );
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = 0;
        this.camera.rotation.x = 0;
      } else {
        this.lookYaw = THREE.MathUtils.lerp(this.lookYaw, this.targetLookYaw, camLerp);
        this.lookPitch = THREE.MathUtils.lerp(this.lookPitch, this.targetLookPitch, camLerp);
        this.currentRigOffset.lerp(this.targetRigOffset, camLerp);
        this.xrRig.position.set(
          this.seatEyeOffset.x + this.currentRigOffset.x,
          this.seatEyeOffset.y + this.seatHeightOffsetM + this.currentRigOffset.y,
          this.seatEyeOffset.z + this.currentRigOffset.z
        );
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = this.lookYaw;
        this.camera.rotation.x = this.lookPitch;
      }
    }

    // Handle moving the floating VR status panel in BOTH Arms-Out and Cockpit modes!
    for (const grab of this.activeGrabs.values()) {
      if (grab.control.kind === 'draggable_panel' && grab.handIndex >= 0 && this.vrPanelRoot && grab.startPanelPos) {
        const ctrl = this.controllers[grab.handIndex];
        const eye = this.vrEyePosInRig;
        this._v1.copy(ctrl.position).sub(grab.startHandPos).applyAxisAngle(this._yAxis, -this.vrCalibYaw);
        this.vrPanelRoot.position.copy(grab.startPanelPos).add(this._v1);
        let dx = this.vrPanelRoot.position.x - eye.x;
        let dy = THREE.MathUtils.clamp(this.vrPanelRoot.position.y - eye.y, -0.15, 1.15);
        let dz = this.vrPanelRoot.position.z - eye.z;
        let horiz = Math.hypot(dx, dz);
        if (horiz < 0.01) {
          dx = -Math.sin(this.vrLiveHeadYaw) * 0.6;
          dz = -Math.cos(this.vrLiveHeadYaw) * 0.6;
          horiz = 0.6;
        }
        const clampedHoriz = THREE.MathUtils.clamp(horiz, 0.35, 1.15);
        dx = (dx / horiz) * clampedHoriz;
        dz = (dz / horiz) * clampedHoriz;
        this.vrPanelRoot.position.set(eye.x + dx, eye.y + dy, eye.z + dz);
        this.vrPanelCustomHorizDist = clampedHoriz;
        this.vrPanelCustomUpOffset = dy;
        this.vrPanelRoot.rotation.order = 'YXZ';
        this.vrPanelRoot.rotation.set(Math.atan2(dy, clampedHoriz), Math.atan2(-dx, -dz), 0);
      }
    }

    // Toggle VR visual helpers based on mode (ALL hidden in Pure Map-Only View!)
    const inSupermanVr = inVr && mode === 'arms_out' && supermanMode && !pureMapView;
    const forceRaysOn = inVr && !pureMapView && (this.vrPaletteOpen || this.vrPinPlantMode);
    for (let i = 0; i < 2; i++) {
      if (pureMapView) {
        this.handMeshes[i].visible = false;
        this.handAuras[i].visible = false;
        this.wingGuides[i].visible = false;
        this.controllerRays[i].visible = false;
      } else {
        const ray = this.controllerRays[i];
        ray.visible = inVr && (mode !== 'arms_out' || this.hoveredControl !== null || forceRaysOn);
        const rayMat = ray.material as THREE.LineBasicMaterial;
        if (this.vrPinPlantMode && !this.vrPaletteOpen) {
          ray.scale.set(1, 1, 12.0);
          rayMat.color.setHex(0xfbbf24);
          rayMat.opacity = 0.85;
        } else {
          ray.scale.set(1, 1, 1.0);
          rayMat.color.setHex(i === 0 ? 0x38bdf8 : 0x10b981);
          rayMat.opacity = this.vrPaletteOpen ? 0.92 : 0.65;
        }
        this.handMeshes[i].visible = true;
        if (!inSupermanVr) {
          this.wingGuides[i].visible = inVr && mode === 'arms_out';
          this.handAuras[i].visible = false;
          const orbMat = this.handMeshes[i].material as THREE.MeshStandardMaterial;
          orbMat.color.setHex(i === 0 ? 0x38bdf8 : 0x10b981);
          orbMat.emissive.setHex(i === 0 ? 0x0c4a6e : 0x064e3b);
        }
      }
    }

    // Continuous laser hover & slider dragging on VR Quick Palette + throttled terrain pin hover
    if (inVr && !pureMapView) {
      if (this.vrPaletteOpen && this.onVrPaletteRaycast) {
        let hitAny = false;
        for (let i = 1; i >= 0; i--) {
          const ctrl = this.controllers[i];
          if (!ctrl) continue;
          this._tempMatrix.identity().extractRotation(ctrl.matrixWorld);
          this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
          this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this._tempMatrix);
          if (this.onVrPaletteRaycast(this.raycaster, i, this.vrTriggerDown[i], false)) {
            hitAny = true;
            break;
          }
        }
        void hitAny;
      } else if (this.vrPinPlantMode && this.onVrTerrainPinHover) {
        this.vrPinHoverAccum += dt;
        if (this.vrPinHoverAccum >= 0.08) {
          this.vrPinHoverAccum = 0;
          const ctrl = this.getControllerByHand('right') || this.controllers[0];
          if (ctrl) {
            this._tempMatrix.identity().extractRotation(ctrl.matrixWorld);
            this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
            this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this._tempMatrix);
            this.onVrTerrainPinHover(this.raycaster);
          }
        }
      }
    }

    // Quest 2 L/R Controller Face Buttons:
    //   Right A (buttons[4]): Pure Map-Only View toggle
    //   Right B (buttons[5]): Exit VR back to Screen Version
    //   Left  X (buttons[4]): Toggle Plane / Superman (No Plane)
    //   Left  Y (buttons[5]): Toggle VR Laser Quick Palette!
    //   Either Thumbstick Click (buttons[3]): Recenter Seated View
    const xrSessionRec = this.renderer.xr.getSession();
    let recenterPressed = false;
    let palettePressed = false;
    let supermanTogglePressed = false;
    let pureMapPressed = false;
    let exitVrPressed = false;
    if (inVr && xrSessionRec) {
      for (const source of xrSessionRec.inputSources) {
        const gp = source.gamepad;
        if (!gp) continue;
        if (gp.buttons[3]?.pressed) {
          recenterPressed = true;
        }
        if (source.handedness === 'right') {
          if (gp.buttons[4]?.pressed) pureMapPressed = true;
          if (gp.buttons[5]?.pressed) exitVrPressed = true;
        } else if (source.handedness === 'left') {
          if (gp.buttons[4]?.pressed) supermanTogglePressed = true;
          if (gp.buttons[5]?.pressed) palettePressed = true;
        } else {
          if (gp.buttons[4]?.pressed) pureMapPressed = true;
          if (gp.buttons[5]?.pressed) exitVrPressed = true;
        }
      }
    }
    if (recenterPressed && !this.recenterBtnWasDown) {
      this.requestSeatRecenter();
      this.pulseHaptics(-1, 0.45, 35);
    }
    this.recenterBtnWasDown = recenterPressed;

    if (palettePressed && !this.paletteBtnWasDown) {
      this.onToggleVrPalette?.();
      this.pulseHaptics(0, 0.35, 22);
    }
    this.paletteBtnWasDown = palettePressed;

    if (supermanTogglePressed && !this.supermanToggleBtnWasDown) {
      this.onToggleHideAircraft?.();
      this.pulseHaptics(0, 0.32, 22);
    }
    this.supermanToggleBtnWasDown = supermanTogglePressed;

    if (pureMapPressed && !this.pureMapBtnWasDown) {
      this.onTogglePureMapView?.();
      this.pulseHaptics(1, 0.32, 22);
    }
    this.pureMapBtnWasDown = pureMapPressed;

    if (exitVrPressed && !this.exitVrBtnWasDown) {
      this.onExitVrSession?.();
      this.pulseHaptics(1, 0.45, 35);
    }
    this.exitVrBtnWasDown = exitVrPressed;

    // ==================== MODE 1: ARMS-OUT / SUPERMAN FLIGHT ====================
    if (mode === 'arms_out') {
      if (inVr && !pureMapView) {
        this.updateHoverHighlight(inVr, controls, state, true);
      } else {
        this.hoveredControl = null;
        this.activeStatusHint = '';
      }
      const arms = supermanMode
        ? this.computeSupermanInput(dt, inVr, micThrottle, micEnabled, pureMapView, hotasOut)
        : this.computeArmsOutInput(dt, inVr, micThrottle, micEnabled, hotasOut);
      if (inSupermanVr && arms.superman) {
        const boostActive = arms.superman.boostNorm > 0.65;
        const orbHex =
          arms.superman.pose === 'hover'
            ? 0x34d399
            : arms.superman.pose === 'glide'
            ? 0x818cf8
            : boostActive
            ? 0xfbbf24
            : 0x38bdf8;
        const emHex =
          arms.superman.pose === 'hover'
            ? 0x065f46
            : arms.superman.pose === 'glide'
            ? 0x312e81
            : boostActive
            ? 0x92400e
            : 0x0c4a6e;
        for (let i = 0; i < 2; i++) {
          this.wingGuides[i].visible = arms.superman.pose === 'glide';
          const aura = this.handAuras[i];
          aura.visible = arms.superman.pose === 'superman';
          if (aura.visible) {
            const aMat = aura.material as THREE.MeshBasicMaterial;
            aMat.color.setHex(boostActive ? 0xfbbf24 : 0x38bdf8);
            aMat.opacity = boostActive ? 0.68 : 0.4;
            const s = boostActive ? 1.5 : 1.0;
            aura.scale.set(boostActive ? 1.25 : 1.0, boostActive ? 1.25 : 1.0, s);
          }
          const orbMat = this.handMeshes[i].material as THREE.MeshStandardMaterial;
          orbMat.color.setHex(orbHex);
          orbMat.emissive.setHex(emHex);
        }
      }
      controls.pitch = arms.pitch;
      controls.roll = arms.roll;
      controls.yaw = arms.yaw;
      controls.throttle = arms.throttle;
      this.queuedOneShotKeys.clear();
      return { armsInput: arms };
    }

    // ==================== MODE 2: FULL COCKPIT CONTROLS ====================
    for (const act of this.pendingActions) {
      this.applyDiscreteControl(act.control, act.phase, controls, config);
    }
    this.pendingActions.length = 0;

    // Process active VR & Desktop drags with exact framerate-independent 1:1 physical travel!
    let stickGrabbed = false;
    for (const grab of this.activeGrabs.values()) {
      if (!grab.startValueInitialized) {
        grab.startValueInitialized = true;
        if (grab.control.id === 'throttle') grab.startValue = controls.throttle;
        else if (grab.control.id === 'mixture') grab.startValue = controls.mixture;
        else if (grab.control.id === 'trim') grab.startValue = controls.trim;
      }

      if (grab.handIndex >= 0) {
        const ctrl = this.controllers[grab.handIndex];
        this._v1.copy(ctrl.position).sub(grab.startHandPos).applyAxisAngle(this._yAxis, -this.vrCalibYaw);
        const dx = this._v1.x;
        const dy = this._v1.y;
        const dz = this._v1.z;

        if (grab.control.id === 'flight_stick') {
          stickGrabbed = true;
          this._q1.copy(grab.startHandQuat).invert().multiply(ctrl.quaternion);
          this._e1.setFromQuaternion(this._q1, 'YXZ');
          controls.pitch = THREE.MathUtils.clamp(dz * 5.2 + this._e1.x * 1.35, -1, 1);
          controls.roll = THREE.MathUtils.clamp(dx * 4.8 - this._e1.z * 1.35, -1, 1);
        } else if (grab.control.id === 'throttle') {
          // 1:1 physical travel (~22cm push forward or up = full 0->100%, framerate independent!)
          controls.throttle = THREE.MathUtils.clamp(grab.startValue - dz * 4.4 + dy * 1.6, 0, 1);
        } else if (grab.control.id === 'mixture') {
          controls.mixture = THREE.MathUtils.clamp(grab.startValue - dz * 4.8 + dy * 1.2, 0, 1);
        } else if (grab.control.id === 'trim') {
          controls.trim = THREE.MathUtils.clamp(grab.startValue + dy * 5.5 - dz * 2.5, -1, 1);
        }
      } else {
        // Desktop Mouse Drag (1:1 exact pixel travel, framerate independent!)
        const mdx = (grab.startHandPos.x - grab.startMouseX) / 140;
        const mdy = (grab.startHandPos.y - grab.startMouseY) / 140;
        if (grab.control.id === 'flight_stick') {
          stickGrabbed = true;
          controls.roll = THREE.MathUtils.clamp(mdx, -1, 1);
          controls.pitch = THREE.MathUtils.clamp(mdy, -1, 1);
        } else if (grab.control.id === 'throttle') {
          controls.throttle = THREE.MathUtils.clamp(grab.startValue - mdy * 0.9, 0, 1);
        } else if (grab.control.id === 'mixture') {
          controls.mixture = THREE.MathUtils.clamp(grab.startValue - mdy * 0.9, 0, 1);
        } else if (grab.control.id === 'trim') {
          controls.trim = THREE.MathUtils.clamp(grab.startValue - mdy * 1.2, -1, 1);
        }
      }
    }

    // Quest 2 Touch Controller Thumbsticks (Rudder + Backup Flight Controls, or AP Speed/AGL in Pathway Autopilot)
    let vrThumbPitch = 0;
    let vrThumbRoll = 0;
    let vrThumbYaw = 0;
    let vrThumbThrottleDelta = 0;
    let leftStickYRaw = 0;
    let rightStickYRaw = 0;
    const xrSession = this.renderer.xr.getSession();
    if (inVr && xrSession) {
      for (const source of xrSession.inputSources) {
        const gp = source.gamepad;
        if (!gp || gp.axes.length < 4) continue;
        const axX = Math.abs(gp.axes[2]) > 0.1 ? gp.axes[2] : 0;
        const axY = Math.abs(gp.axes[3]) > 0.1 ? gp.axes[3] : 0;
        if (source.handedness === 'left') {
          vrThumbYaw = axX;
          vrThumbThrottleDelta = -axY;
          leftStickYRaw = gp.axes[3];
        } else if (source.handedness === 'right') {
          vrThumbRoll = axX;
          vrThumbPitch = axY;
          rightStickYRaw = gp.axes[3];
        }
      }
      if (this.pathwayAutopilotActive) {
        this.applyVrPathwayThumbsticks(dt, leftStickYRaw, rightStickYRaw);
        vrThumbThrottleDelta = 0;
        vrThumbPitch = 0;
      }
    }

    const kbPitch =
      (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown') ? 1 : 0) -
      (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp') ? 1 : 0);
    const kbRoll =
      (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight') ? 1 : 0) -
      (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft') ? 1 : 0);
    const kbYaw =
      (this.keysPressed.has('KeyE') ? 1 : 0) - (this.keysPressed.has('KeyQ') ? 1 : 0);

    if (!stickGrabbed) {
      const targetPitch =
        kbPitch !== 0 ? kbPitch : Math.abs(hotasOut.pitch) > 0 ? hotasOut.pitch : vrThumbPitch;
      const targetRoll =
        kbRoll !== 0 ? kbRoll : Math.abs(hotasOut.roll) > 0 ? hotasOut.roll : vrThumbRoll;
      const stickAlpha = 1 - Math.exp(-dt * 16);
      controls.pitch = THREE.MathUtils.lerp(controls.pitch, targetPitch, stickAlpha);
      controls.roll = THREE.MathUtils.lerp(controls.roll, targetRoll, stickAlpha);
    }

    const targetYaw =
      kbYaw !== 0 ? kbYaw : Math.abs(hotasOut.yaw) > 0 ? hotasOut.yaw : vrThumbYaw;
    controls.yaw = THREE.MathUtils.lerp(controls.yaw, targetYaw, 1 - Math.exp(-dt * 10));

    const thrUp =
      this.keysPressed.has('KeyR') ||
      this.keysPressed.has('ShiftLeft') ||
      this.keysPressed.has('ShiftRight');
    const thrDown = this.keysPressed.has('KeyF') || this.keysPressed.has('ControlLeft');
    if (thrUp) controls.throttle = Math.min(1, controls.throttle + dt * 0.55);
    if (thrDown) controls.throttle = Math.max(0, controls.throttle - dt * 0.55);
    if (!thrUp && !thrDown && !this.activeGrabs.has(0)) {
      if (hotasOut.throttleValue !== null) {
        controls.throttle = hotasOut.throttleValue;
      } else if (Math.abs(hotasOut.throttleDelta) > 0.08) {
        controls.throttle = THREE.MathUtils.clamp(controls.throttle + hotasOut.throttleDelta * dt * 0.55, 0, 1);
      }
    }
    if (Math.abs(vrThumbThrottleDelta) > 0.15 && !this.activeGrabs.has(0)) {
      controls.throttle = THREE.MathUtils.clamp(controls.throttle + vrThumbThrottleDelta * dt * 0.5, 0, 1);
    }

    if (this.keysPressed.has('KeyT')) controls.trim = Math.min(1, controls.trim + dt * 0.5);
    if (this.keysPressed.has('KeyY')) controls.trim = Math.max(-1, controls.trim - dt * 0.5);
    if (this.keysPressed.has('KeyU')) controls.mixture = Math.min(1, controls.mixture + dt * 0.6);
    if (this.keysPressed.has('KeyJ') && config.id !== 'heart_of_gold') controls.mixture = Math.max(0, controls.mixture - dt * 0.6);

    controls.brakes = this.keysPressed.has('KeyB') ? 1 : 0;
    const starterTapped = this.consumeOneShotKey('KeyI');
    if (starterTapped) {
      this.onControlClickAudio?.('switch');
    }
    if (!this.isStarterGrabbed()) {
      controls.starterHeld = this.keysPressed.has('KeyI') || starterTapped;
    }

    if (this.consumeOneShotKey('BracketRight')) {
      controls.flaps = Math.min(3, controls.flaps + 1);
      this.onControlClickAudio?.('servo');
    }
    if (this.consumeOneShotKey('BracketLeft')) {
      controls.flaps = Math.max(0, controls.flaps - 1);
      this.onControlClickAudio?.('servo');
    }
    if (this.consumeOneShotKey('KeyG') && config.hasRetractableGear) {
      controls.gearDown = !controls.gearDown;
      this.onControlClickAudio?.('servo');
    }
    if (this.consumeOneShotKey('KeyP')) {
      controls.parkingBrake = !controls.parkingBrake;
      this.onControlClickAudio?.('switch');
    }
    if (this.consumeOneShotKey('KeyM') && config.id !== 'heart_of_gold') {
      controls.masterSwitch = !controls.masterSwitch;
      this.onControlClickAudio?.('switch');
    }
    if (this.consumeOneShotKey('KeyV')) {
      controls.avionicsSwitch = !controls.avionicsSwitch;
      this.onControlClickAudio?.('switch');
    }
    if (this.consumeOneShotKey('KeyK') && config.hasAirbrake) {
      controls.airbrake = !controls.airbrake;
      this.onControlClickAudio?.('servo');
    }

    this.queuedOneShotKeys.clear();
    this.updateHoverHighlight(inVr, controls, state, false);
    return {};
  }

  private isStarterGrabbed(): boolean {
    for (const g of this.activeGrabs.values()) {
      if (g.control.id === 'starter_switch') return true;
    }
    return false;
  }

  private applyDiscreteControl(
    control: InteractiveControl,
    phase: 'click' | 'release',
    controls: ControlInputs,
    config: AircraftConfig
  ): void {
    switch (control.id) {
      case 'master_switch':
        if (phase === 'click') controls.masterSwitch = !controls.masterSwitch;
        break;
      case 'avionics_switch':
        if (phase === 'click') controls.avionicsSwitch = !controls.avionicsSwitch;
        break;
      case 'starter_switch':
        controls.starterHeld = phase === 'click';
        break;
      case 'parking_brake':
        if (phase === 'click') controls.parkingBrake = !controls.parkingBrake;
        break;
      case 'gear':
        if (phase === 'click' && config.hasRetractableGear) {
          controls.gearDown = !controls.gearDown;
        }
        break;
      case 'airbrake':
        if (phase === 'click' && config.hasAirbrake) {
          controls.airbrake = !controls.airbrake;
        }
        break;
      case 'flaps':
        if (phase === 'click') {
          controls.flaps = (controls.flaps + 1) % 4;
        }
        break;
    }
  }

  private getTrackedHandPos(index: number, out: THREE.Vector3): boolean {
    const ctrlPos = this.controllers[index]?.position;
    if (ctrlPos && ctrlPos.lengthSq() > 0.0004) {
      out.copy(ctrlPos);
      return true;
    }
    // Bare WebXR Hand Tracking fallback (Quest 2 hand-tracking wrist joint!)
    const handObj = this.xrHands[index] as unknown as {
      joints?: Record<string, THREE.Object3D | undefined>;
    };
    const wrist = handObj?.joints?.['wrist'];
    if (wrist && wrist.position.lengthSq() > 0.0004) {
      out.copy(wrist.position);
      return true;
    }
    return false;
  }

  private applyVrPathwayThumbsticks(
    dt: number,
    leftStickYRaw: number,
    rightStickYRaw: number
  ): void {
    const DEADZONE = 0.22;
    const shape = (raw: number): number => {
      const mag = Math.abs(raw);
      if (mag <= DEADZONE) return 0;
      const norm = THREE.MathUtils.clamp((mag - DEADZONE) / (1 - DEADZONE), 0, 1);
      return Math.sign(raw) * Math.pow(norm, 1.5);
    };

    const shapedL = shape(-leftStickYRaw);
    if (shapedL === 0) {
      this.vrPathwaySpeedAccum = 0;
    } else {
      this.vrPathwaySpeedAccum += shapedL * 180 * dt;
      if (Math.abs(this.vrPathwaySpeedAccum) >= 5) {
        const step = Math.trunc(this.vrPathwaySpeedAccum / 5) * 5;
        this.vrPathwaySpeedAccum -= step;
        this.onVrPathwaySpeedDelta?.(step);
        this.vrPathwaySpeedHapticAccum += Math.abs(step);
        if (this.vrPathwaySpeedHapticAccum >= 25) {
          this.vrPathwaySpeedHapticAccum %= 25;
          const leftIdx = this.controllerHandedness.indexOf('left');
          this.pulseHaptics(leftIdx, 0.12, 16);
        }
      }
    }

    const shapedR = shape(-rightStickYRaw);
    if (shapedR === 0) {
      this.vrPathwayAglAccum = 0;
    } else {
      this.vrPathwayAglAccum += shapedR * 160 * dt;
      if (Math.abs(this.vrPathwayAglAccum) >= 5) {
        const step = Math.trunc(this.vrPathwayAglAccum / 5) * 5;
        this.vrPathwayAglAccum -= step;
        this.onVrPathwayAglDelta?.(step);
        this.vrPathwayAglHapticAccum += Math.abs(step);
        if (this.vrPathwayAglHapticAccum >= 30) {
          this.vrPathwayAglHapticAccum %= 30;
          const rightIdx = this.controllerHandedness.indexOf('right');
          this.pulseHaptics(rightIdx, 0.12, 16);
        }
      }
    }
  }

  private computeArmsOutInput(
    dt: number,
    inVr: boolean,
    micThrottle: number,
    micEnabled: boolean,
    hotasOut?: HotasFrameOutput
  ): ArmsOutInput {
    let pitch = 0;
    let roll = 0;
    let yaw = 0;
    let manualBoost = 0;

    if (inVr) {
      const has0 = this.getTrackedHandPos(0, this._v1);
      const has1 = this.getTrackedHandPos(1, this._v2);

      if (has0 && has1) {
        this._v1.applyAxisAngle(this._yAxis, -this.vrCalibYaw);
        this._v2.applyAxisAngle(this._yAxis, -this.vrCalibYaw);
        const l = this._v1.x <= this._v2.x ? this._v1 : this._v2;
        const r = this._v1.x <= this._v2.x ? this._v2 : this._v1;

        const spanX = Math.max(0.28, r.x - l.x);
        const deltaY = r.y - l.y;
        const deltaZ = r.z - l.z;

        roll = THREE.MathUtils.clamp(-Math.atan2(deltaY, spanX) * 1.45, -1, 1);

        const headY = this.vrSeatCalibrated ? this.vrCalibHeadPos.y : this.camera.position.y;
        const avgHandY = (l.y + r.y) * 0.5;
        const relY = avgHandY - (headY - 0.34);
        pitch = THREE.MathUtils.clamp(relY * 2.8, -1, 1);

        yaw = THREE.MathUtils.clamp(-deltaZ * 1.3, -1, 1);
      }

      const xrSession = this.renderer.xr.getSession();
      if (xrSession) {
        let leftY = 0;
        let rightY = 0;
        for (const src of xrSession.inputSources) {
          const gp = src.gamepad;
          if (gp && gp.buttons[0]?.pressed) {
            manualBoost = Math.max(manualBoost, gp.buttons[0].value || 1);
          }
          if (this.pathwayAutopilotActive && gp && gp.axes.length >= 4) {
            if (src.handedness === 'left') leftY = gp.axes[3];
            else if (src.handedness === 'right') rightY = gp.axes[3];
          }
        }
        if (this.pathwayAutopilotActive) {
          this.applyVrPathwayThumbsticks(dt, leftY, rightY);
        }
      }
    } else {
      const kbPitch =
        (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown') ? 1 : 0) -
        (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp') ? 1 : 0);
      const kbRoll =
        (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight') ? 1 : 0) -
        (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft') ? 1 : 0);
      const kbYaw =
        (this.keysPressed.has('KeyE') ? 1 : 0) - (this.keysPressed.has('KeyQ') ? 1 : 0);

      pitch = kbPitch !== 0 ? kbPitch : (hotasOut?.pitch ?? 0);
      roll = kbRoll !== 0 ? kbRoll : (hotasOut?.roll ?? 0);
      yaw = kbYaw !== 0 ? kbYaw : (hotasOut?.yaw ?? 0);
      if (this.keysPressed.has('Space') || this.keysPressed.has('ShiftLeft') || hotasOut?.boostHeld) {
        manualBoost = 1;
      } else if (hotasOut && hotasOut.throttleRaw !== null) {
        manualBoost = hotasOut.throttleRaw;
      }
    }

    const baseCruise = micEnabled ? 0.2 : 0.48;
    const throttle = THREE.MathUtils.clamp(
      Math.max(baseCruise, micEnabled ? 0.16 + micThrottle * 0.84 : 0, manualBoost),
      0,
      1
    );

    return { pitch, roll, yaw, throttle };
  }

  private computeSupermanInput(
    dt: number,
    inVr: boolean,
    micThrottle: number,
    micEnabled: boolean,
    pureMapView = false,
    hotasOut?: HotasFrameOutput
  ): ArmsOutInput {
    const SUPERMAN_CRUISE_MPS = 1000 / 3.6;
    const SUPERMAN_BOOST_BASE_MPS = 2000 / 3.6;
    const SUPERMAN_BOOST_MAX_MPS = 100000 / 3.6; // Mach 81.6 after 20s sustained boost
    const BOOST_RAMP_SEC = 20;
    const GLIDE_CRUISE_MPS = 220 / 3.6;
    const GLIDE_BOOST_MPS = 500 / 3.6;

    const computeRampedBoostMps = (boostActive: boolean, norm: number): number => {
      if (boostActive) {
        this.supermanBoostHoldSec = Math.min(BOOST_RAMP_SEC, this.supermanBoostHoldSec + dt);
      } else {
        this.supermanBoostHoldSec = Math.max(0, this.supermanBoostHoldSec - dt * 5.0);
      }
      const rampT = this.supermanBoostHoldSec / BOOST_RAMP_SEC;
      const dynamicMaxMps =
        SUPERMAN_BOOST_BASE_MPS *
        Math.pow(SUPERMAN_BOOST_MAX_MPS / SUPERMAN_BOOST_BASE_MPS, rampT);
      return THREE.MathUtils.lerp(SUPERMAN_CRUISE_MPS, dynamicMaxMps, norm);
    };

    let pose: SupermanPose = this.supermanPose;
    let pitch = 0;
    let roll = 0;
    let yaw = 0;
    let targetSpeedMps = 0;
    let hoverTurnRate = 0;
    let hoverClimbMps = 0;
    let hoverDriftForwardMps = 0;
    let hoverDriftRightMps = 0;
    let boostNorm = 0;
    let steerDeltaYaw = 0;
    let steerDeltaPitch = 0;
    this._aimDir.set(0, 0, -1);

    const micBoost = micEnabled ? THREE.MathUtils.clamp((micThrottle - 0.35) / 0.65, 0, 1) : 0;

    if (inVr) {
      const panelInteracting =
        !pureMapView && (this.vrPaletteOpen || this.activeGrabs.size > 0 || this.hoveredControl !== null);
      let triggerVal = 0;
      let leftStickX = 0;
      let leftStickYRaw = 0;
      let rightStickX = 0;
      let rightStickYRaw = 0;
      const xrSession = this.renderer.xr.getSession();
      if (xrSession) {
        for (const src of xrSession.inputSources) {
          const gp = src.gamepad;
          if (!gp) continue;
          if (!panelInteracting && gp.buttons[0]?.pressed) {
            triggerVal = Math.max(triggerVal, gp.buttons[0].value || 1);
          }
          if (gp.axes.length >= 4) {
            const axX = Math.abs(gp.axes[2]) > 0.14 ? gp.axes[2] : 0;
            if (src.handedness === 'left') {
              leftStickX = axX;
              leftStickYRaw = gp.axes[3];
            } else if (src.handedness === 'right') {
              rightStickX = axX;
              rightStickYRaw = gp.axes[3];
            }
          }
        }
      }

      const has0 = this.getTrackedHandPos(0, this._v1);
      const has1 = this.getTrackedHandPos(1, this._v2);

      // Chest origin in seated forward coordinate frame (+X right, +Y up, -Z forward)
      const chestX = this.vrSeatCalibrated ? this.vrLiveHeadLocal.x : 0;
      const chestY = (this.vrSeatCalibrated ? this.vrLiveHeadLocal.y : this.camera.position.y) - 0.24;
      const chestZ = this.vrSeatCalibrated ? this.vrLiveHeadLocal.z : 0;

      const prevPose = this.supermanPose;
      // Require BOTH hands tracked (one-fist / single-hand flight removed to prevent accidental turns while looking around)
      if (!has0 || !has1) {
        pose = 'hover';
      } else {
        // Compute exact raw xrRig-space hand aim vector BEFORE rotating by -vrCalibYaw!
        const rawMidX = (this._v1.x + this._v2.x) * 0.5;
        const rawMidY = (this._v1.y + this._v2.y) * 0.5;
        const rawMidZ = (this._v1.z + this._v2.z) * 0.5;
        const origX = this.vrSeatCalibrated ? this._rawPos.x : 0;
        const origY = (this.vrSeatCalibrated ? this._rawPos.y : this.camera.position.y) - 0.15;
        const origZ = this.vrSeatCalibrated ? this._rawPos.z : 0;
        this._v5.set(rawMidX - origX, rawMidY - origY, rawMidZ - origZ);

        this._v1.applyAxisAngle(this._yAxis, -this.vrCalibYaw);
        this._v2.applyAxisAngle(this._yAxis, -this.vrCalibYaw);

        const r0 = this._v3.set(this._v1.x - chestX, this._v1.y - chestY, this._v1.z - chestZ);
        const r1 = this._v4.set(this._v2.x - chestX, this._v2.y - chestY, this._v2.z - chestZ);

        const handDist = r0.distanceTo(r1);
        const horizSpan = Math.hypot(r1.x - r0.x, r1.z - r0.z);
        const midX = (r0.x + r1.x) * 0.5;
        const midY = (r0.y + r1.y) * 0.5;
        const midZ = (r0.z + r1.z) * 0.5;
        const midDist = Math.hypot(midX, midY, midZ);

        const headFwdX = -Math.sin(this.vrLiveHeadRelYaw);
        const headFwdZ = -Math.cos(this.vrLiveHeadRelYaw);
        const reachAlongRig = -midZ;
        const reachAlongHead = midX * headFwdX + midZ * headFwdZ;
        const effectiveReach = Math.max(reachAlongRig, reachAlongHead);

        // Strict hands physically TOUCHING in front of body (not merely nearby!)
        const twoHandEnter =
          handDist < 0.165 && ((effectiveReach > 0.28 && midY > -0.20) || (midDist > 0.38 && midY > 0.24));
        const twoHandStay =
          handDist < 0.215 && ((effectiveReach > 0.22 && midY > -0.25) || (midDist > 0.32 && midY > 0.18));
        const twoHandMatch = prevPose === 'superman' ? twoHandStay : twoHandEnter;

        // Wide Eagle Glide (rotation-invariant horizontal arm span)
        const glideEnter = horizSpan > 0.84 && Math.min(r0.y, r1.y) > -0.16;
        const glideStay = horizSpan > 0.74 && Math.min(r0.y, r1.y) > -0.22;
        const glideMatch = prevPose === 'glide' ? glideStay : glideEnter;

        if (twoHandMatch) {
          pose = 'superman';
          this._aimDir.set(midX, midY, midZ);
          if (this._aimDir.lengthSq() > 0.0001) this._aimDir.normalize();
          else this._aimDir.set(0, 0, -1);

          // Exact 3D world-space hand aim vector via live xrRig world quaternion!
          this.xrRig.getWorldQuaternion(this._q1);
          this._aimDirWorld.copy(this._v5).applyQuaternion(this._q1);
          if (this._aimDirWorld.lengthSq() > 0.0001) this._aimDirWorld.normalize();
          else this._aimDirWorld.set(0, 0, -1).applyQuaternion(this._q1);
        } else if (glideMatch) {
          pose = 'glide';
          const l = this._v1.x <= this._v2.x ? this._v1 : this._v2;
          const r = this._v1.x <= this._v2.x ? this._v2 : this._v1;
          const effSpan = Math.max(0.28, r.x - l.x);
          roll = THREE.MathUtils.clamp(-Math.atan2(r.y - l.y, effSpan) * 1.45, -1, 1);
          const avgY = (l.y + r.y) * 0.5;
          pitch = THREE.MathUtils.clamp((avgY - chestY) * 2.6, -1, 1);
          yaw = THREE.MathUtils.clamp(-(r.z - l.z) * 1.3, -1, 1);
        } else {
          pose = 'hover';
        }
      }

      if (pose === 'superman') {
        boostNorm = Math.max(triggerVal, micBoost);
        targetSpeedMps = computeRampedBoostMps(boostNorm > 0.65, boostNorm);
        // Allow intentional thumbstick rotation while flying straight with hands together
        hoverTurnRate = rightStickX !== 0 ? rightStickX : leftStickX;
      } else if (pose === 'glide') {
        this.supermanBoostHoldSec = 0;
        boostNorm = Math.max(triggerVal, micEnabled ? micThrottle : 0);
        targetSpeedMps = THREE.MathUtils.lerp(GLIDE_CRUISE_MPS, GLIDE_BOOST_MPS, boostNorm);
      } else {
        this.supermanBoostHoldSec = 0;
        if (this.pathwayAutopilotActive) {
          this.applyVrPathwayThumbsticks(dt, leftStickYRaw, rightStickYRaw);
          targetSpeedMps = 0;
          hoverClimbMps = 0;
          hoverDriftForwardMps = 0;
          hoverDriftRightMps = 0;
          hoverTurnRate = rightStickX !== 0 ? rightStickX : leftStickX;
        } else {
          const curveStick = (raw: number, deadzone = 0.12, power = 1.85): number => {
            const mag = Math.abs(raw);
            if (mag <= deadzone) return 0;
            const norm = THREE.MathUtils.clamp((mag - deadzone) / (1 - deadzone), 0, 1);
            return Math.sign(raw) * Math.pow(norm, power);
          };
          const JOYSTICK_MAX_MPS = 500 / 3.6;   // 500 km/h forward/back
          const JOYSTICK_CLIMB_MPS = 360 / 3.6; // 360 km/h vertical climb/descend
          targetSpeedMps = 0;
          hoverClimbMps = curveStick(-leftStickYRaw) * JOYSTICK_CLIMB_MPS;
          const fwdSpeedMps = curveStick(-rightStickYRaw) * JOYSTICK_MAX_MPS;
          // Move forward/back along the direction your VR head is facing horizontally!
          hoverDriftForwardMps = Math.cos(this.vrLiveHeadYaw) * fwdSpeedMps;
          hoverDriftRightMps = -Math.sin(this.vrLiveHeadYaw) * fwdSpeedMps;
          hoverTurnRate = rightStickX !== 0 ? rightStickX : leftStickX;
        }
      }

      // Quest 2 tactile feedback for 2000 km/h Mach 1.6 dash!
      const boostActive = pose === 'superman' && boostNorm > 0.65;
      if (boostActive && !this.lastBoostActive) {
        this.pulseHaptics(-1, 0.52, 55);
        this.hapticPulseAccum = 0;
      } else if (boostActive) {
        this.hapticPulseAccum += dt;
        if (this.hapticPulseAccum >= 0.12) {
          this.hapticPulseAccum = 0;
          this.pulseHaptics(-1, 0.10, 22);
        }
      }
      this.lastBoostActive = boostActive;
    } else {
      // Desktop / Mac Superman Controls (Option 1 — One-Handed Mouse + Full Keyboard):
      //   Left-Drag = unlimited 360° look & aim (where you look = where you go)
      //   Right-Click Hold = fly straight where you look at 1000 km/h
      //   Left + Right Click (or Middle-Click) = boost to 2000 km/h
      //   Keyboard backup: Float default, Shift = 1000 km/h, Shift+Space / Ctrl+Shift = 2000 km/h, B = cruise lock
      steerDeltaYaw = this.pendingSteerYaw;
      steerDeltaPitch = this.pendingSteerPitch;
      this.pendingSteerYaw = 0;
      this.pendingSteerPitch = 0;

      if (this.consumeOneShotKey('KeyB')) {
        this.desktopCruiseLocked = !this.desktopCruiseLocked;
      }
      const mouseCruise = this.mouseRightDown;
      const mouseBoost = (this.mouseRightDown && this.mouseLeftDown) || this.mouseMiddleDown;
      const shiftHeld = this.keysPressed.has('ShiftLeft') || this.keysPressed.has('ShiftRight');
      const ctrlHeld = this.keysPressed.has('ControlLeft') || this.keysPressed.has('ControlRight');
      const spaceHeld = this.keysPressed.has('Space');
      const hotasThrRaw = hotasOut?.connected ? hotasOut.throttleRaw : null;
      const hotasFlying =
        Boolean(hotasOut?.connected) &&
        ((hotasThrRaw !== null && hotasThrRaw > 0.12) || Boolean(hotasOut?.boostHeld));
      const isFlying =
        mouseCruise || mouseBoost || shiftHeld || this.desktopCruiseLocked || (micEnabled && micBoost > 0.15) || hotasFlying;

      if (!isFlying) {
        this.supermanBoostHoldSec = 0;
        pose = 'hover';
        targetSpeedMps = 0;
        const hPitch = hotasOut?.connected ? hotasOut.pitch : 0;
        const hRoll = hotasOut?.connected ? hotasOut.roll : 0;
        const hYaw = hotasOut?.connected ? hotasOut.yaw : 0;
        hoverClimbMps = (this.keysPressed.has('KeyR') ? 22 : 0) - (this.keysPressed.has('KeyF') ? 22 : 0);
        // A/D and Left/Right (or HOTAS stick) turn around smoothly while hovering; Q/E strafe sideways
        hoverTurnRate =
          (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight') ? 1 : 0) -
          (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft') ? 1 : 0) +
          (Math.abs(hRoll) > 0.05 ? hRoll : hYaw);
        hoverDriftForwardMps =
          (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp') ? 22 : 0) -
          (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown') ? 22 : 0) -
          hPitch * 26;
        hoverDriftRightMps =
          (this.keysPressed.has('KeyE') ? 22 : 0) - (this.keysPressed.has('KeyQ') ? 22 : 0);
      } else {
        pose = 'superman';
        const kbPitch =
          (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown') ? 1 : 0) -
          (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp') ? 1 : 0);
        const kbRoll =
          (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight') ? 1 : 0) -
          (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft') ? 1 : 0);
        const kbYaw =
          (this.keysPressed.has('KeyE') ? 1 : 0) - (this.keysPressed.has('KeyQ') ? 1 : 0);

        const hPitch = hotasOut?.connected ? hotasOut.pitch : 0;
        const hRoll = hotasOut?.connected ? hotasOut.roll : 0;
        const hYaw = hotasOut?.connected ? hotasOut.yaw : 0;

        pitch = kbPitch !== 0 ? kbPitch : hPitch;
        roll = kbRoll !== 0 ? kbRoll : hRoll !== 0 ? hRoll : kbYaw !== 0 ? kbYaw : hYaw;
        yaw = kbYaw !== 0 ? kbYaw : hYaw;
        if (hotasOut?.connected && (Math.abs(hRoll) > 0.02 || Math.abs(hYaw) > 0.02 || Math.abs(hPitch) > 0.02)) {
          steerDeltaYaw -= hRoll * dt * 1.9 + hYaw * dt * 1.4;
          steerDeltaPitch += hPitch * dt * 1.5;
        }
        this._aimDir.set(0, 0, -1);

        const hotasBoost = Boolean(hotasOut?.boostHeld) || (hotasThrRaw !== null && hotasThrRaw > 0.85);
        const boostHeld =
          mouseBoost ||
          (mouseCruise && (ctrlHeld || spaceHeld)) ||
          (shiftHeld && (ctrlHeld || spaceHeld)) ||
          (this.desktopCruiseLocked && (ctrlHeld || spaceHeld)) ||
          hotasBoost;
        if (boostHeld) {
          boostNorm = 1;
          targetSpeedMps = computeRampedBoostMps(true, 1);
        } else if (
          hotasThrRaw !== null &&
          hotasThrRaw > 0.12 &&
          !mouseCruise &&
          !shiftHeld &&
          !this.desktopCruiseLocked &&
          !(micEnabled && micBoost > 0.15)
        ) {
          const cruiseFrac = THREE.MathUtils.clamp((hotasThrRaw - 0.12) / (0.85 - 0.12), 0, 1);
          boostNorm = micBoost;
          this.supermanBoostHoldSec = Math.max(0, this.supermanBoostHoldSec - dt * 5.0);
          targetSpeedMps = THREE.MathUtils.lerp(180 / 3.6, SUPERMAN_CRUISE_MPS, cruiseFrac);
        } else {
          boostNorm = micBoost;
          targetSpeedMps = computeRampedBoostMps(boostNorm > 0.65, boostNorm);
        }
      }
      this.lastBoostActive = pose === 'superman' && boostNorm > 0.65;
    }

    this.supermanPose = pose;
    const throttle = THREE.MathUtils.clamp(targetSpeedMps / SUPERMAN_BOOST_BASE_MPS, 0, 1);

    return {
      pitch,
      roll,
      yaw,
      throttle,
      superman: {
        active: true,
        pose,
        inVr,
        targetSpeedMps,
        aimDirLocal: this._aimDir.clone(),
        aimDirWorld: inVr && pose === 'superman' ? this._aimDirWorld.clone() : undefined,
        hoverTurnRate,
        hoverClimbMps,
        hoverDriftForwardMps,
        hoverDriftRightMps,
        boostNorm,
        desktopDirectLook: !inVr,
        steerDeltaYaw,
        steerDeltaPitch
      }
    };
  }

  private updateHoverHighlight(
    inVr: boolean,
    controls: ControlInputs,
    state: FlightState,
    vrPanelOnly: boolean
  ): void {
    if (this.hoveredControl) {
      for (const m of this.hoveredControl.highlightMeshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive) mat.emissive.setHex(0x000000);
      }
    }

    let hovered: InteractiveControl | null = null;
    if (this.activeGrabs.size > 0) {
      hovered = this.activeGrabs.values().next().value?.control ?? null;
    } else if (inVr) {
      hovered =
        this.raycastOrProximityFromController(1, vrPanelOnly) ??
        this.raycastOrProximityFromController(0, vrPanelOnly);
    } else {
      hovered = this.raycastFromCamera();
    }

    this.hoveredControl = hovered;
    if (hovered) {
      if (inVr && hovered.id !== this.lastHoveredId && this.activeGrabs.size === 0) {
        this.pulseHaptics(-1, 0.12, 12);
      }
      this.lastHoveredId = hovered.id;
      for (const m of hovered.highlightMeshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive) mat.emissive.setHex(0x0ea5e9);
      }
      this.activeStatusHint = `${hovered.label} — ${hovered.getStatus(controls, state)}`;
    } else {
      this.lastHoveredId = null;
      this.activeStatusHint = '';
    }

    if (!inVr) {
      if (this.activeGrabs.has(-1)) {
        this.domElement.style.cursor = 'grabbing';
      } else if (hovered) {
        this.domElement.style.cursor = 'pointer';
      } else if (this.lastHoveredPinIdx < 0) {
        this.domElement.style.cursor = '';
      }
    }
  }
}
