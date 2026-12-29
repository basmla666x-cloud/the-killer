// WAV audio player with real-time RMS amplitude sampling for lip synchronization
class AudioLipSyncPlayer {
  private audioEl: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private currentSource: MediaElementAudioSourceNode | null = null;
  private stopResolver: (() => void) | null = null;

  stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.src = '';
      } catch {
        // ignore
      }
      this.audioEl = null;
    }
    if (this.currentSource) {
      try {
        this.currentSource.disconnect();
      } catch {
        // ignore
      }
      this.currentSource = null;
    }
    if (this.stopResolver) {
      const r = this.stopResolver;
      this.stopResolver = null;
      r();
    }
  }

  async playWavBase64(
    base64: string,
    mimeType: string,
    options: {
      volume: number;
      playbackRate: number;
      onAmplitude?: (amp: number) => void;
    },
  ): Promise<boolean> {
    this.stop();

    return new Promise((resolve) => {
      try {
        const audio = new Audio(`data:${mimeType};base64,${base64}`);
        audio.volume = Math.max(0, Math.min(1, options.volume));
        audio.playbackRate = Math.max(0.75, Math.min(1.5, options.playbackRate));
        this.audioEl = audio;
        this.stopResolver = () => resolve(true);

        let dataArray: Uint8Array<ArrayBuffer> | null = null;
        if (options.onAmplitude && typeof window !== 'undefined') {
          try {
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (AudioCtx) {
              if (!this.ctx) this.ctx = new AudioCtx();
              if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
              const source = this.ctx.createMediaElementSource(audio);
              const analyser = this.ctx.createAnalyser();
              analyser.fftSize = 256;
              source.connect(analyser);
              analyser.connect(this.ctx.destination);
              this.currentSource = source;
              this.analyser = analyser;
              dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
            }
          } catch {
            // AudioContext lip-sync fallback to gentle synthetic pulse
          }
        }

        const tick = () => {
          if (!this.audioEl || this.audioEl.paused || this.audioEl.ended) {
            options.onAmplitude?.(0);
            return;
          }
          if (this.analyser && dataArray) {
            this.analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            const bins = Math.min(32, dataArray.length);
            for (let i = 0; i < bins; i++) sum += dataArray[i];
            const norm = Math.min(1, sum / (bins * 115));
            options.onAmplitude?.(norm);
          } else {
            options.onAmplitude?.(0.35 + Math.abs(Math.sin(performance.now() * 0.018)) * 0.55);
          }
          this.rafId = requestAnimationFrame(tick);
        };

        audio.onplay = () => {
          this.rafId = requestAnimationFrame(tick);
        };
        audio.onended = () => {
          options.onAmplitude?.(0);
          this.stop();
        };
        audio.onerror = () => {
          options.onAmplitude?.(0);
          if (this.stopResolver) {
            this.stopResolver = null;
          }
          resolve(false);
        };

        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            options.onAmplitude?.(0);
            if (this.stopResolver) this.stopResolver = null;
            resolve(false);
          });
        }
      } catch {
        options.onAmplitude?.(0);
        resolve(false);
      }
    });
  }
}

export const audioPlayer = new AudioLipSyncPlayer();
