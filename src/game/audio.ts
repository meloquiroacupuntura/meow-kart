/**
 * Studio-grade procedural Web Audio engine for Meow Kart.
 * Features:
 * - Master dynamics compressor + synthesized stereo arena reverb + stereo ping-pong delay
 * - Velvety sporty 5-speed kart engine with custom warm combustion harmonics,
 *   soft-clip saturation, anti-buzz mid-scoop EQ, subtle gear-shift exhaust pops & gentle mix
 * - High-energy 146 BPM futuristic electronic synth racing soundtrack with sample-accurate
 *   look-ahead scheduling, rolling bass, supersaw pads, stereo arpeggios, dual-detuned lead & Final Lap overdrive
 * - Layered AAA racing SFX (stadium countdown, boost turbine + chord lift, drift tiers, impacts, water/mud/oil, fanfares & UI clicks)
 */

type SurfaceKind = 'asphalt' | 'wood' | 'grass' | 'mud' | 'oil' | 'water' | 'boost';

const BASE_BPM = 146;
const FINAL_LAP_BPM = 156;
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

// E minor / G major exhilarating futuristic synthwave chord progression (8 bars = 128 16th steps)
// Bar 0: Em9 | Bar 1: Cmaj7 | Bar 2: G6 | Bar 3: Dsus4->D
// Bar 4: Em9 | Bar 5: Cmaj7 | Bar 6: Am7 | Bar 7: B7 (turnaround lift!)
const BAR_BASS_ROOTS = [
  82.41, // E2
  65.41, // C2
  98.0,  // G2
  73.42, // D2
  82.41, // E2
  65.41, // C2
  110.0, // A2
  123.47, // B2
];

const BAR_CHORDS: number[][] = [
  [164.81, 196.0, 246.94, 329.63], // Em
  [130.81, 164.81, 196.0, 246.94], // Cmaj7
  [196.0, 246.94, 293.66, 392.0],  // G
  [146.83, 185.0, 220.0, 293.66],  // D
  [164.81, 196.0, 246.94, 329.63], // Em
  [130.81, 164.81, 196.0, 246.94], // Cmaj7
  [110.0, 164.81, 196.0, 261.63],  // Am7
  [123.47, 155.56, 185.0, 246.94], // B7
];

const BAR_ARPS: number[][] = [
  [329.63, 392.0, 493.88, 659.25], // E4 G4 B4 E5
  [261.63, 329.63, 392.0, 493.88], // C4 E4 G4 B4
  [293.66, 392.0, 493.88, 587.33], // D4 G4 B4 D5
  [293.66, 369.99, 440.0, 587.33], // D4 F#4 A4 D5
  [329.63, 392.0, 493.88, 659.25], // E4 G4 B4 E5
  [261.63, 329.63, 392.0, 523.25], // C4 E4 G4 C5
  [261.63, 329.63, 392.0, 440.0],  // C4 E4 G4 A4
  [246.94, 311.13, 369.99, 493.88], // B3 D#4 F#4 B4
];

// Catchy 8-bar futuristic synth lead melody (16th-note grid, 0 = rest; positive = Hz)
// Section A (bars 0..3): driving energetic hook
// Section B (bars 4..7): soaring euphoric chorus + heroic lift into Bar 0!
const LEAD_MELODY: number[] = [
  // Bar 0 (Em): E5 - - G5 | F#5 - E5 - | B4 - - D5 | E5 - - -
  659.25, 0, 0, 783.99, 739.99, 0, 659.25, 0, 493.88, 0, 0, 587.33, 659.25, 0, 0, 0,
  // Bar 1 (Cmaj7): G5 - - F#5 | E5 - D5 - | E5 - G5 - | B5 - - -
  783.99, 0, 0, 739.99, 659.25, 0, 587.33, 0, 659.25, 0, 783.99, 0, 987.77, 0, 0, 0,
  // Bar 2 (G): B5 - A5 - | G5 - F#5 - | G5 - - A5 | B5 - D6 -
  987.77, 0, 880.0, 0, 783.99, 0, 739.99, 0, 783.99, 0, 0, 880.0, 987.77, 0, 1174.66, 0,
  // Bar 3 (D): A5 - - G5 | F#5 - D5 - | E5 - F#5 - | A5 - - -
  880.0, 0, 0, 783.99, 739.99, 0, 587.33, 0, 659.25, 0, 739.99, 0, 880.0, 0, 0, 0,

  // Bar 4 (Em Chorus): E6 - - D6 | B5 - G5 - | B5 - D6 - | E6 - - -
  1318.51, 0, 0, 1174.66, 987.77, 0, 783.99, 0, 987.77, 0, 1174.66, 0, 1318.51, 0, 0, 0,
  // Bar 5 (Cmaj7 Chorus): G5 - B5 - | C6 - B5 - | G5 - E5 - | G5 - B5 -
  783.99, 0, 987.77, 0, 1046.5, 0, 987.77, 0, 783.99, 0, 659.25, 0, 783.99, 0, 987.77, 0,
  // Bar 6 (Am7 Chorus): A5 - - B5 | C6 - B5 - | A5 - G5 - | E5 - A5 -
  880.0, 0, 0, 987.77, 1046.5, 0, 987.77, 0, 880.0, 0, 783.99, 0, 659.25, 0, 880.0, 0,
  // Bar 7 (B7 Turnaround): B5 - - A5 | F#5 - D#5 - | F#5 - A5 - | B5 - D#6 -
  987.77, 0, 0, 880.0, 739.99, 0, 622.25, 0, 739.99, 0, 880.0, 0, 987.77, 0, 1244.51, 0,
];

