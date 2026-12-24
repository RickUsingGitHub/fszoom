interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface VoiceNavCallbacks {
  onGoTo: (place: string) => void;
  onWhereAmI?: () => void;
  onFacts?: () => void;
  onNextFact?: () => void;
  onClearPins?: () => void;
  onStopSpeaking?: () => void;
  onFireDrop?: (payload?: 'water' | 'retardant') => void;
  onFirePayload?: (payload: 'water' | 'retardant') => void;
  onCancel?: () => void;
  onStatusChange?: (enabled: boolean, statusText: string) => void;
  onDebugLog?: (event: string, data: Record<string, unknown>) => void;
}

const GOTO_REGEX =
  /\b(?:go\s*to|goto|fly\s*to|take\s*me\s*to|superman\s*to|zoom\s*to|warp\s*to|head\s*to|travel\s*to)\s+(.+)/i;
const WHERE_AM_I_REGEX =
  /\b(?:where\s+am\s+i|where\s+are\s+we|what(?:'s|\s+is)\s+below\s+me|what\s+place\s+is\s+this|my\s+location)\b/i;
const NEXT_FACT_REGEX =
  /\b(?:another\s+fact|next\s+fact|more\s+facts|tell\s+me\s+more|next\s+landmark)\b/i;
const FACTS_REGEX =
  /\b(?:interesting\s+facts?|fun\s+facts?|tell\s+me\s+(?:a|some)\s+facts?|tell\s+me\s+about\s+(?:this\s+place|here)|what(?:'s|\s+is)\s+interesting\s+(?:here|about\s+here))\b/i;
const CLEAR_PINS_REGEX = /\b(?:clear|hide|remove)\s+(?:the\s+)?pins?\b/i;
const STOP_SPEAKING_REGEX = /\b(?:stop\s+talking|be\s+quiet|mute\s+guide|stop\s+guide)\b/i;
const DROP_RETARDANT_REGEX = /\b(?:drop|release)\s+(?:the\s+)?(?:fire\s+)?retardant\b/i;
const DROP_WATER_REGEX = /\b(?:drop|release)\s+(?:the\s+)?water\b|\bwater\s*bomb\b|\bdrop\s+now\b/i;
const SWITCH_RETARDANT_REGEX = /\b(?:switch\s+to|use|select|load)\s+(?:fire\s+)?retardant\b/i;
const SWITCH_WATER_REGEX = /\b(?:switch\s+to|use|select|load)\s+water\b/i;
const CANCEL_REGEX = /\b(?:stop|cancel|abort)\b/i;

export class VoiceNavCommand {
  public readonly supported: boolean;
  public enabled = false;
  public statusText = 'Off';
  public lastHeard = '';

  private readonly isAndroidOrQuest =
    typeof navigator !== 'undefined' &&
    /Android|OculusBrowser|Quest|Mobile VR/i.test(navigator.userAgent);
  private readonly ctor: SpeechRecognitionCtor | null;
  private readonly cb: VoiceNavCallbacks;
  private recognition: SpeechRecognitionLike | null = null;
  private restartTimer: number | null = null;
  private networkErrors = 0;
  private lastCommandAt = 0;
  private suppressed = false;
  private suppressedUntil = 0;
  private singleShot = false;

  public get isListening(): boolean {
    return this.enabled;
  }

  public setSuppressed(suppressed: boolean): void {
    this.suppressed = suppressed;
    if (!suppressed) {
      this.suppressedUntil = performance.now() + 550;
    }
  }

  constructor(callbacks: VoiceNavCallbacks) {
    this.cb = callbacks;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    this.ctor = win.SpeechRecognition || win.webkitSpeechRecognition || null;
    this.supported = Boolean(this.ctor);
    if (!this.supported) {
      this.statusText = 'Not supported';
    }
  }

  public toggle(): boolean {
    if (this.enabled) {
      this.stop();
      return false;
    }
    return this.start();
  }

  public start(): boolean {
    if (!this.supported || !this.ctor) {
      this.statusText = 'Not supported';
      this.cb.onStatusChange?.(false, this.statusText);
      return false;
    }
    if (this.enabled) return true;
    // Android / Quest Browser plays an OS chime every time SpeechRecognition restarts!
    // Always use single-shot listen on Android/Quest to avoid endless ping-pong loops.
    if (this.isAndroidOrQuest) {
      return this.startSingleShot();
    }

    this.singleShot = false;
    this.networkErrors = 0;
    this.enabled = true;
    this.statusText = 'Listening...';
    this.cb.onStatusChange?.(true, this.statusText);
    this.spawnSession();
    return true;
  }

  public startSingleShot(): boolean {
    if (!this.supported || !this.ctor) {
      this.statusText = 'Not supported';
      this.cb.onStatusChange?.(false, this.statusText);
      return false;
    }
    this.stop('Off');
    this.singleShot = true;
    this.networkErrors = 0;
    this.enabled = true;
    this.statusText = 'Listening...';
    this.cb.onStatusChange?.(true, this.statusText);
    this.spawnSession();
    return true;
  }

  public stopSingleShot(): void {
    this.singleShot = true;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        // Call stop() (NOT abort()) so words spoken just before releasing Grip still finish!
        this.recognition.stop();
      } catch {
        // ignore if already ended
      }
    } else {
      this.enabled = false;
      this.statusText = this.isAndroidOrQuest ? 'Grip = Voice' : 'Off';
      this.cb.onStatusChange?.(false, this.statusText);
    }
  }

  public stop(reason = 'Off'): void {
    this.enabled = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.statusText = reason;
    this.cb.onStatusChange?.(false, this.statusText);
  }

  private spawnSession(): void {
    if (!this.enabled || !this.ctor) return;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    try {
      const rec = new this.ctor();
      rec.continuous = !this.singleShot && !this.isAndroidOrQuest;
      rec.interimResults = false;
      rec.lang = 'en-US';

      rec.onresult = (ev) => {
        this.networkErrors = 0;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (!res.isFinal || res.length === 0) continue;
          const phrase = (res[0].transcript || '').trim();
          if (!phrase) continue;
          this.lastHeard = phrase;
          this.cb.onDebugLog?.('voice_nav_heard', { phrase });

          const now = performance.now();
          if (this.suppressed || now < this.suppressedUntil) continue;
          if (now - this.lastCommandAt < 1200) continue;

          const gotoMatch = phrase.match(GOTO_REGEX);
          if (gotoMatch && gotoMatch[1]) {
            const place = gotoMatch[1].replace(/[.!?,;]+$/g, '').trim();
            if (place.length >= 2) {
              this.lastCommandAt = now;
              this.statusText = `Going to ${place}...`;
              this.cb.onStatusChange?.(true, this.statusText);
              this.cb.onGoTo(place);
            }
          } else if (STOP_SPEAKING_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onStopSpeaking?.();
          } else if (CLEAR_PINS_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onClearPins?.();
          } else if (WHERE_AM_I_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.statusText = 'Locating you...';
            this.cb.onStatusChange?.(true, this.statusText);
            this.cb.onWhereAmI?.();
          } else if (NEXT_FACT_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onNextFact?.();
          } else if (FACTS_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.statusText = 'Finding facts...';
            this.cb.onStatusChange?.(true, this.statusText);
            this.cb.onFacts?.();
          } else if (DROP_RETARDANT_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onFireDrop?.('retardant');
          } else if (DROP_WATER_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onFireDrop?.('water');
          } else if (SWITCH_RETARDANT_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onFirePayload?.('retardant');
          } else if (SWITCH_WATER_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onFirePayload?.('water');
          } else if (CANCEL_REGEX.test(phrase)) {
            this.lastCommandAt = now;
            this.cb.onCancel?.();
          }
        }
      };

      rec.onerror = (ev) => {
        const err = ev.error || 'unknown';
        this.cb.onDebugLog?.('voice_nav_error', { error: err });
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          this.stop('Mic blocked');
          return;
        }
        if (err === 'network') {
          this.networkErrors++;
          if (this.networkErrors >= 3) {
            this.stop('Voice offline');
          }
        }
      };

      rec.onend = () => {
        this.recognition = null;
        if (!this.enabled || this.singleShot || this.isAndroidOrQuest) {
          this.enabled = false;
          this.singleShot = false;
          this.statusText = this.isAndroidOrQuest ? 'Grip = Voice' : 'Off';
          this.cb.onStatusChange?.(false, this.statusText);
          return;
        }
        this.restartTimer = window.setTimeout(() => {
          this.restartTimer = null;
          if (this.enabled) this.spawnSession();
        }, 500);
      };

      this.recognition = rec;
      rec.start();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.cb.onDebugLog?.('voice_nav_start_fail', { error: msg });
      this.stop('Unavailable');
    }
  }
}
