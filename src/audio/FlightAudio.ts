import * as THREE from 'three';
import { AircraftConfig, FlightState } from '../types';
import {
  AmbientAtcContext,
  AtcRole,
  buildAmbientAtcExchange,
  buildHeartOfGoldExchange
} from './AtcChatter';

export type { AtcRole };

interface AtcQueueItem {
  text: string;
  role: AtcRole;
  locationId: string;
  forceInMenu?: boolean;
  pauseAfterMs?: number;
}

function makeRadioDistortionCurve(amount = 14): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    // Gentle asymmetric AM aviation VHF radio warmth (crisp speech, zero harsh clipping)
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export class FlightAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  // Dedicated Aviation VHF AM Radio DSP Rack (360-2750Hz bandpass + warmth + compression + carrier hiss)
  private radioInputNode: GainNode | null = null;
  private radioMasterGain: GainNode | null = null;
  private radioCarrierGain: GainNode | null = null;
  private activeRadioSource: AudioBufferSourceNode | null = null;
  private decodedTtsCache = new Map<string, AudioBuffer>();
  private atcQueue: AtcQueueItem[] = [];
  private atcBusy = false;
  // Local /api/atc-tts neural middleware only runs on Vite dev server; static hosts (GitHub Pages) cleanly use browser voices without 404s
  private neuralApiAvailable = import.meta.env.DEV;
  private currentLocationId = 'sydney';
  private currentIsAustralia = true;
  private currentIsUk = false;
  private speakerSpin = 0;

  private stallOsc: OscillatorNode | null = null;
  private stallGain: GainNode | null = null;

  private isProp = true;
  private isHeartOfGold = false;
  private initialized = false;
  private paused = false;
  private atcEnabled = true;
  private guideVoiceEnabled = true;
  private atcCooldown = 21;
  private engineVolume = 0.45;
  private isAtcSpeaking = false;
  private isTourGuideSpeaking = false;
  private isWhaleEventActive = false;
  private whaleSpeechToken = 0;
  private activeWhaleUtter: SpeechSynthesisUtterance | null = null;
  private activeMarvinUtter: SpeechSynthesisUtterance | null = null;
  private whaleSpeechWatchdog: number | null = null;
  private activeWhaleWhistleOsc: OscillatorNode | null = null;
  private activeWhaleWhistleGain: GainNode | null = null;
  private tourGuideSource: AudioBufferSourceNode | null = null;
  private tourGuideToken = 0;
  private lastSonicBoomAt = 0;
  private lastHoverBrakeAt = 0;
  private lastPlaidWarpAt = -10;

  constructor() {
    // Pre-warm asynchronous browser speechSynthesis voice list (Chrome/Safari/Edge load it lazily)
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        window.speechSynthesis.getVoices();
      });
    }
  }

  public init(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.28;
    this.masterGain.connect(this.ctx.destination);

    // Multi-oscillator Engine Synthesis (warm combustion/turbine + sub rumble)
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 120;

    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = 'sine';
    this.engineSubOsc.frequency.value = 30;

    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineSubOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc.start();
    this.engineOsc2.start();
    this.engineSubOsc.start();

    // Broadband Pink-ish Wind / Jet Exhaust Noise Buffer
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.65;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    noiseSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);

    // Subtle rain canopy patter (shares the same pink noise buffer -> zero extra CPU!)
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1850;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    noiseSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);

    // Authentic Aviation VHF AM Radio DSP Rack (118-137 MHz cockpit headset chain)
    this.radioInputNode = this.ctx.createGain();
    this.radioInputNode.gain.value = 1.0;

    const radioHp = this.ctx.createBiquadFilter();
    radioHp.type = 'highpass';
    radioHp.frequency.value = 280;
    radioHp.Q.value = 0.7;

    const radioLp = this.ctx.createBiquadFilter();
    radioLp.type = 'lowpass';
    radioLp.frequency.value = 3050;
    radioLp.Q.value = 0.75;

    const radioPresence = this.ctx.createBiquadFilter();
    radioPresence.type = 'peaking';
    radioPresence.frequency.value = 1550;
    radioPresence.Q.value = 1.0;
    radioPresence.gain.value = 2.2;

    const radioShaper = this.ctx.createWaveShaper();
    radioShaper.curve = makeRadioDistortionCurve(4.2);
    radioShaper.oversample = '2x';

    const radioComp = this.ctx.createDynamicsCompressor();
    radioComp.threshold.value = -20;
    radioComp.knee.value = 14;
    radioComp.ratio.value = 4.5;
    radioComp.attack.value = 0.005;
    radioComp.release.value = 0.12;

    this.radioMasterGain = this.ctx.createGain();
    this.radioMasterGain.gain.value = 0.88;

    this.radioInputNode.connect(radioHp);
    radioHp.connect(radioLp);
    radioLp.connect(radioPresence);
    radioPresence.connect(radioShaper);
    radioShaper.connect(radioComp);
    radioComp.connect(this.radioMasterGain);
    this.radioMasterGain.connect(this.ctx.destination);

    // Subtle VHF carrier static bed (fades up gently only while an ATC transmission is open)
    const carrierBp = this.ctx.createBiquadFilter();
    carrierBp.type = 'bandpass';
    carrierBp.frequency.value = 1250;
    carrierBp.Q.value = 1.2;
    this.radioCarrierGain = this.ctx.createGain();
    this.radioCarrierGain.gain.value = 0;
    noiseSrc.connect(carrierBp);
    carrierBp.connect(this.radioCarrierGain);
    this.radioCarrierGain.connect(this.radioMasterGain);

    noiseSrc.start();

    // Stall Warning Horn
    this.stallOsc = this.ctx.createOscillator();
    this.stallOsc.type = 'square';
    this.stallOsc.frequency.value = 1380;
    this.stallGain = this.ctx.createGain();
    this.stallGain.gain.value = 0;
    this.stallOsc.connect(this.stallGain);
    this.stallGain.connect(this.masterGain);
    this.stallOsc.start();

    this.initialized = true;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.stopActiveAtc(true);
      this.cancelWhaleSpeech();
    }
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(paused ? 0.0 : 0.28, now, 0.06);
  }

  public setAtcEnabled(enabled: boolean): void {
    this.atcEnabled = enabled;
    if (!enabled) {
      this.stopActiveAtc(true);
    }
  }

  public setGuideVoiceEnabled(enabled: boolean): void {
    this.guideVoiceEnabled = enabled;
    if (!enabled) {
      this.stopTourGuide();
    }
  }

  public setLocationContext(locationId: string, isAustralia = false, isUk = false): void {
    this.currentLocationId = locationId;
    this.currentIsAustralia = isAustralia || locationId === 'sydney';
    this.currentIsUk = isUk;
  }

  private stopActiveAtc(clearQueue: boolean): void {
    if (clearQueue) this.atcQueue.length = 0;
    this.isAtcSpeaking = false;
    this.atcBusy = false;
    if (this.activeRadioSource) {
      try {
        this.activeRadioSource.stop();
      } catch {
        // already stopped
      }
      this.activeRadioSource = null;
    }
    if (this.ctx && this.radioCarrierGain) {
      this.radioCarrierGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public setEngineVolume(vol: number): void {
    this.engineVolume = THREE.MathUtils.clamp(vol, 0, 1);
  }

  public configureAircraft(config: AircraftConfig): void {
    this.isProp = config.propeller;
    this.isHeartOfGold = config.id === 'heart_of_gold';
    if (!this.engineOsc || !this.engineOsc2) return;
    if (this.isHeartOfGold) {
      this.engineOsc.type = 'sine';
      this.engineOsc2.type = 'triangle';
    } else if (this.isProp) {
      this.engineOsc.type = 'sawtooth';
      this.engineOsc2.type = 'triangle';
    } else {
      this.engineOsc.type = 'sine';
      this.engineOsc2.type = 'sawtooth';
    }
  }

  public playClick(kind: 'switch' | 'servo' = 'switch'): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (kind === 'servo') {
      // Short hydraulic/electric flap or gear actuator whirr
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(220, now + 0.16);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.23);
    } else {
      // Crisp mechanical cockpit toggle click
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.032);
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.042);
    }
  }

  public playTouchdown(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Tire chirp + suspension thump
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playGateChime(gateIndex: number, finished = false): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = finished ? [523.25, 659.25, 783.99, 1046.5] : [440 * Math.pow(1.06, gateIndex), 660 * Math.pow(1.06, gateIndex)];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + i * (finished ? 0.11 : 0.07);
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.32, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + (finished ? 0.45 : 0.24));
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + (finished ? 0.48 : 0.26));
    });
  }

  public playCatapultLaunch(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Steam piston burst + hydraulic shuttle roar
    const dur = 1.9;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      const env = Math.sin(Math.min(1, t * 8) * Math.PI * 0.5) * Math.pow(1 - t, 0.9);
      ch[i] = (Math.random() * 2 - 1) * env * 0.9;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(180, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 0.9);
    bp.frequency.exponentialRampToValueAtTime(320, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.7, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playWireArrest(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Metallic tailhook cable grab & hydraulic decelerator whine
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.65);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  public playWaterDrop(isRetardant = false): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Belly-tank door hydraulic thump
    const thump = this.ctx.createOscillator();
    const thumpG = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(125, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    thumpG.gain.setValueAtTime(0.45, now);
    thumpG.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    thump.connect(thumpG);
    thumpG.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.2);

    // Pressurized cascading water / slurry whoosh
    const dur = 1.3;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      const env = Math.sin(Math.min(1, t * 10) * Math.PI * 0.5) * Math.pow(1 - t, 0.75);
      ch[i] = (Math.random() * 2 - 1) * env * 0.85;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = isRetardant ? 1.1 : 0.75;
    bp.frequency.setValueAtTime(isRetardant ? 760 : 920, now);
    bp.frequency.exponentialRampToValueAtTime(isRetardant ? 200 : 250, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playFireHitSizzle(contained = false): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = 0.65;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      const env = Math.sin(Math.min(1, t * 6) * Math.PI * 0.5) * Math.pow(1 - t, 1.0);
      ch[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, now);
    bp.Q.value = 1.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.005, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);

    if (contained) {
      const notes = [587.33, 880.0];
      notes.forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = 'sine';
        const t0 = now + i * 0.1;
        osc.frequency.setValueAtTime(freq, t0);
        og.gain.setValueAtTime(0.28, t0);
        og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
        osc.connect(og);
        og.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.38);
      });
    }
  }

  public playWaterRefill(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = 0.55;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      const env = Math.sin(t * Math.PI);
      ch[i] = (Math.random() * 2 - 1) * env * 0.65;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(450, now);
    bp.frequency.exponentialRampToValueAtTime(1150, now + dur);
    bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.4, now);
    g.gain.exponentialRampToValueAtTime(0.005, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playRadioSquelch(kind: 'ptt' | 'tail' = 'tail', forceInMenu = false): void {
    if ((!forceInMenu && this.paused) || !this.ctx || !this.radioMasterGain) return;
    const now = this.ctx.currentTime;
    const dur = kind === 'ptt' ? 0.042 : 0.095;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const env = kind === 'ptt' ? 1 - i / ch.length : Math.pow(1 - i / ch.length, 0.7);
      ch[i] = (Math.random() * 2 - 1) * 0.28 * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = kind === 'ptt' ? 2150 : 1650;
    bp.Q.value = 2.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(kind === 'ptt' ? 0.22 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.radioMasterGain);
    src.start(now);
  }

  private pickNeuralVoice(role: AtcRole, locationId: string): { voice: string; rate: string; lang: string } {
    if (role === 'marvin') {
      return { voice: 'en-GB-RyanNeural', rate: '-12%', lang: 'en-GB' };
    }
    if (role === 'eddie') {
      return { voice: 'en-US-AndrewNeural', rate: '+8%', lang: 'en-US' };
    }
    const spin = this.speakerSpin;
    if (role === 'carrier') {
      const voices = ['en-US-BrianNeural', 'en-US-ChristopherNeural'];
      return { voice: voices[spin % voices.length], rate: '+5%', lang: 'en-US' };
    }
    if (this.currentIsAustralia || locationId === 'sydney') {
      if (role === 'tower') {
        return { voice: 'en-AU-WilliamMultilingualNeural', rate: '+4%', lang: 'en-AU' };
      }
      if (role === 'approach') {
        const voices = ['en-AU-NatashaNeural', 'en-NZ-MollyNeural'];
        return { voice: voices[spin % voices.length], rate: '+4%', lang: 'en-AU' };
      }
      if (role === 'pilot2') {
        const voices = ['en-NZ-MitchellNeural', 'en-GB-OliverNeural', 'en-US-AndrewNeural'];
        return { voice: voices[spin % voices.length], rate: '+3%', lang: 'en-AU' };
      }
      // Player / Zoom One pilot — distinct from Tower so they never sound like the same speaker!
      const pilotVoices = ['en-GB-OliverNeural', 'en-NZ-MitchellNeural', 'en-US-AndrewNeural'];
      return { voice: pilotVoices[(spin + 1) % pilotVoices.length], rate: '+3%', lang: 'en-AU' };
    }
    if (this.currentIsUk) {
      if (role === 'tower') {
        return { voice: 'en-GB-OliverNeural', rate: '+4%', lang: 'en-GB' };
      }
      if (role === 'approach') {
        return { voice: 'en-GB-HollieNeural', rate: '+4%', lang: 'en-GB' };
      }
      if (role === 'pilot2') {
        const voices = ['en-AU-WilliamMultilingualNeural', 'en-US-AndrewNeural', 'en-NZ-MitchellNeural'];
        return { voice: voices[spin % voices.length], rate: '+3%', lang: 'en-GB' };
      }
      const pilotVoices = ['en-US-AndrewNeural', 'en-AU-WilliamMultilingualNeural', 'en-NZ-MitchellNeural'];
      return { voice: pilotVoices[(spin + 1) % pilotVoices.length], rate: '+3%', lang: 'en-GB' };
    }
    if (locationId === 'alps' || locationId === 'tokyo') {
      if (role === 'tower') return { voice: 'en-GB-OliverNeural', rate: '+4%', lang: 'en-GB' };
      if (role === 'approach') return { voice: 'en-GB-HollieNeural', rate: '+4%', lang: 'en-GB' };
      if (role === 'pilot2') return { voice: 'en-AU-WilliamMultilingualNeural', rate: '+3%', lang: 'en-AU' };
      return { voice: 'en-US-AndrewNeural', rate: '+3%', lang: 'en-US' };
    }
    // US locations (SFO, NYC, Grand Canyon)
    if (role === 'tower') {
      const voices = ['en-US-AndrewNeural', 'en-US-BrianNeural'];
      return { voice: voices[spin % voices.length], rate: '+4%', lang: 'en-US' };
    }
    if (role === 'approach') {
      const voices = ['en-US-AvaNeural', 'en-US-EmmaNeural', 'en-US-AriaNeural'];
      return { voice: voices[spin % voices.length], rate: '+4%', lang: 'en-US' };
    }
    if (role === 'pilot2') {
      const voices = ['en-US-SteffanNeural', 'en-AU-WilliamMultilingualNeural', 'en-GB-OliverNeural'];
      return { voice: voices[spin % voices.length], rate: '+3%', lang: 'en-US' };
    }
    return { voice: 'en-US-SteffanNeural', rate: '+3%', lang: 'en-US' };
  }

  public speakAtc(phrase: string, role: AtcRole = 'tower', forceInMenu = false): void {
    if (!forceInMenu && (this.paused || !this.atcEnabled)) return;
    if (forceInMenu) {
      this.init();
      this.stopActiveAtc(true);
    }
    if (this.atcQueue.length >= 4) return;
    this.atcQueue.push({ text: phrase, role, locationId: this.currentLocationId, forceInMenu });
    this.drainAtcQueue();
  }

  public speakAtcExchange(
    lines: Array<{ text: string; role: AtcRole; pauseAfterMs?: number }>,
    forceInMenu = false
  ): void {
    if (!forceInMenu && (this.paused || !this.atcEnabled)) return;
    if (forceInMenu) {
      this.init();
      this.stopActiveAtc(true);
    }
    if (this.atcQueue.length > 1) return;
    this.speakerSpin = (this.speakerSpin + 1) % 12;
    for (const item of lines) {
      this.atcQueue.push({
        text: item.text,
        role: item.role,
        locationId: this.currentLocationId,
        forceInMenu,
        pauseAfterMs: item.pauseAfterMs ?? 320
      });
    }
    this.drainAtcQueue();
  }

  private async drainAtcQueue(): Promise<void> {
    if (this.atcBusy || this.atcQueue.length === 0) return;
    const next = this.atcQueue.shift()!;
    if (!next.forceInMenu && (this.paused || !this.atcEnabled)) {
      this.atcQueue.length = 0;
      return;
    }

    this.atcBusy = true;
    try {
      const playedNeural = await this.tryPlayNeuralAtc(next);
      if (!playedNeural) {
        await this.playFallbackBrowserAtc(next);
      }
    } finally {
      this.isAtcSpeaking = false;
      if (this.ctx && this.radioCarrierGain) {
        this.radioCarrierGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      }
      const gap = next.pauseAfterMs ?? 240;
      window.setTimeout(() => {
        this.atcBusy = false;
        this.drainAtcQueue();
      }, gap);
    }
  }

  private async tryPlayNeuralAtc(item: AtcQueueItem): Promise<boolean> {
    if (!this.neuralApiAvailable || !this.ctx || !this.radioInputNode || !this.radioCarrierGain) {
      return false;
    }
    const { voice, rate } = this.pickNeuralVoice(item.role, item.locationId);
    const cacheKey = `${voice}|${rate}|${item.text}`;

    try {
      let audioBuf = this.decodedTtsCache.get(cacheKey);
      if (!audioBuf) {
        const res = await fetch('/api/atc-tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: item.text, voice, rate })
        });
        if (!res.ok) {
          if (res.status === 404 || res.status === 405) {
            // Static production deployment without Vite TTS middleware -> remember to skip network retries
            this.neuralApiAvailable = false;
          }
          return false;
        }
        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength < 200) return false;
        audioBuf = await this.ctx.decodeAudioData(arrayBuf);
        if (this.decodedTtsCache.size >= 80) {
          const oldest = this.decodedTtsCache.keys().next().value;
          if (oldest) this.decodedTtsCache.delete(oldest);
        }
        this.decodedTtsCache.set(cacheKey, audioBuf);
      }

      if (!item.forceInMenu && (this.paused || !this.atcEnabled)) return true;
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }

      this.isAtcSpeaking = true;
      this.playRadioSquelch('ptt', item.forceInMenu);
      this.radioCarrierGain.gain.setTargetAtTime(0.034, this.ctx.currentTime, 0.025);

      await new Promise<void>((resolve) => {
        if (!this.ctx || !this.radioInputNode) {
          resolve();
          return;
        }
        const src = this.ctx.createBufferSource();
        src.buffer = audioBuf!;
        src.connect(this.radioInputNode);
        this.activeRadioSource = src;
        src.onended = () => {
          if (this.activeRadioSource === src) this.activeRadioSource = null;
          this.playRadioSquelch('tail', item.forceInMenu);
          resolve();
        };
        src.start(this.ctx.currentTime + 0.045);
      });
      return true;
    } catch {
      return false;
    }
  }

  private pickBestBrowserVoice(langPref: string, role: AtcRole): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    const legacyRoboticRe =
      /\b(david|zira|mark|james|catherine|george|hazel|susan|richard|sean|linda|heera|ravi|fred|albert|ralph|kathy|zarvox|trinoids|whisper|boing|bubbles|cellos|jester|bad news|good news|espeak)\b/i;
    const goodLocalMacRe =
      /\b(karen|lee|daniel|samantha|moira|tessa|oliver|serena|alex|ava|allison|tom|aaron|nicky|arthur|martha|gordon|matilda)\b/i;
    const femaleHintRe =
      /\b(natasha|aria|ava|emma|jenny|sonia|hollie|molly|karen|samantha|moira|tessa|serena|allison|nicky|martha|matilda|female|woman)\b/i;
    const maleHintRe =
      /\b(william|andrew|brian|steffan|christopher|guy|oliver|mitchell|daniel|lee|alex|tom|aaron|arthur|gordon|male|man)\b/i;

    const scored: Array<{ v: SpeechSynthesisVoice; sc: number }> = [];
    for (const v of voices) {
      if (!v.lang.toLowerCase().startsWith('en')) continue;
      const name = v.name.toLowerCase();
      let s = 10;

      // Strongly prioritize true neural / online / Google / Enhanced voices OVER local robotic SAPI voices!
      const isNeuralOrOnline =
        name.includes('natural') || name.includes('online') || name.includes('neural');
      if (isNeuralOrOnline) s += 130;
      else if (name.includes('premium') || name.includes('enhanced') || name.includes('siri')) s += 105;
      else if (name.includes('google')) s += 95;
      else if (goodLocalMacRe.test(name)) s += 55;

      // Heavily penalize robotic legacy Windows SAPI / novelty voices (e.g. Microsoft James/David/Zira)
      if (!isNeuralOrOnline && legacyRoboticRe.test(name)) {
        s -= 95;
      }

      // Accent preference (important, but never enough to override a neural voice with a robotic SAPI voice!)
      if (v.lang.toLowerCase().startsWith(langPref.toLowerCase())) s += 26;
      else if (this.currentIsAustralia && /^(en-au|en-nz|en-gb)/i.test(v.lang)) s += 14;
      else if (this.currentIsUk && /^(en-gb|en-ie|en-au)/i.test(v.lang)) s += 14;

      if (role === 'approach' && femaleHintRe.test(name)) s += 16;
      if (role === 'marvin' && /^(en-gb|en-au)/i.test(v.lang) && maleHintRe.test(name)) s += 28;
      if (role === 'eddie' && maleHintRe.test(name)) s += 16;
      if ((role === 'tower' || role === 'carrier' || role === 'pilot' || role === 'pilot2') && maleHintRe.test(name)) {
        s += 14;
      }

      scored.push({ v, sc: s });
    }

    if (scored.length === 0) return null;
    scored.sort((a, b) => b.sc - a.sc);

    // Pick distinct top high-quality voices across roles so Pilot & Tower don't sound identical!
    const topScore = scored[0].sc;
    const topTier = scored.filter((item) => item.sc >= topScore - 18);
    if (topTier.length > 1) {
      const roleOffset =
        role === 'tower' ? 0 : role === 'pilot' ? 1 : role === 'pilot2' ? 2 : role === 'approach' ? 0 : 1;
      return topTier[(this.speakerSpin + roleOffset) % topTier.length].v;
    }
    return scored[0].v;
  }

  private playFallbackBrowserAtc(item: AtcQueueItem): Promise<void> {
    return new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      try {
        const { lang } = this.pickNeuralVoice(item.role, item.locationId);
        const utter = new SpeechSynthesisUtterance(item.text);
        const bestVoice = this.pickBestBrowserVoice(lang, item.role);
        if (bestVoice) utter.voice = bestVoice;
        const isBridgeVoice = item.role === 'marvin' || item.role === 'eddie';
        if (item.role === 'marvin') {
          utter.rate = 0.84;
          utter.pitch = 0.78;
        } else if (item.role === 'eddie') {
          utter.rate = 1.12;
          utter.pitch = 1.08;
        } else {
          utter.rate = item.role === 'carrier' ? 1.04 : 1.01;
          utter.pitch = 1.0;
        }
        utter.volume = 0.95;

        this.isAtcSpeaking = true;
        if (item.role === 'eddie') {
          this.playDoorSighChime();
        } else if (!isBridgeVoice) {
          this.playRadioSquelch('ptt', item.forceInMenu);
          if (this.ctx && this.radioCarrierGain) {
            this.radioCarrierGain.gain.setTargetAtTime(0.024, this.ctx.currentTime, 0.03);
          }
        }

        const finish = () => {
          if (!isBridgeVoice) this.playRadioSquelch('tail', item.forceInMenu);
          resolve();
        };
        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);
      } catch {
        resolve();
      }
    });
  }

  public stopTourGuide(): void {
    this.tourGuideToken++;
    this.isTourGuideSpeaking = false;
    if (this.tourGuideSource) {
      try {
        this.tourGuideSource.stop();
      } catch {
        // already stopped
      }
      this.tourGuideSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public async speakTourGuide(
    text: string,
    onStart?: () => void,
    onEnd?: () => void,
    force = false
  ): Promise<void> {
    if (!force && (this.paused || !this.guideVoiceEnabled)) return;
    this.init();
    this.stopTourGuide();
    this.stopActiveAtc(false);

    const token = ++this.tourGuideToken;
    this.isTourGuideSpeaking = true;
    onStart?.();

    const voice = this.currentIsAustralia
      ? 'en-AU-NatashaNeural'
      : this.currentIsUk
      ? 'en-GB-SoniaNeural'
      : 'en-US-AriaNeural';
    const langPref = this.currentIsAustralia ? 'en-AU' : this.currentIsUk ? 'en-GB' : 'en-US';

    try {
      let playedNeural = false;
      if (this.neuralApiAvailable && this.ctx && this.masterGain) {
        try {
          if (this.ctx.state === 'suspended') {
            await this.ctx.resume().catch(() => {});
          }
          const cacheKey = `guide|${voice}|${text}`;
          let audioBuf = this.decodedTtsCache.get(cacheKey);
          if (!audioBuf) {
            const res = await fetch('/api/atc-tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text, voice, rate: '+0%' })
            });
            if (!res.ok) {
              if (res.status === 404 || res.status === 405) {
                this.neuralApiAvailable = false;
              }
            } else {
              const arrayBuf = await res.arrayBuffer();
              if (arrayBuf.byteLength >= 200) {
                audioBuf = await this.ctx.decodeAudioData(arrayBuf);
                if (this.decodedTtsCache.size >= 80) {
                  const oldest = this.decodedTtsCache.keys().next().value;
                  if (oldest) this.decodedTtsCache.delete(oldest);
                }
                this.decodedTtsCache.set(cacheKey, audioBuf);
              }
            }
          }

          if (audioBuf && this.tourGuideToken === token && this.ctx && this.masterGain) {
            playedNeural = true;
            await new Promise<void>((resolve) => {
              if (this.tourGuideToken !== token || !this.ctx || !this.masterGain) {
                resolve();
                return;
              }
              const src = this.ctx.createBufferSource();
              src.buffer = audioBuf!;
              // Connect straight to masterGain (crystal clear narrator — NO VHF bandpass or static!)
              src.connect(this.masterGain);
              this.tourGuideSource = src;
              src.onended = () => {
                if (this.tourGuideSource === src) this.tourGuideSource = null;
                resolve();
              };
              src.start(this.ctx.currentTime + 0.02);
            });
          }
        } catch {
          playedNeural = false;
        }
      }

      if (!playedNeural && this.tourGuideToken === token) {
        await new Promise<void>((resolve) => {
          if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
            resolve();
            return;
          }
          try {
            const utter = new SpeechSynthesisUtterance(text);
            const bestVoice = this.pickBestBrowserVoice(langPref, 'approach');
            if (bestVoice) utter.voice = bestVoice;
            utter.rate = 1.0;
            utter.pitch = 1.0;
            utter.volume = 0.96;
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            window.speechSynthesis.speak(utter);
          } catch {
            resolve();
          }
        });
      }
    } finally {
      if (this.tourGuideToken === token) {
        this.isTourGuideSpeaking = false;
        onEnd?.();
      }
    }
  }

  public tickAmbientAtc(dt: number, ctx: AmbientAtcContext): void {
    if (
      this.paused ||
      !this.atcEnabled ||
      !this.initialized ||
      this.atcBusy ||
      this.isTourGuideSpeaking ||
      this.isWhaleEventActive
    ) {
      return;
    }
    this.atcCooldown -= dt;
    if (this.atcCooldown > 0) return;
    this.atcCooldown = ctx.isHeartOfGold ? 54 + Math.random() * 42 : 66 + Math.random() * 48;

    const exchange = ctx.isHeartOfGold ? buildHeartOfGoldExchange(ctx) : buildAmbientAtcExchange(ctx);
    this.speakAtcExchange(exchange);
  }

  private playDoorSighChime(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, now + i * 0.09);
      g.gain.setValueAtTime(0.001, now + i * 0.09);
      g.gain.linearRampToValueAtTime(0.11, now + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.22);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(now + i * 0.09);
      o.stop(now + i * 0.09 + 0.24);
    });
  }

  public speakMarvin(text: string, force = false): void {
    if (!force && (this.paused || !this.guideVoiceEnabled)) return;
    this.init();
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      if (force) window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      this.activeMarvinUtter = utter;
      const bestVoice = this.pickBestBrowserVoice('en-GB', 'marvin');
      if (bestVoice) utter.voice = bestVoice;
      utter.rate = 0.84;
      utter.pitch = 0.78;
      utter.volume = 0.96;
      this.isTourGuideSpeaking = true;
      utter.onend = () => {
        if (this.activeMarvinUtter === utter) this.activeMarvinUtter = null;
        this.isTourGuideSpeaking = false;
      };
      utter.onerror = () => {
        if (this.activeMarvinUtter === utter) this.activeMarvinUtter = null;
        this.isTourGuideSpeaking = false;
      };
      window.speechSynthesis.speak(utter);
    } catch {
      this.activeMarvinUtter = null;
      this.isTourGuideSpeaking = false;
    }
  }

  private pickWhaleVoice(isPetunia: boolean): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    const roboticRe = /\b(david|zira|mark|james|george|hazel|richard|espeak|fred|albert|ralph|kathy|zarvox|trinoids|whisper|boing|bubbles|cellos|jester)\b/i;
    const warmNameRe = /\b(ryan|oliver|libby|sonia|natasha|jenny|aria|ava|emma|guy|andrew|brian|daniel|samantha|karen|moira|serena|william|lee|tessa|arthur|martha)\b/i;
    const dryBritRe = /\b(ryan|oliver|george|daniel|arthur|sonia|libby|serena|martha|karen|william)\b/i;

    const scoreVoice = (v: SpeechSynthesisVoice, forPetunia: boolean): number => {
      if (!v.lang.toLowerCase().startsWith('en')) return -999;
      const name = v.name.toLowerCase();
      const lang = v.lang.toLowerCase();
      let s = 10;

      const isNeural = name.includes('natural') || name.includes('online') || name.includes('neural');
      if (isNeural) s += 150;
      else if (name.includes('premium') || name.includes('enhanced') || name.includes('siri')) s += 120;
      else if (name.includes('google uk english') || name.includes('google us english')) s += 110;
      else if (name.includes('google')) s += 95;

      if (!isNeural && roboticRe.test(name)) {
        s -= 150;
      }

      if (forPetunia) {
        if (lang.startsWith('en-gb')) s += 38;
        else if (lang.startsWith('en-au')) s += 26;
        else if (lang.startsWith('en-us')) s += 12;
        if (dryBritRe.test(name)) s += 28;
      } else {
        if (lang.startsWith('en-gb') || lang.startsWith('en-au') || lang.startsWith('en-us')) s += 24;
        if (warmNameRe.test(name)) s += 35;
      }
      return s;
    };

    const whaleRanked = voices
      .filter((v) => v.lang.toLowerCase().startsWith('en'))
      .map((v) => ({ v, sc: scoreVoice(v, false) }))
      .sort((a, b) => b.sc - a.sc);
    if (!whaleRanked.length) return null;

    if (!isPetunia) {
      return whaleRanked[0].v;
    }

    const whaleVoiceName = whaleRanked[0].v.name;
    const petuniaRanked = voices
      .filter((v) => v.lang.toLowerCase().startsWith('en'))
      .map((v) => ({ v, sc: scoreVoice(v, true) }))
      .sort((a, b) => b.sc - a.sc);

    // Pick a distinct quality voice for the Bowl of Petunias if available
    const distinct = petuniaRanked.find((item) => item.v.name !== whaleVoiceName && item.sc > 40);
    return distinct ? distinct.v : petuniaRanked[0].v;
  }

  public beginWhaleEvent(): void {
    this.init();
    this.stopActiveAtc(true);
    this.stopTourGuide();
    this.cancelWhaleSpeech();
    this.isWhaleEventActive = true;
  }

  public endWhaleEvent(): void {
    this.isWhaleEventActive = false;
    this.stopWhaleDiveWhistle();
  }

  public stopWhaleDiveWhistle(): void {
    const osc = this.activeWhaleWhistleOsc;
    const gain = this.activeWhaleWhistleGain;
    this.activeWhaleWhistleOsc = null;
    this.activeWhaleWhistleGain = null;
    if (!osc || !gain || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.015);
      osc.stop(now + 0.08);
    } catch {
      // already stopped
    }
  }

  public cancelWhaleSpeech(): void {
    this.whaleSpeechToken++;
    if (this.whaleSpeechWatchdog !== null) {
      window.clearTimeout(this.whaleSpeechWatchdog);
      this.whaleSpeechWatchdog = null;
    }
    this.activeWhaleUtter = null;
    this.stopWhaleDiveWhistle();
    this.isWhaleEventActive = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancel errors
      }
    }
  }

  public speakWhaleLine(
    text: string,
    isPetunia: boolean,
    onDone: () => void,
    opts?: { rate?: number; pitch?: number }
  ): void {
    const token = ++this.whaleSpeechToken;
    if (this.whaleSpeechWatchdog !== null) {
      window.clearTimeout(this.whaleSpeechWatchdog);
      this.whaleSpeechWatchdog = null;
    }

    let finished = false;
    const finishOnce = () => {
      if (finished || token !== this.whaleSpeechToken) return;
      finished = true;
      if (this.whaleSpeechWatchdog !== null) {
        window.clearTimeout(this.whaleSpeechWatchdog);
        this.whaleSpeechWatchdog = null;
      }
      this.activeWhaleUtter = null;
      onDone();
    };

    const wordCount = Math.max(1, text.trim().split(/\s+/).length);
    if (
      this.paused ||
      !this.guideVoiceEnabled ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      const silentMs = Math.round(Math.max(1150, wordCount * 280 + 450));
      this.whaleSpeechWatchdog = window.setTimeout(finishOnce, silentMs);
      return;
    }

    this.init();
    try {
      // Do NOT call speechSynthesis.cancel() between sequential beats:
      // beginWhaleEvent() already cancelled stale speech, and waiting for onend
      // avoids Chromium's same-tick cancel+speak drop race!
      const utter = new SpeechSynthesisUtterance(text);
      this.activeWhaleUtter = utter;
      const bestVoice = this.pickWhaleVoice(isPetunia);
      if (bestVoice) utter.voice = bestVoice;
      utter.rate = opts?.rate ?? (isPetunia ? 0.98 : 1.14);
      utter.pitch = opts?.pitch ?? (isPetunia ? 0.88 : 1.10);
      utter.volume = isPetunia ? 0.95 : 0.96;
      utter.onend = finishOnce;
      utter.onerror = finishOnce;

      const watchdogMs = Math.round(Math.max(3800, wordCount * 580 + 2200));
      this.whaleSpeechWatchdog = window.setTimeout(finishOnce, watchdogMs);
      window.speechSynthesis.speak(utter);
    } catch {
      const fallbackMs = Math.round(Math.max(1150, wordCount * 280 + 450));
      this.whaleSpeechWatchdog = window.setTimeout(finishOnce, fallbackMs);
    }
  }

  /**
   * BBC Radiophonic Workshop-style Infinite Improbability Drive jump SFX:
   * Bubbling quantum arpeggio + sweeping phase shimmer + crystalline "Normality Restored" bell chord!
   */
  public playImprobabilityJump(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [261.6, 392.0, 523.3, 440.0, 659.3, 587.3, 880.0, 1046.5, 784.0, 1318.5];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t0 = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * (0.94 + Math.random() * 0.14), t0);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, t0 + 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });

    // Shimmering "Normality Restored" bell chord
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => {
      if (!this.ctx || !this.masterGain) return;
      const bell = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(f, now + 0.92);
      bg.gain.setValueAtTime(0.001, now + 0.92);
      bg.gain.linearRampToValueAtTime(0.11, now + 0.96);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 2.25);
      bell.connect(bg);
      bg.connect(this.masterGain);
      bell.start(now + 0.92);
      bell.stop(now + 2.3);
    });
  }

  /**
   * Soft mournful deep whale moan played briefly when the whale materializes.
   */
  public playWhaleSpawnMoan(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const moan = this.ctx.createOscillator();
    moan.type = 'triangle';
    moan.frequency.setValueAtTime(165, now);
    moan.frequency.exponentialRampToValueAtTime(92, now + 1.45);
    const mg = this.ctx.createGain();
    mg.gain.setValueAtTime(0.001, now);
    mg.gain.linearRampToValueAtTime(0.085, now + 0.25);
    mg.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    const mlp = this.ctx.createBiquadFilter();
    mlp.type = 'lowpass';
    mlp.frequency.value = 340;
    moan.connect(mlp);
    mlp.connect(mg);
    mg.connect(this.masterGain);
    moan.start(now);
    moan.stop(now + 1.55);
  }

  /**
   * Classic comedic descending Doppler whistle played ONLY during Beat 4 ("Hello ground!" dive).
   */
  public playWhaleDiveWhistle(durationSec = 2.6): void {
    this.stopWhaleDiveWhistle();
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = THREE.MathUtils.clamp(durationSec, 1.0, 6.0);

    const whistle = this.ctx.createOscillator();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(860, now);
    whistle.frequency.exponentialRampToValueAtTime(145, now + dur);
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.001, now);
    wg.gain.linearRampToValueAtTime(0.085, now + 0.16);
    wg.gain.linearRampToValueAtTime(0.115, now + dur * 0.85);
    wg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    whistle.connect(wg);
    wg.connect(this.masterGain);
    whistle.onended = () => {
      if (this.activeWhaleWhistleOsc === whistle) {
        this.activeWhaleWhistleOsc = null;
        this.activeWhaleWhistleGain = null;
      }
    };
    this.activeWhaleWhistleOsc = whistle;
    this.activeWhaleWhistleGain = wg;
    whistle.start(now);
    whistle.stop(now + dur + 0.05);
  }

  /**
   * Graphic multi-layered whale impact splat + seismic crater boom!
   */
  public playWhaleImpactSplat(): void {
    this.stopWhaleDiveWhistle();
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Massive seismic crater sub-boom
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(52, now);
    sub.frequency.exponentialRampToValueAtTime(18, now + 0.72);
    const subG = this.ctx.createGain();
    subG.gain.setValueAtTime(0.75, now);
    subG.gain.exponentialRampToValueAtTime(0.005, now + 0.78);
    sub.connect(subG);
    subG.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.82);

    // 2. Wet resonant bandpass splatter burst
    const dur = 0.85;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      const env = Math.sin(Math.min(1, t * 24) * Math.PI * 0.5) * Math.pow(1 - t, 1.3);
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const splat = this.ctx.createBufferSource();
    splat.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(980, now);
    bp.frequency.exponentialRampToValueAtTime(190, now + dur);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.58, now);
    sg.gain.exponentialRampToValueAtTime(0.008, now + dur);
    splat.connect(bp);
    bp.connect(sg);
    sg.connect(this.masterGain);
    splat.start(now);

    // 3. Squelchy pitch-drop crunch
    const squelch = this.ctx.createOscillator();
    squelch.type = 'sawtooth';
    squelch.frequency.setValueAtTime(240, now);
    squelch.frequency.exponentialRampToValueAtTime(42, now + 0.32);
    const sqLp = this.ctx.createBiquadFilter();
    sqLp.type = 'lowpass';
    sqLp.frequency.setValueAtTime(750, now);
    sqLp.frequency.exponentialRampToValueAtTime(110, now + 0.32);
    const sqG = this.ctx.createGain();
    sqG.gain.setValueAtTime(0.32, now);
    sqG.gain.exponentialRampToValueAtTime(0.005, now + 0.35);
    squelch.connect(sqLp);
    sqLp.connect(sqG);
    sqG.connect(this.masterGain);
    squelch.start(now);
    squelch.stop(now + 0.38);
  }

  /**
   * Crisp terracotta pot shatter + ceramic tinks when the Bowl of Petunias lands after its line.
   */
  public playPetuniaShatter(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const pt = this.ctx.currentTime;
    const potBuf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * 0.28), this.ctx.sampleRate);
    const pch = potBuf.getChannelData(0);
    for (let i = 0; i < pch.length; i++) {
      const t = i / pch.length;
      pch[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.5);
    }
    const potSrc = this.ctx.createBufferSource();
    potSrc.buffer = potBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1850;
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.38, pt);
    pg.gain.exponentialRampToValueAtTime(0.004, pt + 0.28);
    potSrc.connect(hp);
    hp.connect(pg);
    pg.connect(this.masterGain);
    potSrc.start(pt);
    [2150, 2940, 3420].forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const tink = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      tink.type = 'triangle';
      tink.frequency.setValueAtTime(f, pt + idx * 0.045);
      tg.gain.setValueAtTime(0.09, pt + idx * 0.045);
      tg.gain.exponentialRampToValueAtTime(0.001, pt + idx * 0.045 + 0.14);
      tink.connect(tg);
      tg.connect(this.masterGain);
      tink.start(pt + idx * 0.045);
      tink.stop(pt + idx * 0.045 + 0.16);
    });
  }

  public playThunder(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    // Slight realistic speed-of-sound delay after lightning flash
    const delay = 0.45 + Math.random() * 0.9;
    const start = this.ctx.currentTime + delay;
    const dur = 2.6;
    const bufSize = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufSize; i++) {
      const t = i / bufSize;
      const env = Math.sin(Math.min(1, t * 4) * Math.PI * 0.5) * Math.pow(1 - t, 1.55);
      last = last * 0.92 + (Math.random() * 2 - 1) * 0.25;
      ch[i] = last * env * 2.2;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, start);
    lp.frequency.exponentialRampToValueAtTime(48, start + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.65, start);
    g.gain.exponentialRampToValueAtTime(0.01, start + dur);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(start);
  }

  public playSonicBoom(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSonicBoomAt < 2.5) return;
    this.lastSonicBoomAt = now;

    // Deep sub-bass punch
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.38);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.65, now);
    subGain.gain.exponentialRampToValueAtTime(0.008, now + 0.42);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.44);

    // Filtered pressure crack burst
    const dur = 0.28;
    const bufSize = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      const t = i / bufSize;
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.2);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(650, now);
    bp.frequency.exponentialRampToValueAtTime(190, now + dur);
    bp.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.008, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playHoverBrake(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHoverBrakeAt < 1.5) return;
    this.lastHoverBrakeAt = now;

    const dur = 0.45;
    const bufSize = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      const t = i / bufSize;
      ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * 0.9;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.30, now);
    g.gain.exponentialRampToValueAtTime(0.008, now + dur);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  /**
   * Spaceballs "Ludicrous Speed — Gone to Plaid!" retro sci-fi hyperdrive sound effect.
   * Rising sawtooth/triangle shimmer chord + resonant bandpass noise whoosh + bright plaid chime.
   */
  public playLudicrousPlaidWarp(): void {
    if (this.paused || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPlaidWarpAt < 4.0) return;
    this.lastPlaidWarpAt = now;

    const dur = 1.85;
    const out = this.ctx.createGain();
    out.gain.setValueAtTime(0.001, now);
    out.gain.linearRampToValueAtTime(0.26, now + 0.22);
    out.gain.exponentialRampToValueAtTime(0.001, now + dur);
    out.connect(this.masterGain);

    // Rising hyperdrive shimmer chord (sawtooth + detuned triangle)
    const freqs: Array<[OscillatorType, number, number, number]> = [
      ['sawtooth', 140, 880, 0.14],
      ['triangle', 210, 1320, 0.16],
      ['sine', 105, 520, 0.20]
    ];
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, now);
    lp.frequency.exponentialRampToValueAtTime(3400, now + 0.85);
    lp.frequency.exponentialRampToValueAtTime(720, now + dur);
    lp.connect(out);

    for (const [type, f0, f1, amp] of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + 0.95);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.4, now + dur);
      const og = this.ctx.createGain();
      og.gain.value = amp;
      osc.connect(og);
      og.connect(lp);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }

    // Sweeping resonant noise whoosh
    const bufSize = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(320, now);
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.9);
    bp.frequency.exponentialRampToValueAtTime(380, now + dur);
    const ng = this.ctx.createGain();
    ng.gain.value = 0.28;
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(out);
    noise.start(now);
    noise.stop(now + dur + 0.05);

    // Playful bright plaid-engage sparkle chime
    const chime = this.ctx.createOscillator();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(660, now + 0.12);
    chime.frequency.setValueAtTime(990, now + 0.26);
    chime.frequency.setValueAtTime(1320, now + 0.40);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now + 0.10);
    cg.gain.linearRampToValueAtTime(0.14, now + 0.14);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    chime.connect(cg);
    cg.connect(this.masterGain);
    chime.start(now + 0.10);
    chime.stop(now + 0.90);
  }

  public update(
    state: FlightState,
    suppressEngineForMic: boolean,
    isCranking = false,
    rainIntensity = 0,
    supermanMode = false,
    supermanBoost = false
  ): void {
    if (
      this.paused ||
      !this.initialized ||
      !this.ctx ||
      !this.engineOsc ||
      !this.engineOsc2 ||
      !this.engineSubOsc ||
      !this.engineGain ||
      !this.engineFilter ||
      !this.windGain ||
      !this.windFilter ||
      !this.stallGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const rpm = THREE.MathUtils.clamp(state.engineRpmNorm, 0, 1.3);
    const micDuck = suppressEngineForMic ? 0.32 : 1.0;
    const atcDuck = this.isAtcSpeaking || this.isTourGuideSpeaking || this.isWhaleEventActive ? 0.38 : 1.0;
    const engScale = this.engineVolume * micDuck * atcDuck;

    if (supermanMode) {
      // Pure superhero wind rush — silence mechanical prop/jet engine oscillators!
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      const kmh = state.airspeedMps * 3.6;
      const speedNorm = THREE.MathUtils.clamp(kmh / 2000, 0, 1.1);
      const freq =
        kmh < 500
          ? THREE.MathUtils.lerp(180, 440, kmh / 500)
          : kmh < 1000
          ? THREE.MathUtils.lerp(440, 780, (kmh - 500) / 500)
          : kmh <= 2000
          ? THREE.MathUtils.lerp(780, 1450, (kmh - 1000) / 1000)
          : THREE.MathUtils.lerp(1450, 1650, Math.min(1, (kmh - 2000) / 120000));
      const windLevel =
        kmh < 500
          ? THREE.MathUtils.lerp(0.012, 0.16, kmh / 500)
          : kmh < 1000
          ? THREE.MathUtils.lerp(0.16, 0.30, (kmh - 500) / 500)
          : kmh <= 2000
          ? THREE.MathUtils.lerp(0.30, 0.52, (kmh - 1000) / 1000)
          : THREE.MathUtils.lerp(0.52, 0.56, Math.min(1, (kmh - 2000) / 120000));
      this.windFilter.frequency.setTargetAtTime(freq + (supermanBoost ? 140 : 0), now, 0.08);
      this.windGain.gain.setTargetAtTime(
        Math.min(0.62, windLevel * (0.25 + this.engineVolume * 0.75) * (0.85 + speedNorm * 0.15)) *
          micDuck *
          atcDuck,
        now,
        0.08
      );
      if (this.rainGain) {
        this.rainGain.gain.setTargetAtTime(
          THREE.MathUtils.clamp(rainIntensity, 0, 1) * 0.22 * micDuck,
          now,
          0.15
        );
      }
      this.stallGain.gain.setTargetAtTime(0, now, 0.04);
      return;
    }

    if (this.isHeartOfGold) {
      // Smooth futuristic Heart of Gold Quantum Improbability Hum (subtle Brownian wobble!)
      const wobble = Math.sin(now * 3.1) * 4.5 + Math.cos(now * 7.3) * 2.2;
      const baseFreq = state.afterburnerActive ? 148 + rpm * 120 : 62 + rpm * 86;
      this.engineOsc.frequency.setTargetAtTime(baseFreq + wobble, now, 0.08);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.498 - wobble * 0.5, now, 0.08);
      this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(state.afterburnerActive ? 1450 : 480 + rpm * 420, now, 0.1);
      const humGain = state.engineRunning
        ? (state.afterburnerActive ? 0.18 : 0.065 + rpm * 0.095) * engScale
        : 0;
      this.engineGain.gain.setTargetAtTime(humGain, now, 0.08);
    } else if (isCranking && !state.engineRunning) {
      // Rhythmic starter motor chug-chug-chug!
      const chug = 0.55 + 0.45 * Math.sin(now * 28);
      this.engineOsc.frequency.setTargetAtTime(28 + chug * 16, now, 0.03);
      this.engineOsc2.frequency.setTargetAtTime(56 + chug * 20, now, 0.03);
      this.engineSubOsc.frequency.setTargetAtTime(24, now, 0.04);
      this.engineFilter.frequency.setTargetAtTime(220, now, 0.04);
      this.engineGain.gain.setTargetAtTime(0.24 * chug * Math.max(0.15, this.engineVolume), now, 0.03);
    } else if (this.isProp) {
      const freq = 34 + rpm * 105;
      this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
      this.engineOsc2.frequency.setTargetAtTime(freq * 1.98, now, 0.06);
      this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.06);
      this.engineFilter.frequency.setTargetAtTime(160 + rpm * 480, now, 0.08);
      this.engineGain.gain.setTargetAtTime((rpm > 0.02 ? 0.14 + rpm * 0.24 : 0) * engScale, now, 0.08);
    } else {
      // Fighter jet twin-turbofan whine + deep core rumble
      const whine = 280 + rpm * 760;
      this.engineOsc.frequency.setTargetAtTime(whine, now, 0.08);
      this.engineOsc2.frequency.setTargetAtTime(75 + rpm * 95, now, 0.08);
      this.engineSubOsc.frequency.setTargetAtTime(42 + rpm * 38, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(600 + rpm * 1700, now, 0.08);
      this.engineGain.gain.setTargetAtTime((rpm > 0.02 ? 0.09 + rpm * 0.18 : 0) * engScale, now, 0.08);
    }

    const speedNorm = THREE.MathUtils.clamp(state.airspeedKts / 260, 0, 1.4);
    const jetRoar =
      !this.isProp && state.engineRunning
        ? rpm * (state.afterburnerActive ? 0.52 : 0.22) * this.engineVolume
        : 0;
    const airWind = speedNorm * 0.16 * (0.2 + this.engineVolume * 0.8);
    this.windFilter.frequency.setTargetAtTime(
      240 + speedNorm * 680 + (state.afterburnerActive ? 220 : 0),
      now,
      0.1
    );
    this.windGain.gain.setTargetAtTime(Math.min(0.62, airWind + jetRoar) * micDuck * atcDuck, now, 0.1);
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(
        THREE.MathUtils.clamp(rainIntensity, 0, 1) * 0.22 * micDuck,
        now,
        0.15
      );
    }

    const pulse = Math.sin(now * 26) > 0 ? 1 : 0;
    this.stallGain.gain.setTargetAtTime(state.stalled ? 0.14 * pulse : 0, now, 0.03);
  }
}