// Rolling 16th-note electro bass octave pattern (0 = off, 1 = root, 2 = octave up, 1.5 = fifth)
const BASS_PATTERN = [1, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 1.5, 1, 2, 1.5];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;

  // Shared studio ambience & noise buffers
  private reverbSend: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;

  // Velvety sporty 5-speed kart engine graph
  private engineFund: OscillatorNode | null = null;
  private engineHarm: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineIntakeFilter: BiquadFilterNode | null = null;
  private engineIntakeGain: GainNode | null = null;
  private engineLowpass: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private turboSpoolOsc: OscillatorNode | null = null;
  private turboSpoolGain: GainNode | null = null;

  // 5-speed gearbox simulation state
  private currentGear = 1;
  private smoothedRpm = 0.16;
  private lastGearShiftAt = 0;

  // Continuous drift rubber & nitro jet buses
  private driftBodyFilter: BiquadFilterNode | null = null;
  private driftBiteFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;

  // Mixer state (preserves exact existing SFX + Music preferences!)
  private muted = false;
  private sfxVolume = 0.78;
  private musicVolume = 0.45;
  private initialized = false;

  // Sample-accurate look-ahead music sequencer state
  private musicPlaying = false;
  private finalLapMode = false;
  private musicTimerId: number | null = null;
  private musicStep = 0;
  private nextNoteTime = 0;

  // Cooldown guards to keep audio clean and zero-spam
  private lastSurfaceTick = 0;
  private lastCollisionTick = 0;
  private lastBoostTick = 0;
  private lastSplashTick = 0;
  private lastFireworkTick = 0;
  private lastUiClickTick = 0;

  public unlock(): void {
    try {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === 'suspended') {
          void this.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // 1. Studio Master Dynamics Compressor + Output Gain
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4.5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.15;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.74;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      // 2. Independent SFX & Music Buses
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.compressor);

      this.musicDuckGain = ctx.createGain();
      this.musicDuckGain.gain.value = 1.0;

      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = this.musicVolume;
      this.musicGain.connect(this.musicDuckGain);
      this.musicDuckGain.connect(this.compressor);

      // 3. Synthesized Warm Arena Reverb (short 0.85s low-damped stereo impulse)
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.24;
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createArenaImpulse(ctx, 0.88, 2.8);
      const revHp = ctx.createBiquadFilter();
      revHp.type = 'highpass';
      revHp.frequency.value = 220;
      const revLp = ctx.createBiquadFilter();
      revLp.type = 'lowpass';
      revLp.frequency.value = 4600;
      this.reverbSend.connect(convolver);
      convolver.connect(revHp);
      revHp.connect(revLp);
      revLp.connect(this.compressor);

      // 4. Stereo Ping-Pong Delay for Futuristic Synths & Drift Chimes
      this.delaySend = ctx.createGain();
      this.delaySend.gain.value = 0.22;
      const delayL = ctx.createDelay(1.0);
      const delayR = ctx.createDelay(1.0);
      delayL.delayTime.value = 0.205;
      delayR.delayTime.value = 0.308;
      const fbL = ctx.createGain();
      const fbR = ctx.createGain();
      fbL.gain.value = 0.28;
      fbR.gain.value = 0.26;
      const delayTone = ctx.createBiquadFilter();
      delayTone.type = 'lowpass';
      delayTone.frequency.value = 3400;

      const panL = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      const panR = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (panL) panL.pan.value = -0.62;
      if (panR) panR.pan.value = 0.62;

      this.delaySend.connect(delayTone);
      delayTone.connect(delayL);
      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);

      if (panL && panR) {
        delayL.connect(panL);
        delayR.connect(panR);
        panL.connect(this.musicDuckGain);
        panR.connect(this.musicDuckGain);
      } else {
        delayL.connect(this.musicDuckGain);
        delayR.connect(this.musicDuckGain);
      }

      // 5. Shared White + Warm Pink Noise Buffers
      this.whiteNoiseBuf = this.createWhiteNoiseBuffer(ctx, 2.0);
      this.pinkNoiseBuf = this.createPinkNoiseBuffer(ctx, 2.0);

      // 6. Velvety Sporty 5-Speed Kart Engine Synthesis Graph
      this.initSportyEngineGraph(ctx);

      // 7. Continuous Sculpted Drift Tire Slide & Nitro Afterburner Jet
      this.initContinuousFxGraphs(ctx);

      this.initialized = true;
      if (this.musicPlaying) {
        this.startMusicLoop();
      }
    } catch {
      // Ignore audio init errors in restricted browsers
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buf;
  }

  private createArenaImpulse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const raw = (Math.random() * 2 - 1) * env;
        // Gentle low-pass smoothing inside IR for silky arena shimmer
        prev = prev * 0.42 + raw * 0.58;
        d[i] = prev * 0.65;
      }
    }
    return buf;
  }

  private createSoftClipCurve(drive = 2.0): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const norm = Math.tanh(drive);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  private initSportyEngineGraph(ctx: AudioContext): void {
    if (!this.sfxGain || !this.pinkNoiseBuf) return;

    // Warm custom combustion waveform (strong fundamental + 2nd/3rd/4th boxer-sport harmonics, ZERO shrill buzz!)
    const real = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0]);
    const imag = new Float32Array([0, 1.0, 0.72, 0.44, 0.25, 0.12, 0.05, 0.02]);
    const engineWave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });

    const preMix = ctx.createGain();
    preMix.gain.value = 0.85;

    // Soft analog saturation for sporty exhaust warmth
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createSoftClipCurve(2.1);
    shaper.oversample = '2x';

    // Dynamic lowpass opening smoothly with RPM & throttle
    this.engineLowpass = ctx.createBiquadFilter();
    this.engineLowpass.type = 'lowpass';
    this.engineLowpass.frequency.value = 320;
    this.engineLowpass.Q.value = 0.85;

    // Anti-buzz notch cutting the fatiguing 950–1800 Hz mosquito zone
    const antiBuzz = ctx.createBiquadFilter();
    antiBuzz.type = 'peaking';
    antiBuzz.frequency.value = 1220;
    antiBuzz.Q.value = 0.9;
    antiBuzz.gain.value = -8.5;

    // Warm chest-purr low shelf
    const warmthShelf = ctx.createBiquadFilter();
    warmthShelf.type = 'lowshelf';
    warmthShelf.frequency.value = 145;
    warmthShelf.gain.value = 4.2;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    // Voice 1: Primary warm firing fundamental
    this.engineFund = ctx.createOscillator();
    this.engineFund.setPeriodicWave(engineWave);
    this.engineFund.frequency.value = 54;
    const fundGain = ctx.createGain();
    fundGain.gain.value = 0.56;

    // Voice 2: Slightly detuned sporty fifth harmonic growl
    this.engineHarm = ctx.createOscillator();
    this.engineHarm.type = 'triangle';
    this.engineHarm.frequency.value = 81;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.3;

    // Voice 3: Deep velvety sub-rumble purr
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'sine';
    this.engineSub.frequency.value = 27;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.48;

    // Voice 4: Filtered intake / exhaust air flow (pink noise through warm bandpass)
    const intakeSrc = ctx.createBufferSource();
    intakeSrc.buffer = this.pinkNoiseBuf;
    intakeSrc.loop = true;
    this.engineIntakeFilter = ctx.createBiquadFilter();
    this.engineIntakeFilter.type = 'bandpass';
    this.engineIntakeFilter.frequency.value = 310;
    this.engineIntakeFilter.Q.value = 0.9;
    this.engineIntakeGain = ctx.createGain();
    this.engineIntakeGain.gain.value = 0.22;

    this.engineFund.connect(fundGain).connect(preMix);
    this.engineHarm.connect(harmGain).connect(preMix);
    this.engineSub.connect(subGain).connect(preMix);
    intakeSrc.connect(this.engineIntakeFilter).connect(this.engineIntakeGain).connect(preMix);

    preMix
      .connect(shaper)
      .connect(this.engineLowpass)
      .connect(antiBuzz)
      .connect(warmthShelf)
      .connect(this.engineGain)
      .connect(this.sfxGain);

    // Subtle silky turbo spool (only audible during nitro/boost — never piercing)
    this.turboSpoolOsc = ctx.createOscillator();
    this.turboSpoolOsc.type = 'sine';
    this.turboSpoolOsc.frequency.value = 520;
    const turboLp = ctx.createBiquadFilter();
    turboLp.type = 'lowpass';
    turboLp.frequency.value = 1800;
    this.turboSpoolGain = ctx.createGain();
    this.turboSpoolGain.gain.value = 0;
    this.turboSpoolOsc.connect(turboLp).connect(this.turboSpoolGain).connect(this.sfxGain);

    this.engineFund.start();
    this.engineHarm.start();
    this.engineSub.start();
    intakeSrc.start();
    this.turboSpoolOsc.start();
  }

  private initContinuousFxGraphs(ctx: AudioContext): void {
    if (!this.sfxGain || !this.pinkNoiseBuf || !this.whiteNoiseBuf) return;

    // Sculpted dual-band asphalt tire slide (warm rubber body + subtle grip texture, zero ear-piercing screech!)
    const driftSrc = ctx.createBufferSource();
    driftSrc.buffer = this.pinkNoiseBuf;
    driftSrc.loop = true;

    this.driftBodyFilter = ctx.createBiquadFilter();
    this.driftBodyFilter.type = 'bandpass';
    this.driftBodyFilter.frequency.value = 780;
    this.driftBodyFilter.Q.value = 2.4;

    this.driftBiteFilter = ctx.createBiquadFilter();
    this.driftBiteFilter.type = 'bandpass';
    this.driftBiteFilter.frequency.value = 1750;
    this.driftBiteFilter.Q.value = 3.2;

    const biteAtten = ctx.createGain();
    biteAtten.gain.value = 0.42;

    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0;

    driftSrc.connect(this.driftBodyFilter).connect(this.driftGain);
    driftSrc.connect(this.driftBiteFilter).connect(biteAtten).connect(this.driftGain);
    this.driftGain.connect(this.sfxGain);
    driftSrc.start();

    // Rich futuristic jet afterburner roar during Nitro
    const nitroSrc = ctx.createBufferSource();
    nitroSrc.buffer = this.pinkNoiseBuf;
    nitroSrc.loop = true;

    this.nitroFilter = ctx.createBiquadFilter();
    this.nitroFilter.type = 'bandpass';
    this.nitroFilter.frequency.value = 420;
    this.nitroFilter.Q.value = 0.75;

    this.nitroGain = ctx.createGain();
    this.nitroGain.gain.value = 0;

    nitroSrc.connect(this.nitroFilter).connect(this.nitroGain);
    this.nitroGain.connect(this.sfxGain);
    if (this.reverbSend) {
      this.nitroGain.connect(this.reverbSend);
    }
    nitroSrc.start();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.74, now, 0.04);
      if (muted) {
        this.engineGain?.gain.setTargetAtTime(0, now, 0.04);
        this.turboSpoolGain?.gain.setTargetAtTime(0, now, 0.03);
        this.driftGain?.gain.setTargetAtTime(0, now, 0.03);
        this.nitroGain?.gain.setTargetAtTime(0, now, 0.03);
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.03);
    }
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public setMusicVolume(vol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.03);
    }
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public setFinalLap(isFinal: boolean): void {
    this.finalLapMode = isFinal;
  }

  public setMusicPlaying(playing: boolean): void {
    this.musicPlaying = playing;
    if (!playing) {
      this.stopMusicLoop();
      return;
    }
    if (this.initialized) {
      this.startMusicLoop();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SAMPLE-ACCURATE FUTURISTIC ELECTRONIC SYNTH RACING SEQUENCER
  // ───────────────────────────────────────────────────────────────────────────
  private startMusicLoop(): void {
    if (this.musicTimerId !== null || !this.ctx) return;
    this.musicStep = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.06;

    this.musicTimerId = window.setInterval(() => {
      if (!this.musicPlaying || !this.ctx) return;
      if (this.ctx.state !== 'running') {
        this.nextNoteTime = this.ctx.currentTime + 0.06;
        return;
      }
      // Prevent burst catch-up after tab backgrounding
      if (this.nextNoteTime < this.ctx.currentTime - 0.25) {
        this.nextNoteTime = this.ctx.currentTime + 0.04;
      }

      const bpm = this.finalLapMode ? FINAL_LAP_BPM : BASE_BPM;
      const sixteenthSec = 60 / bpm / 4;

      while (this.nextNoteTime < this.ctx.currentTime + SCHEDULE_AHEAD_SEC) {
        if (!this.muted && this.musicVolume > 0.005) {
          this.scheduleMusicStep(this.musicStep, this.nextNoteTime, sixteenthSec);
        }
        this.nextNoteTime += sixteenthSec;
        this.musicStep = (this.musicStep + 1) % 128;
      }
    }, LOOKAHEAD_MS);
  }

  private stopMusicLoop(): void {
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
  }

  private scheduleMusicStep(step: number, time: number, stepDur: number): void {
    const ctx = this.ctx;
    const out = this.musicGain;
    if (!ctx || !out) return;

    const bar = Math.floor(step / 16) % 8;
    const stepInBar = step % 16;
    const isChorus = bar >= 4;
    const isFillBar = bar === 3 || bar === 7;

    // 1. Punchy Four-on-the-Floor EDM Kick (with subtle syncopation into fills)
    const kickHit =
      stepInBar === 0 ||
      stepInBar === 4 ||
      stepInBar === 8 ||
      stepInBar === 12 ||
      (isFillBar && stepInBar === 14);
    if (kickHit) {
      this.schedKick(ctx, out, time);
    }

    // 2. Crisp Layered Electronic Snare / Clap on beats 2 & 4 + energetic Bar 4/8 fills
    if (stepInBar === 4 || stepInBar === 12) {
      this.schedSnareClap(ctx, out, time, 1.0);
    } else if (isFillBar && (stepInBar === 13 || stepInBar === 14 || stepInBar === 15)) {
      this.schedSnareClap(ctx, out, time, 0.55 + (stepInBar - 12) * 0.16);
    }

    // 3. Driving 16th-note Hi-Hat Groove (open sparkle on off-beats)
    if (stepInBar % 4 === 2) {
      this.schedHiHat(ctx, out, time, true, 0.068);
    } else if (stepInBar % 2 === 1) {
      this.schedHiHat(ctx, out, time, false, 0.036);
    }

    // 4. Rolling 16th-note Synthwave / Electro Bass (sidechain-ducked on kick steps!)
    const bassRoot = BAR_BASS_ROOTS[bar];
    const bassMult = BASS_PATTERN[stepInBar];
    if (bassMult > 0) {
      const sidechainScale = stepInBar % 4 === 0 ? 0.62 : 1.0;
      const accent = stepInBar % 4 === 2 ? 1.15 : 1.0;
      this.schedSynthBass(ctx, out, time, bassRoot * bassMult, stepDur * 0.88, sidechainScale * accent);
    }

    // 5. Lush Stereo Supersaw Chord Stabs / Pads (downbeat + energetic syncopated stab on step 6 & 10)
    if (stepInBar === 0) {
      this.schedChordPad(ctx, out, time, BAR_CHORDS[bar], stepDur * 7.2, isChorus ? 0.062 : 0.048);
    } else if (stepInBar === 6 || (isChorus && stepInBar === 10)) {
      this.schedChordPad(ctx, out, time, BAR_CHORDS[bar], stepDur * 2.2, isChorus ? 0.052 : 0.038);
    }

    // 6. Sparkling Futuristic 16th-note Stereo Arpeggio
    const arpNotes = BAR_ARPS[bar];
    const arpIdx = (stepInBar + (bar % 2)) % arpNotes.length;
    const arpNote = arpNotes[arpIdx] * (isChorus && stepInBar >= 8 ? 2 : 1);
    const arpPan = ((stepInBar % 4) - 1.5) * 0.42;
    this.schedArpPluck(ctx, out, time, arpNote, stepDur * 0.9, arpPan, isChorus ? 0.045 : 0.035);

    // 7. Soaring Dual-Detuned Futuristic Synth Lead Melody
    const leadHz = LEAD_MELODY[step];
    if (leadHz > 0) {
      // Measure sustain length until next note or max 3 steps
      let sustainSteps = 1;
      while (sustainSteps < 4 && LEAD_MELODY[(step + sustainSteps) % 128] === 0) {
        sustainSteps++;
      }
      this.schedLeadSynth(
        ctx,
        out,
        time,
        leadHz,
        stepDur * Math.min(3.2, sustainSteps * 0.92),
        isChorus ? 0.078 : 0.062,
        this.finalLapMode
      );
    }
  }

  private schedKick(ctx: AudioContext, out: AudioNode, t: number): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(148, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.055);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  private schedSnareClap(ctx: AudioContext, out: AudioNode, t: number, scale: number): void {
    // Tight punchy body
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(215, t);
    body.frequency.exponentialRampToValueAtTime(112, t + 0.06);
    bg.gain.setValueAtTime(0.11 * scale, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    body.connect(bg).connect(out);
    body.start(t);
    body.stop(t + 0.08);

    // Crisp filtered noise clap burst
    if (this.whiteNoiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1780;
      bp.Q.value = 0.85;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, t);
      ng.gain.linearRampToValueAtTime(0.14 * scale, t + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      src.connect(bp).connect(ng).connect(out);
      if (this.reverbSend) ng.connect(this.reverbSend);
      src.start(t, Math.random() * 0.8, 0.15);
    }
  }

  private schedHiHat(ctx: AudioContext, out: AudioNode, t: number, open: boolean, amp: number): void {
    if (!this.whiteNoiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 6800 : 8400;
    const g = ctx.createGain();
    const dur = open ? 0.11 : 0.036;
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(hp).connect(g).connect(out);
    src.start(t, Math.random() * 0.9, dur + 0.01);
  }

  private schedSynthBass(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    freq: number,
    dur: number,
    scale: number
  ): void {
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 0.5, t);

    filt.type = 'lowpass';
    filt.Q.value = 3.2;
    filt.frequency.setValueAtTime(Math.min(1800, freq * 8.5), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 2.1), t + dur * 0.85);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14 * scale, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(filt);
    sub.connect(filt);
    filt.connect(g).connect(out);
    osc.start(t);
    sub.start(t);
    osc.stop(t + dur + 0.015);
    sub.stop(t + dur + 0.015);
  }

  private schedChordPad(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    freqs: number[],
    dur: number,
    amp: number
  ): void {
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(2200, t);
    filt.frequency.exponentialRampToValueAtTime(950, t + dur);
    filt.Q.value = 0.7;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    filt.connect(g).connect(out);
    if (this.reverbSend) g.connect(this.reverbSend);

    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.detune.setValueAtTime((i % 2 === 0 ? -7 : 7), t);
      osc.connect(filt);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  private schedArpPluck(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    freq: number,
    dur: number,
    panVal: number,
    amp: number
  ): void {
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(3600, t);
    filt.frequency.exponentialRampToValueAtTime(900, t + dur);
    filt.Q.value = 1.4;

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(filt).connect(g);

    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = panVal;
      g.connect(pan).connect(out);
    } else {
      g.connect(out);
    }
    if (this.delaySend) g.connect(this.delaySend);

    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  private schedLeadSynth(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    freq: number,
    dur: number,
    amp: number,
    brightBoost: boolean
  ): void {
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();

    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, t);
    oscB.frequency.setValueAtTime(freq, t);
    oscA.detune.setValueAtTime(-9, t);
    oscB.detune.setValueAtTime(9, t);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(brightBoost ? 5200 : 3800, t);
    filt.frequency.exponentialRampToValueAtTime(1600, t + dur);
    filt.Q.value = 1.3;

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.012);
    g.gain.setTargetAtTime(amp * 0.65, t + 0.04, 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    oscA.connect(filt);
    oscB.connect(filt);
    filt.connect(g).connect(out);
    if (this.delaySend) g.connect(this.delaySend);
    if (this.reverbSend) g.connect(this.reverbSend);

    oscA.start(t);
    oscB.start(t);
    oscA.stop(t + dur + 0.02);
    oscB.stop(t + dur + 0.02);

    // Extra shimmering high-octave sparkle in Final Lap overdrive!
    if (brightBoost) {
      const hi = ctx.createOscillator();
      const hg = ctx.createGain();
      hi.type = 'triangle';
      hi.frequency.setValueAtTime(freq * 2, t);
      hg.gain.setValueAtTime(0.001, t);
      hg.gain.linearRampToValueAtTime(amp * 0.34, t + 0.01);
      hg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.85);
      hi.connect(hg).connect(out);
      hi.start(t);
      hi.stop(t + dur + 0.02);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // CONTINUOUS 5-SPEED SPORTY KART ENGINE + DRIFT RUBBER + NITRO JET
  // ───────────────────────────────────────────────────────────────────────────
  public updateContinuous(
    active: boolean,
    speedRatio: number,
    drifting: boolean,
    driftTier: number,
    nitroActive: boolean,
    surface: SurfaceKind,
    throttleActive = true
  ): void {
    if (
      !this.initialized ||
      !this.ctx ||
      !this.engineGain ||
      !this.engineFund ||
      !this.engineHarm ||
      !this.engineSub ||
      !this.engineLowpass
    ) {
      return;
    }
    if (this.muted) return;

    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.turboSpoolGain?.gain.setTargetAtTime(0, now, 0.05);
      this.driftGain?.gain.setTargetAtTime(0, now, 0.05);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.05);
      this.currentGear = 1;
      this.smoothedRpm = 0.15;
      return;
    }

    const absSpeed = Math.min(1.45, Math.abs(speedRatio));

    // 5-speed automatic transmission with hysteresis so gears shift crisply without chattering
    const upshiftPoints = [0, 0.25, 0.47, 0.70, 0.94];
    const downshiftPoints = [0, 0.19, 0.39, 0.61, 0.84];
    let nextGear = this.currentGear;
    while (nextGear < 5 && absSpeed > upshiftPoints[nextGear]) {
      nextGear++;
    }
    while (nextGear > 1 && absSpeed < downshiftPoints[nextGear - 1]) {
      nextGear--;
    }

    if (nextGear !== this.currentGear) {
      const isUpshift = nextGear > this.currentGear;
      this.currentGear = nextGear;
      if (isUpshift && throttleActive && absSpeed > 0.24 && now - this.lastGearShiftAt > 0.32) {
        this.lastGearShiftAt = now;
        this.playGearShiftPop(nextGear);
      }
    }

    // Compute realistic RPM within the active gear's band (0.14 idle -> 1.0 redline)
    const gearMinSpeed = [0, 0.0, 0.18, 0.38, 0.60, 0.82][this.currentGear];
    const gearMaxSpeed = [0, 0.30, 0.52, 0.76, 1.02, 1.48][this.currentGear];
    const gearNorm = Math.max(0, Math.min(1, (absSpeed - gearMinSpeed) / Math.max(0.12, gearMaxSpeed - gearMinSpeed)));
    const targetRpm = Math.min(
      1.12,
      0.14 + gearNorm * 0.78 + (throttleActive ? 0.08 : -0.05) + (nitroActive ? 0.14 : 0)
    );
    this.smoothedRpm += (targetRpm - this.smoothedRpm) * 0.22;

    // Rich sporty baritone pitch range: 48 Hz velvety purr -> ~116 Hz redline (NEVER mosquito buzz!)
    const rpmHz = 46 + this.smoothedRpm * 66 + (this.currentGear - 1) * 4.5 + (nitroActive ? 14 : 0);
    this.engineFund.frequency.setTargetAtTime(rpmHz, now, 0.032);
    this.engineHarm.frequency.setTargetAtTime(rpmHz * 1.503, now, 0.032);
    this.engineSub.frequency.setTargetAtTime(rpmHz * 0.5, now, 0.032);

    // Smooth throttle-responsive lowpass warmth
    const cutoff = 230 + this.smoothedRpm * 390 + (throttleActive ? 110 : 0) + (nitroActive ? 220 : 0);
    this.engineLowpass.frequency.setTargetAtTime(cutoff, now, 0.045);

    if (this.engineIntakeFilter && this.engineIntakeGain) {
      this.engineIntakeFilter.frequency.setTargetAtTime(240 + this.smoothedRpm * 380, now, 0.05);
      this.engineIntakeGain.gain.setTargetAtTime(
        throttleActive ? 0.14 + this.smoothedRpm * 0.18 : 0.08,
        now,
        0.05
      );
    }

    // Gentle, velvety, non-fatiguing engine volume sitting smoothly under the music!
    const loadBoost = throttleActive ? 0.012 : 0.0;
    const targetEngineVol = 0.03 + this.smoothedRpm * 0.034 + loadBoost + (nitroActive ? 0.012 : 0);
    this.engineGain.gain.setTargetAtTime(targetEngineVol, now, 0.055);

    // Silky subtle turbo spool only under Nitro or extreme boost
    if (this.turboSpoolGain && this.turboSpoolOsc) {
      this.turboSpoolOsc.frequency.setTargetAtTime(480 + this.smoothedRpm * 420 + (nitroActive ? 240 : 0), now, 0.06);
      this.turboSpoolGain.gain.setTargetAtTime(nitroActive ? 0.022 : 0, now, 0.06);
    }

    // Sculpted rubber drift slide (smooth, never shrill)
    if (this.driftGain && this.driftBodyFilter && this.driftBiteFilter) {
      const targetDrift = drifting && absSpeed > 0.22 ? 0.045 + driftTier * 0.018 : 0;
      this.driftGain.gain.setTargetAtTime(targetDrift, now, 0.045);
      this.driftBodyFilter.frequency.setTargetAtTime(720 + driftTier * 150 + absSpeed * 120, now, 0.05);
      this.driftBiteFilter.frequency.setTargetAtTime(1600 + driftTier * 220, now, 0.05);
    }

    // Warm futuristic jet afterburner rush while Nitro is active
    if (this.nitroGain && this.nitroFilter) {
      this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.135 : 0, now, 0.05);
      this.nitroFilter.frequency.setTargetAtTime(nitroActive ? 460 + absSpeed * 320 : 380, now, 0.06);
    }

    if (absSpeed > 0.15 && (surface === 'mud' || surface === 'water' || surface === 'oil')) {
      if (now - this.lastSurfaceTick > 0.22) {
        this.lastSurfaceTick = now;
        if (surface === 'water') this.playSplash(0.55);
        else if (surface === 'mud') this.playMud();
        else if (surface === 'oil') this.playOilSkid();
      }
    }
  }

  /** Subtle sporty exhaust burble/pop on gear upshifts */
  private playGearShiftPop(gear: number): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Warm low exhaust thump
      const pop = ctx.createOscillator();
      const pg = ctx.createGain();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(115 + gear * 8, now);
      pop.frequency.exponentialRampToValueAtTime(48, now + 0.055);
      pg.gain.setValueAtTime(0.055, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      pop.connect(pg).connect(this.sfxGain);
      pop.start(now);
      pop.stop(now + 0.07);

      // Tiny filtered exhaust air puff
      if (this.pinkNoiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 380 + gear * 45;
        bp.Q.value = 1.6;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.04, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        src.connect(bp).connect(ng).connect(this.sfxGain);
        src.start(now, Math.random() * 0.5, 0.065);
      }
    } catch {
      // Ignore
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // LAYERED AAA RACING SOUND EFFECTS
  // ───────────────────────────────────────────────────────────────────────────

  /** Subtle futuristic UI blip when switching pilots or confirming menu options */
  public playUiSelect(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastUiClickTick < 0.06) return;
    this.lastUiClickTick = now;
    try {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.055);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.connect(g).connect(this.sfxGain);
      if (this.reverbSend) g.connect(this.reverbSend);
      osc.start(now);
      osc.stop(now + 0.095);
    } catch {
      // Ignore
    }
  }

  public playCountdown(step: 3 | 2 | 1 | 0): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      if (step === 0) {
        // Massive futuristic stadium GO! chord + sub drop + turbo airburst
        const sub = ctx.createOscillator();
        const sg = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(140, now);
        sub.frequency.exponentialRampToValueAtTime(42, now + 0.28);
        sg.gain.setValueAtTime(0.32, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        sub.connect(sg).connect(this.sfxGain);
        sub.start(now);
        sub.stop(now + 0.36);

        // Wide triumphant futuristic power chord (E4, B4, E5, G#5, B5)
        const chord = [329.63, 493.88, 659.25, 830.61, 987.77];
        chord.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const filt = ctx.createBiquadFilter();
          const g = ctx.createGain();
          osc.type = idx >= 2 ? 'sawtooth' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          osc.detune.setValueAtTime((idx - 2) * 5, now);
          filt.type = 'lowpass';
          filt.frequency.setValueAtTime(4400, now);
          filt.frequency.exponentialRampToValueAtTime(1200, now + 0.55);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(idx >= 3 ? 0.075 : 0.11, now + 0.012);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
          osc.connect(filt).connect(g).connect(this.sfxGain!);
          if (this.reverbSend) g.connect(this.reverbSend);
          osc.start(now);
          osc.stop(now + 0.65);
        });

        // Crisp airburst launch whoosh
        if (this.pinkNoiseBuf) {
          const src = ctx.createBufferSource();
          src.buffer = this.pinkNoiseBuf;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(600, now);
          bp.frequency.exponentialRampToValueAtTime(3200, now + 0.25);
          bp.Q.value = 0.9;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.18, now);
          ng.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
          src.connect(bp).connect(ng).connect(this.sfxGain);
          src.start(now, 0, 0.38);
        }
      } else {
        // Stadium sub punch + crisp resonant futuristic pulse for 3, 2, 1
        const sub = ctx.createOscillator();
        const sg = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(110, now);
        sub.frequency.exponentialRampToValueAtTime(46, now + 0.14);
        sg.gain.setValueAtTime(0.22, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        sub.connect(sg).connect(this.sfxGain);
        sub.start(now);
        sub.stop(now + 0.17);

        const baseFreq = step === 1 ? 659.25 : step === 2 ? 554.37 : 493.88;
        [1, 2].forEach((mult, idx) => {
          const osc = ctx.createOscillator();
          const filt = ctx.createBiquadFilter();
          const g = ctx.createGain();
          osc.type = idx === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(baseFreq * mult, now);
          filt.type = 'lowpass';
          filt.frequency.value = 3000;
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(idx === 0 ? 0.18 : 0.08, now + 0.008);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
          osc.connect(filt).connect(g).connect(this.sfxGain!);
          if (this.reverbSend) g.connect(this.reverbSend);
          osc.start(now);
          osc.stop(now + 0.3);
        });
      }
    } catch {
      // Ignore transient audio failure
    }
  }

  private lastHopTick = 0;

  public playDriftHop(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHopTick < 0.12) return;
    this.lastHopTick = now;
    try {
      const ctx = this.ctx;
      // Snappy arcade kart hop pop: fast rising pitch + crisp high transient
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(168, now);
      osc.frequency.exponentialRampToValueAtTime(430, now + 0.068);
      osc.frequency.exponentialRampToValueAtTime(295, now + 0.115);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.13);

      const chirp = ctx.createOscillator();
      const cg = ctx.createGain();
      chirp.type = 'sine';
      chirp.frequency.setValueAtTime(520, now + 0.01);
      chirp.frequency.exponentialRampToValueAtTime(860, now + 0.06);
      cg.gain.setValueAtTime(0.001, now + 0.01);
      cg.gain.linearRampToValueAtTime(0.06, now + 0.02);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      chirp.connect(cg).connect(this.sfxGain);
      chirp.start(now + 0.01);
      chirp.stop(now + 0.085);
    } catch {
      // Ignore transient audio failure
    }
  }

  public playDriftTier(tier: 1 | 2 | 3): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Ascending futuristic crystalline power-chords: Blue (E5+B5) -> Orange (G5+D6) -> Purple (B5+F#6+B6)
      const chord =
        tier === 3
          ? [987.77, 1479.98, 1975.53]
          : tier === 2
            ? [783.99, 1174.66]
            : [659.25, 987.77];

      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        const t0 = now + idx * 0.022;
        osc.frequency.setValueAtTime(freq * 0.96, t0);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t0 + 0.12);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.085, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
        osc.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        if (this.delaySend && tier >= 2) g.connect(this.delaySend);
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
    } catch {
      // Ignore
    }
  }

  public playCollision(intensity = 0.7): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCollisionTick < 0.1) return;
    this.lastCollisionTick = now;
    try {
      const ctx = this.ctx;
      const clamped = Math.max(0.2, Math.min(1.0, intensity));
      const vol = 0.16 + clamped * 0.26;

      // Layer 1: Deep weighted sub-impact thud
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(135 + clamped * 35, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.16);
      sg.gain.setValueAtTime(vol, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      sub.connect(sg).connect(this.sfxGain);
      sub.start(now);
      sub.stop(now + 0.2);

      // Layer 2: Damped chassis/bumper knock
      const knock = ctx.createOscillator();
      const kg = ctx.createGain();
      knock.type = 'triangle';
      knock.frequency.setValueAtTime(260 + clamped * 80, now);
      knock.frequency.exponentialRampToValueAtTime(88, now + 0.08);
      kg.gain.setValueAtTime(vol * 0.55, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      knock.connect(kg).connect(this.sfxGain);
      knock.start(now);
      knock.stop(now + 0.1);

      // Layer 3: Sculpted rubber/debris crunch (warm low-pass filtered, zero harsh fizz)
      if (this.pinkNoiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1100 + clamped * 1100, now);
        lp.frequency.exponentialRampToValueAtTime(220, now + 0.12);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(vol * 0.48, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        src.connect(lp).connect(ng).connect(this.sfxGain);
        src.start(now, Math.random() * 0.6, 0.16);
      }
    } catch {
      // Ignore
    }
  }

  public playBoost(isBig = false, comboLevel = 0): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBoostTick < 0.1) return;
    this.lastBoostTick = now;
    try {
      const ctx = this.ctx;
      const pitchMult = Math.pow(1.06, Math.min(8, Math.max(0, comboLevel - 1)));

      // Layer 1: Punchy sub-bass ignition thump
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(isBig ? 145 : 120, now);
      sub.frequency.exponentialRampToValueAtTime(44, now + 0.16);
      sg.gain.setValueAtTime(isBig ? 0.24 : 0.16, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      sub.connect(sg).connect(this.sfxGain);
      sub.start(now);
      sub.stop(now + 0.2);

      // Layer 2: Futuristic turbine harmonic lift
      const sweep = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      sweep.type = 'sawtooth';
      sweep.frequency.setValueAtTime((isBig ? 240 : 200) * pitchMult, now);
      sweep.frequency.exponentialRampToValueAtTime((isBig ? 960 : 720) * pitchMult, now + 0.26);
      filt.type = 'lowpass';
      filt.Q.value = 2.2;
      filt.frequency.setValueAtTime(1100, now);
      filt.frequency.exponentialRampToValueAtTime(4200, now + 0.2);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isBig ? 0.12 : 0.09, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      sweep.connect(filt).connect(g).connect(this.sfxGain);
      if (this.reverbSend) g.connect(this.reverbSend);
      sweep.start(now);
      sweep.stop(now + 0.36);

      // Layer 3: Sculpted jet air-rush whoosh
      if (this.pinkNoiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(420, now);
        bp.frequency.exponentialRampToValueAtTime(2600, now + 0.22);
        bp.Q.value = 1.0;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(isBig ? 0.2 : 0.12, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        src.connect(bp).connect(ng).connect(this.sfxGain);
        src.start(now, Math.random() * 0.5, 0.32);
      }

      // Layer 4: Shimmering futuristic synth chord reward on big boosts or combos
      if (comboLevel >= 2 || isBig) {
        const notes = isBig ? [659.25, 987.77] : [587.33, 880.0];
        notes.forEach((n, idx) => {
          const chime = ctx.createOscillator();
          const cg = ctx.createGain();
          chime.type = 'triangle';
          const t0 = now + 0.025 + idx * 0.025;
          chime.frequency.setValueAtTime(n * pitchMult, t0);
          chime.frequency.exponentialRampToValueAtTime(n * pitchMult * 1.12, t0 + 0.18);
          cg.gain.setValueAtTime(0.085, t0);
          cg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
          chime.connect(cg).connect(this.sfxGain!);
          if (this.reverbSend) cg.connect(this.reverbSend);
          chime.start(t0);
          chime.stop(t0 + 0.3);
        });
      }
    } catch {
      // Ignore
    }
  }

  public playSplash(scale = 1): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSplashTick < 0.13) return;
    this.lastSplashTick = now;
    try {
      const ctx = this.ctx;
      // Dual organic water droplet plops
      [0, 0.045].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const t0 = now + offset;
        const startF = (idx === 0 ? 480 : 640) + Math.random() * 140;
        osc.frequency.setValueAtTime(startF, t0);
        osc.frequency.exponentialRampToValueAtTime(startF * 0.36, t0 + 0.11);
        g.gain.setValueAtTime(0.075 * scale, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
        osc.connect(g).connect(this.sfxGain!);
        osc.start(t0);
        osc.stop(t0 + 0.14);
      });

      if (this.pinkNoiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2100, now);
        bp.frequency.exponentialRampToValueAtTime(720, now + 0.19);
        bp.Q.value = 1.4;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.11 * scale, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        src.connect(bp).connect(ng).connect(this.sfxGain);
        src.start(now, Math.random() * 0.5, 0.23);
      }
    } catch {
      // Ignore
    }
  }

  private playMud(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145 + Math.random() * 30, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.12);
      filt.type = 'lowpass';
      filt.Q.value = 3.5;
      filt.frequency.setValueAtTime(420, now);
      filt.frequency.exponentialRampToValueAtTime(140, now + 0.12);
      g.gain.setValueAtTime(0.095, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(filt).connect(g).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch {
      // Ignore
    }
  }

  private playOilSkid(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.1);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.21);
    } catch {
      // Ignore
    }
  }

  public playLap(isFinal = false): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Subtle music duck so the lap fanfare cuts cleanly through the mix
      if (this.musicDuckGain) {
        this.musicDuckGain.gain.cancelScheduledValues(now);
        this.musicDuckGain.gain.setTargetAtTime(0.58, now, 0.04);
        this.musicDuckGain.gain.setTargetAtTime(1.0, now + (isFinal ? 0.72 : 0.45), 0.16);
      }

      const notes = isFinal
        ? [659.25, 783.99, 987.77, 1318.51, 1567.98]
        : [659.25, 783.99, 987.77, 1318.51];
      notes.forEach((freq, idx) => {
        const t0 = now + idx * 0.072;
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        oscA.type = 'sawtooth';
        oscB.type = 'triangle';
        oscA.frequency.setValueAtTime(freq, t0);
        oscB.frequency.setValueAtTime(freq * 0.5, t0);
        oscA.detune.setValueAtTime(6, t0);
        filt.type = 'lowpass';
        filt.frequency.value = 3400;
        const tail = isFinal && idx === notes.length - 1 ? 0.55 : 0.26;
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.14, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + tail);
        oscA.connect(filt);
        oscB.connect(filt);
        filt.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        oscA.start(t0);
        oscB.start(t0);
        oscA.stop(t0 + tail + 0.03);
        oscB.stop(t0 + tail + 0.03);
      });
    } catch {
      // Ignore
    }
  }

  public playFinishFanfare(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const melody = [659.25, 783.99, 987.77, 1318.51, 1174.66, 1318.51, 1567.98];
      const times = [0, 0.085, 0.17, 0.26, 0.42, 0.52, 0.64];

      melody.forEach((freq, idx) => {
        const t0 = now + times[idx];
        const isLast = idx === melody.length - 1;
        const dur = isLast ? 1.15 : 0.34;

        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();

        oscA.type = 'sawtooth';
        oscB.type = 'triangle';
        oscA.frequency.setValueAtTime(freq, t0);
        oscB.frequency.setValueAtTime(freq * 0.5, t0);
        oscA.detune.setValueAtTime(-7, t0);

        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(4200, t0);
        filt.frequency.exponentialRampToValueAtTime(1600, t0 + dur);

        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(isLast ? 0.16 : 0.13, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

        oscA.connect(filt);
        oscB.connect(filt);
        filt.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        if (this.delaySend) g.connect(this.delaySend);

        oscA.start(t0);
        oscB.start(t0);
        oscA.stop(t0 + dur + 0.04);
        oscB.stop(t0 + dur + 0.04);
      });

      // Celebratory triumphant bass chord hit on final resolution
      const tChord = now + 0.64;
      [164.81, 329.63, 493.88, 659.25].forEach((hz) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(hz, tChord);
        g.gain.setValueAtTime(0.001, tChord);
        g.gain.linearRampToValueAtTime(0.085, tChord + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, tChord + 1.25);
        o.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        o.start(tChord);
        o.stop(tChord + 1.3);
      });
    } catch {
      // Ignore
    }
  }

  public playFireworkPop(): void {
    if (this.muted || !this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    const now = this.ctx.currentTime;
    if (now - this.lastFireworkTick < 0.18) return;
    this.lastFireworkTick = now;
    try {
      const ctx = this.ctx;

      // Distant warm aerial burst thump
      const pop = ctx.createOscillator();
      const pg = ctx.createGain();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(210 + Math.random() * 80, now);
      pop.frequency.exponentialRampToValueAtTime(52, now + 0.16);
      pg.gain.setValueAtTime(0.14, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      pop.connect(pg).connect(this.sfxGain);
      if (this.reverbSend) pg.connect(this.reverbSend);
      pop.start(now);
      pop.stop(now + 0.19);

      // Sparkling stereo crackle bloom
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900 + Math.random() * 1400, now);
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      src.connect(bp).connect(g).connect(this.sfxGain);
      if (this.reverbSend) g.connect(this.reverbSend);
      src.start(now, Math.random() * 0.7, 0.38);
    } catch {
      // Ignore
    }
  }

  public playItemRouletteTick(step: number): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const notes = [523.25, 659.25, 783.99, 987.77];
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[step % notes.length], now);
      osc.frequency.exponentialRampToValueAtTime(notes[step % notes.length] * 1.12, now + 0.045);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.085, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(g).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.065);
    } catch {
      // Ignore
    }
  }

  public playItemLock(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      [659.25, 987.77, 1318.51].forEach((freq, idx) => {
        const t0 = now + idx * 0.048;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.12, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      });
    } catch {
      // Ignore
    }
  }

  public playAirTrick(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Snappy upward sparkle arpeggio + joyful spin chirp
      [587.33, 880, 1174.66, 1760].forEach((freq, idx) => {
        const t0 = now + idx * 0.042;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.15, t0 + 0.12);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.115, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
        osc.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        osc.start(t0);
        osc.stop(t0 + 0.2);
      });
    } catch {
      // Ignore
    }
  }

  public playSlipstreamBoost(): void {
    if (this.muted || !this.ctx || !this.sfxGain || !this.pinkNoiseBuf) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + 0.26);
      bp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      src.connect(bp).connect(g).connect(this.sfxGain);
      src.start(now, 0.1, 0.36);

      const chime = ctx.createOscillator();
      const cg = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(440, now);
      chime.frequency.exponentialRampToValueAtTime(1046.5, now + 0.22);
      cg.gain.setValueAtTime(0.001, now);
      cg.gain.linearRampToValueAtTime(0.1, now + 0.02);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      chime.connect(cg).connect(this.sfxGain);
      chime.start(now);
      chime.stop(now + 0.28);
    } catch {
      // Ignore
    }
  }

  public playYarnLaunch(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.16);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(lp).connect(g).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.24);
    } catch {
      // Ignore
    }
  }

  public playShieldActivate(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      [392, 523.25, 659.25, 783.99].forEach((freq, i) => {
        const t0 = now + i * 0.03;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.095, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
        osc.connect(g).connect(this.sfxGain!);
        if (this.reverbSend) g.connect(this.reverbSend);
        osc.start(t0);
        osc.stop(t0 + 0.3);
      });
    } catch {
      // Ignore
    }
  }

  public playShieldBreak(): void {
    if (this.muted || !this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      src.connect(hp).connect(g).connect(this.sfxGain);
      src.start(now, 0.2, 0.26);

      const chime = ctx.createOscillator();
      const cg = ctx.createGain();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(980, now);
      chime.frequency.exponentialRampToValueAtTime(320, now + 0.22);
      cg.gain.setValueAtTime(0.11, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      chime.connect(cg).connect(this.sfxGain);
      chime.start(now);
      chime.stop(now + 0.25);
    } catch {
      // Ignore
    }
  }

  public playMilkSplash(): void {
    if (this.muted || !this.ctx || !this.sfxGain || !this.pinkNoiseBuf) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.14);
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.18);

      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 950;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.12, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      src.connect(lp).connect(ng).connect(this.sfxGain);
      src.start(now, 0.05, 0.2);
    } catch {
      // Ignore
    }
  }

  public playRocketStall(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(155, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.34);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 460;
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.connect(lp).connect(g).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.4);
    } catch {
      // Ignore
    }
  }

  public playWaterSplash(intensity = 0.85): void {
    if (this.muted || !this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const clamped = Math.max(0.25, Math.min(1.2, intensity));

      // Bandpass filtered white noise splash burst
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.24);
      bp.Q.value = 0.9;

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.16 * clamped, now + 0.015);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(bp).connect(ng).connect(this.sfxGain);
      src.start(now, Math.random() * 0.4, 0.28);

      // Bubbly droplet plop undertone
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(720, now + 0.08);
      og.gain.setValueAtTime(0.08 * clamped, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(og).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.11);
    } catch {
      // Ignore
    }
  }

  public dispose(): void {
    this.stopMusicLoop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
