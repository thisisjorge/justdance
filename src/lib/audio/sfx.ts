import type { MoveRating, ReactionKey } from "@/lib/dance-engine/types";

export interface AudioVolumes {
  music: number; // 0..1
  sfx: number;   // 0..1
  crowd: number; // 0..1
}

const DEFAULT_VOLUMES: AudioVolumes = {
  music: 0.85,
  sfx: 0.42,
  crowd: 0.55,
};

const VOLUMES_STORAGE_KEY = "justdance_volumes_v1";

type SampleKey =
  | "gold-move.mp3"
  | "perfect.mp3"
  | "super.mp3"
  | "good.mp3"
  | "ok.mp3"
  | "miss.mp3"
  | "star.mp3"
  | "superstar.mp3"
  | "megastar.mp3"
  | "countdown.mp3"
  | "podium.mp3"
  | "player-join.mp3"
  | "menu-move.mp3"
  | "menu-select.mp3"
  | "menu-back.mp3"
  | "menu-theme.mp3";

class PartySoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;

  private isMuted = false;
  private volumes: AudioVolumes = { ...DEFAULT_VOLUMES };
  private volumeListeners = new Set<(v: AudioVolumes) => void>();

  private preloaded = false;
  private sampleBuffers = new Map<string, AudioBuffer>();

  private menuThemeSource: AudioBufferSourceNode | null = null;
  private menuThemeGain: GainNode | null = null;
  private menuThemeTimer: number | null = null;
  private menuThemeActive = false;
  private menuGrooveStep = 0;

  constructor() {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(VOLUMES_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<AudioVolumes>;
          this.volumes = {
            music: this.clamp01(parsed.music ?? DEFAULT_VOLUMES.music),
            sfx: this.clamp01(parsed.sfx ?? DEFAULT_VOLUMES.sfx),
            crowd: this.clamp01(parsed.crowd ?? DEFAULT_VOLUMES.crowd),
          };
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  private clamp01(val: number): number {
    return Math.min(1, Math.max(0, Number.isFinite(val) ? val : 0.5));
  }

  public getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  public setVolumes(patch: Partial<AudioVolumes>): void {
    this.volumes = {
      music: this.clamp01(patch.music ?? this.volumes.music),
      sfx: this.clamp01(patch.sfx ?? this.volumes.sfx),
      crowd: this.clamp01(patch.crowd ?? this.volumes.crowd),
    };

    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          VOLUMES_STORAGE_KEY,
          JSON.stringify(this.volumes)
        );
      } catch {
        // ignore
      }
    }

    if (this.menuThemeGain && this.ctx) {
      this.menuThemeGain.gain.setTargetAtTime(
        this.isMuted ? 0 : 0.34 * this.volumes.music,
        this.ctx.currentTime,
        0.06
      );
    }

    this.volumeListeners.forEach((cb) => cb({ ...this.volumes }));
  }

  public subscribeVolumes(cb: (v: AudioVolumes) => void): () => void {
    this.volumeListeners.add(cb);
    cb({ ...this.volumes });
    return () => {
      this.volumeListeners.delete(cb);
    };
  }

  private ensureGraph(): {
    ctx: AudioContext;
    dry: GainNode;
    wet: GainNode;
  } | null {
    if (typeof window === "undefined" || this.isMuted) return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-16, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.18, ctx.currentTime);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.88, ctx.currentTime);
      compressor.connect(master);
      master.connect(ctx.destination);

      const dry = ctx.createGain();
      dry.gain.setValueAtTime(0.95, ctx.currentTime);
      dry.connect(compressor);

      const wet = ctx.createGain();
      wet.gain.setValueAtTime(0.24, ctx.currentTime);

      const reverb = ctx.createConvolver();
      reverb.buffer = this.buildShimmerImpulse(ctx, 1.05);
      wet.connect(reverb);
      reverb.connect(compressor);

      this.masterGain = master;
      this.dryGain = dry;
      this.wetGain = wet;
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }

    if (!this.preloaded) {
      this.preloaded = true;
      void this.preloadSamplesFromManifest();
    }

    if (!this.dryGain || !this.wetGain) return null;
    return { ctx: this.ctx, dry: this.dryGain, wet: this.wetGain };
  }

  private buildShimmerImpulse(
    ctx: AudioContext,
    durationSec: number
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.5);
        data[i] = (Math.random() * 2 - 1) * decay;
      }
    }
    return impulse;
  }

  /**
   * Lê /sfx/manifest.json e pré-carrega somente os MP3s disponíveis (zero 404s no navegador).
   */
  private async preloadSamplesFromManifest(): Promise<void> {
    if (!this.ctx) return;
    try {
      const mRes = await fetch("/sfx/manifest.json", { cache: "no-store" });
      if (!mRes.ok) return;
      const manifest = (await mRes.json()) as { files?: string[] };
      const files = Array.isArray(manifest.files) ? manifest.files : [];

      await Promise.all(
        files.map(async (filename) => {
          try {
            const res = await fetch(`/sfx/${encodeURIComponent(filename)}`);
            if (!res.ok) return;
            const arr = await res.arrayBuffer();
            if (!this.ctx || arr.byteLength < 512) return;
            const decoded = await this.ctx.decodeAudioData(arr);
            this.sampleBuffers.set(filename, decoded);
          } catch {
            // fallback DSP automático
          }
        })
      );
    } catch {
      // manifesto ausente — usa DSP studio
    }
  }

  private playBuffer(
    key: SampleKey,
    baseGain: number,
    channel: "sfx" | "crowd" = "sfx",
    playbackRate = 1.0
  ): boolean {
    const graph = this.ensureGraph();
    if (!graph) return false;
    const buffer = this.sampleBuffers.get(key);
    if (!buffer) return false;

    const vol = channel === "crowd" ? this.volumes.crowd : this.volumes.sfx;
    if (vol <= 0.01) return true;

    const src = graph.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(playbackRate, graph.ctx.currentTime);

    const g = graph.ctx.createGain();
    g.gain.setValueAtTime(baseGain * vol, graph.ctx.currentTime);

    src.connect(g);
    g.connect(graph.dry);
    src.start(graph.ctx.currentTime);
    return true;
  }

  private playTone(
    freq: number,
    durationSec: number,
    options: {
      type?: OscillatorType;
      gain?: number;
      delaySec?: number;
      endFreq?: number;
      wet?: number;
      channel?: "sfx" | "crowd" | "music";
    } = {}
  ): void {
    const graph = this.ensureGraph();
    if (!graph) return;

    const chVol =
      options.channel === "music"
        ? this.volumes.music
        : options.channel === "crowd"
          ? this.volumes.crowd
          : this.volumes.sfx;
    if (chVol <= 0.01) return;

    const { ctx, dry, wet } = graph;
    const startAt = ctx.currentTime + (options.delaySec ?? 0);
    const peakGain = (options.gain ?? 0.09) * chVol;

    const osc = ctx.createOscillator();
    osc.type = options.type ?? "triangle";
    osc.frequency.setValueAtTime(freq, startAt);
    if (options.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.endFreq),
        startAt + durationSec
      );
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(peakGain, startAt + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

    osc.connect(env);
    env.connect(dry);

    if ((options.wet ?? 0.3) > 0) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(options.wet ?? 0.3, startAt);
      env.connect(send);
      send.connect(wet);
    }

    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.03);
  }

  private playFilteredNoise(
    durationSec: number,
    options: {
      filterType?: BiquadFilterType;
      startFreq?: number;
      endFreq?: number;
      q?: number;
      gain?: number;
      delaySec?: number;
      wet?: number;
      channel?: "sfx" | "crowd" | "music";
    } = {}
  ): void {
    const graph = this.ensureGraph();
    if (!graph) return;

    const chVol =
      options.channel === "music"
        ? this.volumes.music
        : options.channel === "crowd"
          ? this.volumes.crowd
          : this.volumes.sfx;
    if (chVol <= 0.01) return;

    const { ctx, dry, wet } = graph;
    const startAt = ctx.currentTime + (options.delaySec ?? 0);

    const len = Math.max(128, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = options.filterType ?? "bandpass";
    filter.Q.setValueAtTime(options.q ?? 1.4, startAt);
    filter.frequency.setValueAtTime(options.startFreq ?? 1800, startAt);
    if (options.endFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(60, options.endFreq),
        startAt + durationSec
      );
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(
      (options.gain ?? 0.1) * chVol,
      startAt + 0.015
    );
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(dry);

    if ((options.wet ?? 0.3) > 0) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(options.wet ?? 0.3, startAt);
      env.connect(send);
      send.connect(wet);
    }

    src.start(startAt);
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(
        muted ? 0 : 0.88,
        this.ctx.currentTime
      );
    }
    if (muted) {
      this.stopMenuTheme();
    }
  }

  public unlock(): void {
    this.ensureGraph();
  }

  /** Música tema de menu estilo Just Dance (sample real ou lobby pop 122 BPM) */
  public startMenuTheme(): void {
    if (typeof window === "undefined" || this.isMuted || this.menuThemeActive) {
      return;
    }
    const graph = this.ensureGraph();
    if (!graph) return;
    this.menuThemeActive = true;

    const themeBuffer = this.sampleBuffers.get("menu-theme.mp3");
    if (themeBuffer) {
      const src = graph.ctx.createBufferSource();
      src.buffer = themeBuffer;
      src.loop = true;

      const g = graph.ctx.createGain();
      g.gain.setValueAtTime(0.001, graph.ctx.currentTime);
      g.gain.linearRampToValueAtTime(
        0.34 * this.volumes.music,
        graph.ctx.currentTime + 1.0
      );

      src.connect(g);
      g.connect(graph.dry);
      src.start(graph.ctx.currentTime);

      this.menuThemeSource = src;
      this.menuThemeGain = g;
      return;
    }

    const chordProgression = [
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 369.99, 440.0, 523.25],
      [246.94, 293.66, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
    ];
    const arpNotes = [523.25, 659.25, 783.99, 987.77, 783.99, 659.25, 587.33, 783.99];

    this.menuThemeTimer = window.setInterval(() => {
      if (this.isMuted || !this.menuThemeActive) return;

      if (this.sampleBuffers.has("menu-theme.mp3") && this.menuThemeTimer !== null) {
        window.clearInterval(this.menuThemeTimer);
        this.menuThemeTimer = null;
        this.menuThemeActive = false;
        this.startMenuTheme();
        return;
      }

      const step = this.menuGrooveStep % 16;
      const bar = Math.floor(this.menuGrooveStep / 16) % chordProgression.length;
      this.menuGrooveStep += 1;

      if (step % 4 === 0) {
        this.playTone(115, 0.14, {
          type: "sine",
          gain: 0.12,
          endFreq: 42,
          wet: 0.05,
          channel: "music",
        });
      }
      if (step % 2 === 1) {
        this.playFilteredNoise(0.05, {
          filterType: "highpass",
          startFreq: 7200,
          gain: 0.03,
          wet: 0.25,
          channel: "music",
        });
      }
      if (step === 0) {
        chordProgression[bar].forEach((freq, i) => {
          this.playTone(freq, 1.35, {
            type: "sine",
            gain: 0.03,
            delaySec: i * 0.02,
            wet: 0.55,
            channel: "music",
          });
        });
      }
      if (step % 2 === 0) {
        this.playTone(arpNotes[(step / 2) % arpNotes.length], 0.22, {
          type: "triangle",
          gain: 0.035,
          wet: 0.45,
          channel: "music",
        });
      }
    }, 245);
  }

  public stopMenuTheme(): void {
    this.menuThemeActive = false;
    if (this.menuThemeTimer !== null && typeof window !== "undefined") {
      window.clearInterval(this.menuThemeTimer);
      this.menuThemeTimer = null;
    }
    if (this.menuThemeSource) {
      try {
        if (this.menuThemeGain && this.ctx) {
          this.menuThemeGain.gain.linearRampToValueAtTime(
            0.0001,
            this.ctx.currentTime + 0.25
          );
          this.menuThemeSource.stop(this.ctx.currentTime + 0.28);
        } else {
          this.menuThemeSource.stop();
        }
      } catch {
        // ignore
      }
      this.menuThemeSource = null;
      this.menuThemeGain = null;
    }
  }

  /** Navegação no carrossel (suave e confortável, abaixo da música) */
  public playMenuNavigate(): void {
    if (this.playBuffer("menu-move.mp3", 0.24, "sfx")) return;
    this.playFilteredNoise(0.065, {
      filterType: "bandpass",
      startFreq: 1600,
      endFreq: 3800,
      gain: 0.045,
      wet: 0.28,
    });
    this.playTone(760, 0.06, {
      type: "sine",
      gain: 0.05,
      endFreq: 1120,
      wet: 0.25,
    });
  }

  /** Confirmação suave de menu / DANCE! */
  public playMenuConfirm(): void {
    if (this.playBuffer("menu-select.mp3", 0.3, "sfx")) return;
    this.playFilteredNoise(0.16, {
      filterType: "bandpass",
      startFreq: 1100,
      endFreq: 4600,
      gain: 0.075,
      wet: 0.4,
    });
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      this.playTone(freq, 0.24, {
        type: "triangle",
        gain: 0.065,
        delaySec: idx * 0.028,
        wet: 0.4,
      });
    });
  }

  /** Voltar / fechar painel (suave) */
  public playMenuBack(): void {
    if (this.playBuffer("menu-back.mp3", 0.24, "sfx")) return;
    this.playFilteredNoise(0.09, {
      filterType: "bandpass",
      startFreq: 2800,
      endFreq: 950,
      gain: 0.05,
      wet: 0.25,
    });
    this.playTone(580, 0.08, {
      type: "sine",
      gain: 0.05,
      endFreq: 380,
      wet: 0.2,
    });
  }

  /** Troca de Coach na tela de preparação */
  public playCoachSwitch(): void {
    if (this.playBuffer("menu-move.mp3", 0.28, "sfx", 1.12)) return;
    this.playTone(640, 0.08, {
      type: "triangle",
      gain: 0.065,
      endFreq: 960,
      wet: 0.35,
    });
  }

  /** Entrada de jogador / pareamento de celular */
  public playPlayerJoin(): void {
    if (this.playBuffer("player-join.mp3", 0.36, "sfx")) return;
    [587.33, 739.99, 880.0, 1174.66].forEach((freq, idx) => {
      this.playTone(freq, 0.2, {
        type: "triangle",
        gain: 0.07,
        delaySec: idx * 0.04,
        wet: 0.4,
      });
    });
  }

  /** Contagem regressiva 3, 2, 1, DANCE! */
  public playCountdownTick(finalGo = false): void {
    if (!finalGo) {
      this.playTone(220, 0.14, {
        type: "sine",
        gain: 0.18,
        endFreq: 135,
        wet: 0.15,
      });
      this.playTone(660, 0.12, {
        type: "triangle",
        gain: 0.1,
        endFreq: 880,
        wet: 0.38,
      });
      return;
    }

    if (this.playBuffer("countdown.mp3", 0.52, "sfx")) return;
    this.playFilteredNoise(0.28, {
      filterType: "bandpass",
      startFreq: 900,
      endFreq: 5600,
      gain: 0.14,
      wet: 0.5,
    });
    this.playTone(130.81, 0.32, {
      type: "sine",
      gain: 0.2,
      endFreq: 55,
      wet: 0.1,
    });
    [523.25, 659.25, 783.99, 1046.5, 1567.98].forEach((freq, idx) => {
      this.playTone(freq, 0.38, {
        type: "triangle",
        gain: 0.1,
        delaySec: idx * 0.024,
        wet: 0.5,
      });
    });
  }

  public playGoldMoveCue(): void {
    this.playFilteredNoise(0.25, {
      filterType: "highpass",
      startFreq: 3600,
      endFreq: 7500,
      gain: 0.065,
      wet: 0.55,
    });
    [1046.5, 1318.51, 1567.98].forEach((freq, idx) => {
      this.playTone(freq, 0.24, {
        type: "sine",
        gain: 0.055,
        delaySec: idx * 0.045,
        wet: 0.6,
      });
    });
  }

  public playStarEarned(starNumber: number): void {
    const rate = 0.94 + Math.min(5, Math.max(1, starNumber)) * 0.035;
    if (this.playBuffer("star.mp3", 0.56, "sfx", rate)) return;

    const root = 523.25 + (starNumber - 1) * 65;
    [root, root * 1.25, root * 1.5, root * 2].forEach((freq, idx) => {
      this.playTone(freq, 0.32, {
        type: "triangle",
        gain: 0.1,
        delaySec: idx * 0.038,
        wet: 0.55,
      });
    });
  }

  public playSuperstar(): void {
    if (this.playBuffer("superstar.mp3", 0.64, "sfx")) return;
    [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98].forEach((f, idx) => {
      this.playTone(f, 0.48, {
        type: "triangle",
        gain: 0.11,
        delaySec: idx * 0.045,
        wet: 0.6,
      });
    });
    this.playFilteredNoise(0.7, {
      filterType: "bandpass",
      startFreq: 1200,
      endFreq: 3400,
      q: 0.7,
      gain: 0.08,
      wet: 0.65,
      channel: "crowd",
    });
  }

  public playMegastar(): void {
    if (this.playBuffer("megastar.mp3", 0.7, "sfx")) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0].forEach(
      (f, idx) => {
        this.playTone(f, 0.6, {
          type: "triangle",
          gain: 0.12,
          delaySec: idx * 0.045,
          wet: 0.65,
        });
      }
    );
    this.playFilteredNoise(1.0, {
      filterType: "bandpass",
      startFreq: 1400,
      endFreq: 4200,
      q: 0.6,
      gain: 0.1,
      wet: 0.7,
      channel: "crowd",
    });
  }

  public playPodiumFanfare(): void {
    if (this.playBuffer("podium.mp3", 0.65, "sfx")) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((freq, idx) => {
      this.playTone(freq, 0.52, {
        type: "triangle",
        gain: 0.12,
        delaySec: idx * 0.072,
        wet: 0.55,
      });
    });
    this.playFilteredNoise(1.3, {
      filterType: "bandpass",
      startFreq: 1100,
      endFreq: 2800,
      q: 0.6,
      gain: 0.09,
      delaySec: 0.15,
      wet: 0.7,
      channel: "crowd",
    });
  }

  public playRatingFeedback(rating: MoveRating, isGoldBonus: boolean): void {
    if (!this.ensureGraph()) return;

    if (isGoldBonus) {
      if (this.playBuffer("gold-move.mp3", 0.72, "sfx")) return;
      this.playFilteredNoise(0.32, {
        filterType: "bandpass",
        startFreq: 1800,
        endFreq: 7200,
        gain: 0.13,
        wet: 0.6,
      });
      [587.33, 739.99, 880, 1174.66, 1479.98, 1760].forEach((freq, idx) => {
        this.playTone(freq, 0.34, {
          type: "triangle",
          gain: 0.12,
          delaySec: idx * 0.036,
          wet: 0.55,
        });
      });
      return;
    }

    switch (rating) {
      case "PERFECT": {
        if (this.playBuffer("perfect.mp3", 0.55, "sfx")) return;
        this.playTone(880, 0.16, {
          type: "sine",
          gain: 0.09,
          endFreq: 1318.51,
          wet: 0.45,
        });
        this.playTone(1760, 0.2, {
          type: "triangle",
          gain: 0.06,
          delaySec: 0.02,
          wet: 0.55,
        });
        break;
      }
      case "SUPER": {
        if (this.playBuffer("super.mp3", 0.5, "sfx")) return;
        this.playTone(698.46, 0.15, {
          type: "sine",
          gain: 0.08,
          endFreq: 1046.5,
          wet: 0.4,
        });
        break;
      }
      case "GOOD": {
        if (this.playBuffer("good.mp3", 0.45, "sfx")) return;
        this.playTone(587.33, 0.13, {
          type: "triangle",
          gain: 0.07,
          endFreq: 783.99,
          wet: 0.32,
        });
        break;
      }
      case "OK": {
        if (this.playBuffer("ok.mp3", 0.4, "sfx")) return;
        this.playTone(466.16, 0.09, {
          type: "sine",
          gain: 0.05,
          wet: 0.22,
        });
        break;
      }
      case "X": {
        if (this.playBuffer("miss.mp3", 0.38, "sfx")) return;
        this.playTone(150, 0.11, {
          type: "sine",
          gain: 0.075,
          endFreq: 82,
          wet: 0.1,
        });
        break;
      }
    }
  }

  /** Reações da plateia (controladas pelo slider Plateia & Reações) */
  public playReaction(key: ReactionKey): void {
    if (!this.ensureGraph()) return;

    switch (key) {
      case "airhorn": {
        [349.23, 440, 523.25, 698.46].forEach((freq) => {
          this.playTone(freq, 0.3, {
            type: "sawtooth",
            gain: 0.05,
            endFreq: freq * 1.015,
            wet: 0.5,
            channel: "crowd",
          });
        });
        this.playTone(87.31, 0.22, {
          type: "sine",
          gain: 0.12,
          wet: 0.1,
          channel: "crowd",
        });
        break;
      }
      case "fire": {
        this.playFilteredNoise(0.28, {
          filterType: "bandpass",
          startFreq: 600,
          endFreq: 4800,
          gain: 0.12,
          wet: 0.5,
          channel: "crowd",
        });
        this.playTone(440, 0.22, {
          type: "triangle",
          gain: 0.085,
          endFreq: 1320,
          wet: 0.45,
          channel: "crowd",
        });
        break;
      }
      case "applause": {
        this.playFilteredNoise(0.85, {
          filterType: "bandpass",
          startFreq: 1200,
          endFreq: 3200,
          q: 0.65,
          gain: 0.11,
          wet: 0.7,
          channel: "crowd",
        });
        [523.25, 659.25, 783.99].forEach((freq, i) => {
          this.playTone(freq, 0.26, {
            type: "triangle",
            gain: 0.075,
            delaySec: i * 0.048,
            wet: 0.5,
            channel: "crowd",
          });
        });
        break;
      }
      case "laugh": {
        [659.25, 783.99, 659.25, 987.77].forEach((freq, idx) => {
          this.playTone(freq, 0.09, {
            type: "sine",
            gain: 0.08,
            delaySec: idx * 0.07,
            wet: 0.35,
            channel: "crowd",
          });
        });
        break;
      }
      case "fail": {
        this.playTone(760, 0.42, {
          type: "sine",
          gain: 0.085,
          endFreq: 210,
          wet: 0.35,
          channel: "crowd",
        });
        break;
      }
      case "crown": {
        [587.33, 739.99, 880, 1174.66, 1479.98].forEach((freq, idx) => {
          this.playTone(freq, 0.32, {
            type: "triangle",
            gain: 0.085,
            delaySec: idx * 0.045,
            wet: 0.55,
            channel: "crowd",
          });
        });
        break;
      }
    }
  }
}

export const soundEngine = new PartySoundEngine();
