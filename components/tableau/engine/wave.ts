import { sharedAudioContext } from "@/lib/voice/mic";
import { clamp, lerp } from "./clock";

/**
 * Voice pill: orb + live 20-bar waveform (prototype lines 744–765). Modes:
 * idle / talk (driven by narration boundary kicks) / listen (driven by the
 * real microphone level when available) / think.
 */

export type WaveMode = "idle" | "talk" | "listen" | "think";

/**
 * Level of a live microphone stream, 0–1, read with a Web Audio AnalyserNode.
 * On the visit's one AudioContext, opened in the tap that starts the
 * recording (hooks/useVoiceDictation.ts): one made here, after the wait for
 * the microphone, would stay suspended on an iPhone or an iPad.
 */
export class MicMeter {
  private readonly ac: AudioContext;
  private readonly source: MediaStreamAudioSourceNode;
  private readonly analyser: AnalyserNode;
  private readonly buf: Uint8Array<ArrayBuffer>;
  private smooth = 0;

  constructor(stream: MediaStream) {
    const ac = sharedAudioContext();
    if (!ac) throw new Error("no AudioContext");
    this.ac = ac;
    this.source = this.ac.createMediaStreamSource(stream);
    this.analyser = this.ac.createAnalyser();
    this.analyser.fftSize = 512;
    this.source.connect(this.analyser);
    this.buf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
  }

  /** False while the audio context is suspended (no gesture yet): the simulated wave is used then. */
  get live(): boolean {
    return this.ac.state === "running";
  }

  level(): number {
    this.analyser.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = (this.buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.buf.length);
    // Speech RMS sits around 0.02–0.25: map it to 0–1 with a soft knee.
    const target = clamp(rms * 5.5, 0, 1);
    this.smooth = target > this.smooth ? lerp(this.smooth, target, 0.5) : lerp(this.smooth, target, 0.12);
    return this.smooth;
  }

  close(): void {
    try {
      this.source.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}

export class Wave {
  mode: WaveMode = "idle";
  lvl = 0;
  k = 0;
  mic: MicMeter | null = null;

  constructor(
    private readonly bars: HTMLElement[],
    private readonly orb: HTMLElement,
    /** prefers-reduced-motion: smaller swings and a slower orb. */
    private readonly gentle: boolean
  ) {}

  kick(): void {
    this.k = 1;
  }

  tick(now: number, dt: number): void {
    const t = now / 1000;
    const m = this.mode;
    const nb = this.bars.length;
    const mic = m === "listen" && this.mic && this.mic.live ? this.mic.level() : null;
    const target =
      m === "talk"
        ? 0.55 + 0.25 * Math.sin(t * 5.2) * Math.sin(t * 1.7 + 0.6) + 0.2 * this.k
        : m === "listen"
          ? mic !== null
            ? 0.15 + 0.8 * mic
            : 0.35 + 0.4 * Math.abs(Math.sin(t * 3.1) * Math.sin(t * 7.3))
          : m === "think"
            ? 0.32
            : 0.04;
    this.lvl = lerp(this.lvl, this.gentle ? target * 0.6 : target, 1 - Math.exp(-dt * 9));
    this.k *= Math.exp(-dt * 6);
    const amp = this.gentle ? 0.6 : 1;
    for (let i = 0; i < nb; i++) {
      const c = 1 - Math.pow((i - (nb - 1) / 2) / (nb / 2), 2) * 0.55;
      let h: number;
      if (m === "talk") {
        const env = 0.3 + 0.7 * Math.abs(Math.sin(t * 6.3 + Math.sin(t * 1.3) * 2));
        h = 0.1 + env * c * (0.45 + 0.3 * Math.sin(t * 13.7 + i * 1.9) + 0.25 * Math.sin(t * 7.1 + i * 0.73)) * (0.85 + this.k * 0.35) * amp;
      } else if (m === "listen") {
        h = mic !== null ? 0.08 + c * mic * (0.55 + 0.45 * Math.abs(Math.sin(t * 9 + i * 2.3))) : 0.08 + c * Math.abs(Math.sin(t * 9 + i * 2.3) * Math.sin(t * 2.7 + i * 0.4)) * 0.9 * amp;
      } else if (m === "think") h = 0.12 + 0.32 * (0.5 + 0.5 * Math.sin(t * 7 - i * 0.55)) * c * amp;
      else h = 0.07 + 0.03 * Math.sin(t * 2 + i * 0.5);
      this.bars[i].style.transform = `scaleY(${clamp(h, 0.05, 1).toFixed(3)})`;
    }
    this.orb.style.setProperty("--lvl", this.lvl.toFixed(3));
    const spin = (m === "think" ? 260 : m === "idle" ? 24 : 70) * (this.gentle ? 0.35 : 1);
    this.orb.style.setProperty("--a", `${((t * spin) % 360).toFixed(1)}deg`);
  }

  setMic(stream: MediaStream | null): void {
    if (this.mic) {
      this.mic.close();
      this.mic = null;
    }
    if (!stream) return;
    try {
      this.mic = new MicMeter(stream);
    } catch {
      this.mic = null;
    }
  }

  destroy(): void {
    this.setMic(null);
  }
}
