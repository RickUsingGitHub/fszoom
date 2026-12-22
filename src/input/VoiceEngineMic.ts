export class VoiceEngineMic {
  public enabled = false;
  public currentLevel = 0; // 0..1 smoothed vocal throttle
  public rawRms = 0;
  public errorMessage: string | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private timeData: Float32Array | null = null;
  private freqData: Uint8Array | null = null;
  private noiseFloor = 0.04;

  public async enable(): Promise<boolean> {
    if (this.enabled) return true;
    this.errorMessage = null;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.errorMessage = 'Microphone API unavailable (requires HTTPS on Quest 2)';
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        video: false
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.65;
      source.connect(this.analyser);

      this.timeData = new Float32Array(this.analyser.fftSize);
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.noiseFloor = 0.04;
      this.enabled = true;
      return true;
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : 'Microphone permission denied';
      this.disable();
      return false;
    }
  }

  public disable(): void {
    this.enabled = false;
    this.currentLevel = 0;
    this.rawRms = 0;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
  }

  public update(dt: number): number {
    if (!this.enabled || !this.analyser || !this.timeData || !this.freqData || !this.audioCtx) {
      this.currentLevel = Math.max(0, this.currentLevel - dt * 2);
      return this.currentLevel;
    }

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    this.analyser.getFloatTimeDomainData(this.timeData as Float32Array<ArrayBuffer>);
    this.analyser.getByteFrequencyData(this.freqData as Uint8Array<ArrayBuffer>);

    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const s = this.timeData[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);
    this.rawRms = rms;

    // Gentle adaptive room-noise floor tracking (adapts down quickly, up very slowly)
    if (rms < this.noiseFloor) {
      this.noiseFloor += (rms - this.noiseFloor) * Math.min(1, dt * 3.0);
    } else if (rms < 0.06) {
      this.noiseFloor += (rms - this.noiseFloor) * Math.min(1, dt * 0.25);
    }

    const binHz = this.audioCtx.sampleRate / this.analyser.fftSize;
    const minBin = Math.max(1, Math.floor(80 / binHz));
    const maxBin = Math.min(this.freqData.length - 1, Math.ceil(1800 / binHz));
    let bandSum = 0;
    for (let i = minBin; i <= maxBin; i++) {
      bandSum += this.freqData[i];
    }
    const bandAvg = bandSum / Math.max(1, maxBin - minBin + 1) / 255;

    const aboveFloor = Math.max(0, rms - this.noiseFloor * 1.4 - 0.01);
    const combined = Math.min(1, aboveFloor * 5.6) * 0.62 + Math.max(0, bandAvg * 2.1 - 0.08) * 0.38;
    const target = Math.min(1, Math.max(0, combined));

    const rate = target > this.currentLevel ? 9.5 : 1.7;
    this.currentLevel += (target - this.currentLevel) * (1 - Math.exp(-dt * rate));

    return this.currentLevel;
  }
}
