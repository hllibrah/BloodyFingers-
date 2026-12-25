export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private ambientActive = false;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private humOsc1: OscillatorNode | null = null;
  private humOsc2: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private ambientNoiseSrc: AudioBufferSourceNode | null = null;

  private volume = 0.75;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 2.0);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.ambientActive) {
      this.startAmbience();
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public startAmbience(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.ambientActive) return;
    this.ambientActive = true;
    const now = this.ctx.currentTime;

    // 1. Dark slaughterhouse basement drone (46Hz + 48.5Hz detuned)
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 115;

    const droneGain = this.ctx.createGain();
    droneGain.gain.setValueAtTime(0.0001, now);
    droneGain.gain.linearRampToValueAtTime(0.16, now + 1.2);

    this.droneOsc1 = this.ctx.createOscillator();
    this.droneOsc1.type = 'triangle';
    this.droneOsc1.frequency.value = 46;

    this.droneOsc2 = this.ctx.createOscillator();
    this.droneOsc2.type = 'sine';
    this.droneOsc2.frequency.value = 48.5;

    this.droneOsc1.connect(droneFilter);
    this.droneOsc2.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(this.masterGain);

    this.droneOsc1.start();
    this.droneOsc2.start();

    // 2. Filtered damp basement air bed
    const airFilter = this.ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = 240;

    const airGain = this.ctx.createGain();
    airGain.gain.value = 0.045;

    this.ambientNoiseSrc = this.ctx.createBufferSource();
    this.ambientNoiseSrc.buffer = this.noiseBuffer;
    this.ambientNoiseSrc.loop = true;
    this.ambientNoiseSrc.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(this.masterGain);
    this.ambientNoiseSrc.start();

    // 3. 50Hz CRT / tungsten bulb electrical hum
    this.humGain = this.ctx.createGain();
    this.humGain.gain.value = 0.025;

    this.humOsc1 = this.ctx.createOscillator();
    this.humOsc1.type = 'sine';
    this.humOsc1.frequency.value = 50;

    this.humOsc2 = this.ctx.createOscillator();
    this.humOsc2.type = 'sine';
    this.humOsc2.frequency.value = 100;

    const hum2Gain = this.ctx.createGain();
    hum2Gain.gain.value = 0.35;

    this.humOsc1.connect(this.humGain);
    this.humOsc2.connect(hum2Gain);
    hum2Gain.connect(this.humGain);
    this.humGain.connect(this.masterGain);

    this.humOsc1.start();
    this.humOsc2.start();
  }

  public updateAmbience(lampFlickerFactor: number): void {
    if (!this.ctx || !this.humGain || !this.ambientActive) return;
    // Slight electrical buzz surge when lamp flickers
    const buzz = lampFlickerFactor < 0.85 ? 0.065 : 0.024;
    this.humGain.gain.setTargetAtTime(buzz, this.ctx.currentTime, 0.02);
  }

  public stopAmbience(): void {
    if (!this.ambientActive) return;
    this.ambientActive = false;
    try {
      this.droneOsc1?.stop();
      this.droneOsc2?.stop();
      this.humOsc1?.stop();
      this.humOsc2?.stop();
      this.ambientNoiseSrc?.stop();
    } catch {
      // Already stopped
    }
    this.droneOsc1 = null;
    this.droneOsc2 = null;
    this.humOsc1 = null;
    this.humOsc2 = null;
    this.ambientNoiseSrc = null;
    this.humGain = null;
  }

  public playVHSClick(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.045);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playVHSStaticBurst(duration = 0.35): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, now);
    bp.Q.value = 0.7;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public playCardSlide(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(3200, now + 0.09);
    bp.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  public playDiceClack(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const hits = [0, 0.055, 0.12];
    const freqs = [1850, 2350, 1620];
    for (let i = 0; i < hits.length; i++) {
      const t = now + hits[i];
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.03);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.032);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.035);
    }
  }

  public playRevolverSpin(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const clicks = 7;
    let tOffset = 0;
    for (let i = 0; i < clicks; i++) {
      const t = now + tOffset;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(2400 - i * 110, t);
      osc.frequency.exponentialRampToValueAtTime(600, t + 0.018);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.02);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.022);

      tOffset += 0.038 + i * 0.015;
    }
  }

  public playTriggerEmpty(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2600, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.025);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playTriggerFire(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Sharp gunshot noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, now);
    lp.frequency.exponentialRampToValueAtTime(280, now + 0.42);

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.65, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.46);

    // Sub boom
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(35, now + 0.25);

    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.55, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playCupClink(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    for (const freq of [1920, 2870]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  }

  public playHeartbeat(intensity = 1.0): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const amp = Math.min(0.45, 0.26 * intensity);

    const beats = [
      { delay: 0, peak: amp, startFreq: 66 },
      { delay: 0.16, peak: amp * 0.72, startFreq: 58 },
    ];
    for (const b of beats) {
      const t = now + b.delay;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(b.startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(30, t + 0.14);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(b.peak, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.16);
    }
  }

  public playCleaverSwing(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.18);
    bp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.27);
  }

  public playCleaverImpact(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // 1. Heavy dull wooden chopping block thud
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(95, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + 0.24);

    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.75, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.26);

    // 2. Crisp bone-snap crack impulse
    const snapSrc = this.ctx.createBufferSource();
    snapSrc.buffer = this.noiseBuffer;

    const snapHp = this.ctx.createBiquadFilter();
    snapHp.type = 'highpass';
    snapHp.frequency.setValueAtTime(2100, now);

    const snapGain = this.ctx.createGain();
    snapGain.gain.setValueAtTime(0.62, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);

    snapSrc.connect(snapHp);
    snapHp.connect(snapGain);
    snapGain.connect(this.masterGain);
    snapSrc.start(now);
    snapSrc.stop(now + 0.045);

    // 3. Wet flesh cleave squelch
    const squelchSrc = this.ctx.createBufferSource();
    squelchSrc.buffer = this.noiseBuffer;

    const squelchFilter = this.ctx.createBiquadFilter();
    squelchFilter.type = 'bandpass';
    squelchFilter.frequency.setValueAtTime(1200, now);
    squelchFilter.frequency.exponentialRampToValueAtTime(320, now + 0.22);
    squelchFilter.Q.value = 1.6;

    const squelchGain = this.ctx.createGain();
    squelchGain.gain.setValueAtTime(0.6, now);
    squelchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

    squelchSrc.connect(squelchFilter);
    squelchFilter.connect(squelchGain);
    squelchGain.connect(this.masterGain);
    squelchSrc.start(now);
    squelchSrc.stop(now + 0.25);
  }

  public playBloodSpurt(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const offsets = [0.02, 0.22, 0.46, 0.72];

    for (let i = 0; i < offsets.length; i++) {
      const t = now + offsets[i];
      const dur = 0.24 - i * 0.02;
      const amp = 0.34 - i * 0.06;

      // Pressurized arterial jet sweep
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900 - i * 180, t);
      bp.frequency.exponentialRampToValueAtTime(480, t + dur);
      bp.Q.value = 2.2;

      const hissSrc = this.ctx.createBufferSource();
      hissSrc.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3400;

      // Fast bubbling modulation for wet spray texture
      const bubbleOsc = this.ctx.createOscillator();
      bubbleOsc.type = 'sine';
      bubbleOsc.frequency.value = 28;
      const bubbleDepth = this.ctx.createGain();
      bubbleDepth.gain.value = amp * 0.45;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);

      bubbleOsc.connect(bubbleDepth);
      bubbleDepth.connect(g.gain);

      const hissGain = this.ctx.createGain();
      hissGain.gain.value = 0.32;

      src.connect(bp);
      bp.connect(g);
      hissSrc.connect(hp);
      hp.connect(hissGain);
      hissGain.connect(g);
      g.connect(this.masterGain);

      src.start(t);
      src.stop(t + dur + 0.02);
      hissSrc.start(t);
      hissSrc.stop(t + dur + 0.02);
      bubbleOsc.start(t);
      bubbleOsc.stop(t + dur + 0.02);
    }
  }

  public playScream(victim: 'player' | 'kefil'): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const isPlayer = victim === 'player';
    const duration = isPlayer ? 0.85 : 0.90;

    // Glottal sawtooth + breathy rasp noise
    const glottis = this.ctx.createOscillator();
    glottis.type = 'sawtooth';
    if (isPlayer) {
      glottis.frequency.setValueAtTime(285, now);
      glottis.frequency.exponentialRampToValueAtTime(440, now + 0.14);
      glottis.frequency.exponentialRampToValueAtTime(250, now + duration);
    } else {
      glottis.frequency.setValueAtTime(140, now);
      glottis.frequency.exponentialRampToValueAtTime(245, now + 0.18);
      glottis.frequency.exponentialRampToValueAtTime(105, now + duration);
    }

    const vibrato = this.ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = isPlayer ? 18 : 32;
    const vibGain = this.ctx.createGain();
    vibGain.gain.value = isPlayer ? 24 : 34;
    vibrato.connect(vibGain);
    vibGain.connect(glottis.frequency);

    const breathSrc = this.ctx.createBufferSource();
    breathSrc.buffer = this.noiseBuffer;
    const breathGain = this.ctx.createGain();
    breathGain.gain.value = isPlayer ? 0.28 : 0.42;

    // Soft-clipping WaveShaper for raw vocal grit
    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 255 - 1;
      curve[i] = Math.tanh(x * 3.2);
    }
    shaper.curve = curve;

    // 3 parallel vocal formant bandpass filters
    const formants = isPlayer
      ? [
          { freq: 760, q: 4.5, gain: 0.7 },
          { freq: 1380, q: 5.5, gain: 0.55 },
          { freq: 2650, q: 6.0, gain: 0.35 },
        ]
      : [
          { freq: 480, q: 4.0, gain: 0.75 },
          { freq: 1020, q: 5.0, gain: 0.48 },
          { freq: 2100, q: 6.5, gain: 0.3 },
        ];

    const masterEnv = this.ctx.createGain();
    masterEnv.gain.setValueAtTime(0.001, now);
    masterEnv.gain.linearRampToValueAtTime(isPlayer ? 0.36 : 0.40, now + 0.045);
    masterEnv.gain.setValueAtTime(isPlayer ? 0.32 : 0.36, now + duration * 0.45);
    masterEnv.gain.exponentialRampToValueAtTime(0.001, now + duration);

    glottis.connect(shaper);
    breathSrc.connect(breathGain);
    breathGain.connect(shaper);

    for (const f of formants) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f.freq, now);
      bp.Q.value = f.q;
      const fg = this.ctx.createGain();
      fg.gain.value = f.gain;
      shaper.connect(bp);
      bp.connect(fg);
      fg.connect(masterEnv);
    }

    masterEnv.connect(this.masterGain);

    glottis.start(now);
    glottis.stop(now + duration + 0.03);
    vibrato.start(now);
    vibrato.stop(now + duration + 0.03);
    breathSrc.start(now);
    breathSrc.stop(now + duration + 0.03);
  }

  public playKefilVoiceTick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(88 + Math.random() * 26, now);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 2.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playChainRattle(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const offsets = [0, 0.09, 0.19, 0.34, 0.49];
    for (const off of offsets) {
      const t = now + off;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(900 + Math.random() * 750, t);
      osc.frequency.exponentialRampToValueAtTime(320, t + 0.07);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.085);
    }
  }

  public playWireStitch(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(2400, now + 0.14);

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1100;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.1, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playWheelTick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playWheelStop(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.09);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playCupShake(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const hits = [0, 0.045, 0.095, 0.145];
    for (let i = 0; i < hits.length; i++) {
      const t = now + hits[i];
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1450 + Math.random() * 700, t);
      osc.frequency.exponentialRampToValueAtTime(580, t + 0.024);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.026);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.03);
    }
  }

  public playCupSlam(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(130, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.16);

    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.45, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.19);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.1);
  }

  public playBulletLoad(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2200, now);
    osc.frequency.exponentialRampToValueAtTime(1450, now + 0.04);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playPoisonDrip(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.065);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playDrinkGulp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.17;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(215 - i * 18, t);
      osc.frequency.exponentialRampToValueAtTime(115, t + 0.11);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.14);
    }
  }

  public playPoisonChoke(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const offsets = [0, 0.22, 0.48];

    for (let i = 0; i < offsets.length; i++) {
      const t = now + offsets[i];
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(720 - i * 90, t);
      bp.Q.value = 3.2;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.2);
    }
  }

  public playMarbleRattle(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const offsets = [0, 0.04, 0.085, 0.13, 0.175];
    for (const off of offsets) {
      const t = now + off;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(2200 + Math.random() * 1200, t);
      osc.frequency.exponentialRampToValueAtTime(920, t + 0.018);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.02);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.024);
    }
  }

  public playWaterPour(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, now);
    bp.frequency.exponentialRampToValueAtTime(1380, now + 0.45);
    bp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.54);

    // Soft liquid droplet chirps
    const dropOffsets = [0.08, 0.18, 0.29, 0.4];
    for (let i = 0; i < dropOffsets.length; i++) {
      const t = now + dropOffsets[i];
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(720 + i * 90, t);
      osc.frequency.exponentialRampToValueAtTime(1180 + i * 60, t + 0.045);

      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(0.08, t);
      dg.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

      osc.connect(dg);
      dg.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.055);
    }
  }

  public playAcidSizzle(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = 1.15;

    // High corrosive crackle/sizzle noise
    const sizzleSrc = this.ctx.createBufferSource();
    sizzleSrc.buffer = this.noiseBuffer;
    sizzleSrc.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.frequency.exponentialRampToValueAtTime(4800, now + dur);
    hp.Q.value = 1.3;

    const crackleLfo = this.ctx.createOscillator();
    crackleLfo.type = 'sawtooth';
    crackleLfo.frequency.value = 38;
    const crackleDepth = this.ctx.createGain();
    crackleDepth.gain.value = 0.11;

    const sizzleGain = this.ctx.createGain();
    sizzleGain.gain.setValueAtTime(0.001, now);
    sizzleGain.gain.linearRampToValueAtTime(0.32, now + 0.06);
    sizzleGain.gain.setValueAtTime(0.28, now + dur * 0.55);
    sizzleGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    crackleLfo.connect(crackleDepth);
    crackleDepth.connect(sizzleGain.gain);

    sizzleSrc.connect(hp);
    hp.connect(sizzleGain);
    sizzleGain.connect(this.masterGain);

    // Wet chemical bubbling underlayer
    const bubbleSrc = this.ctx.createBufferSource();
    bubbleSrc.buffer = this.noiseBuffer;
    bubbleSrc.loop = true;

    const bubbleBp = this.ctx.createBiquadFilter();
    bubbleBp.type = 'bandpass';
    bubbleBp.frequency.setValueAtTime(920, now);
    bubbleBp.Q.value = 4.2;

    const bubbleLfo = this.ctx.createOscillator();
    bubbleLfo.type = 'sine';
    bubbleLfo.frequency.value = 22;
    const bubbleDepth = this.ctx.createGain();
    bubbleDepth.gain.value = 0.14;

    const bubbleGain = this.ctx.createGain();
    bubbleGain.gain.setValueAtTime(0.001, now);
    bubbleGain.gain.linearRampToValueAtTime(0.26, now + 0.09);
    bubbleGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    bubbleLfo.connect(bubbleDepth);
    bubbleDepth.connect(bubbleGain.gain);

    bubbleSrc.connect(bubbleBp);
    bubbleBp.connect(bubbleGain);
    bubbleGain.connect(this.masterGain);

    sizzleSrc.start(now);
    sizzleSrc.stop(now + dur + 0.04);
    crackleLfo.start(now);
    crackleLfo.stop(now + dur + 0.04);
    bubbleSrc.start(now);
    bubbleSrc.stop(now + dur + 0.04);
    bubbleLfo.start(now);
    bubbleLfo.stop(now + dur + 0.04);
  }

  public playHeadThud(strength = 1.0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const amp = Math.max(0.15, Math.min(1.5, strength));

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.19);

    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(0.45 * amp, now + 0.008);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    osc.connect(thudGain);
    thudGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, now);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(0.32 * amp, now + 0.006);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    src.connect(lp);
    lp.connect(noiseGain);
    noiseGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.16);
  }

  public playSkillCheckCue(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1280, now);
    osc.frequency.exponentialRampToValueAtTime(1640, now + 0.085);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playSkillCheckHit(great: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc1 = this.ctx.createOscillator();
    osc1.type = great ? 'triangle' : 'sine';
    osc1.frequency.setValueAtTime(great ? 880 : 540, now);
    osc1.frequency.exponentialRampToValueAtTime(great ? 1320 : 680, now + 0.09);

    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(great ? 0.24 : 0.17, now + 0.008);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc1.connect(g1);
    g1.connect(this.masterGain);
    osc1.start(now);
    osc1.stop(now + 0.15);

    if (great) {
      const thump = this.ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(135, now);
      thump.frequency.exponentialRampToValueAtTime(48, now + 0.11);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.24, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      thump.connect(tg);
      tg.connect(this.masterGain);
      thump.start(now);
      thump.stop(now + 0.13);
    }
  }

  public playSkillCheckMiss(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(84, now + 0.22);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.16, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.2);
  }

  public playKnifeWoodStab(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Punchy wood block impact thump
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(175, now);
    thud.frequency.exponentialRampToValueAtTime(58, now + 0.085);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.32, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.10);

    // Crisp wood fiber split
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1450;
    bp.Q.value = 1.9;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.24, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.07);

    // Subtle cold steel tang ring
    const ring = this.ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(2240, now);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.045, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    ring.connect(rg);
    rg.connect(this.masterGain);
    ring.start(now);
    ring.stop(now + 0.06);
  }

  public playGuillotineLock(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Metallic ratchet clank
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2150;
    bp.Q.value = 2.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.10);

    // Sharp iron latch clang
    const clang = this.ctx.createOscillator();
    clang.type = 'square';
    clang.frequency.setValueAtTime(540, now);
    clang.frequency.exponentialRampToValueAtTime(210, now + 0.11);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.18, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    clang.connect(cg);
    cg.connect(this.masterGain);
    clang.start(now);
    clang.stop(now + 0.13);
  }

  public playElectricZap(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const buzz = this.ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(118, now);
    buzz.frequency.setValueAtTime(210, now + 0.06);
    buzz.frequency.setValueAtTime(92, now + 0.14);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.28, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    buzz.connect(bg);
    bg.connect(this.masterGain);
    buzz.start(now);
    buzz.stop(now + 0.25);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2850;
    hp.Q.value = 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.32, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.22);
  }

  public playLockPinClick(locked: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const freqs = locked ? [1680, 2420] : [1140];
    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.035;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, t + 0.045);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(locked ? 0.22 : 0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.055);
    });
  }

  public dispose(): void {
    this.stopAmbience();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
