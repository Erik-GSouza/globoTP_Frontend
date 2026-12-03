import { signal } from "@angular/core"

export type MicrophoneState = "off" | "starting" | "on" | "unavailable"

export const meterSegments = 24
const loudThreshold = 0.3
const onsetSilenceMs = 700
const onsetExpiryMs = 8_000

// Reads the real input level with Web Audio, independently of SpeechRecognition
// (which does not expose audio). Also detects voice onset so the first
// recognised text after it gives a measured recognition latency.
// Nothing is recorded or stored: only a level number is kept.
export class MicrophoneMeter {
  readonly state = signal<MicrophoneState>("off")
  readonly segments = signal(0)
  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private buffer: Float32Array<ArrayBuffer> | null = null
  private timer: ReturnType<typeof setInterval> | undefined
  private generation = 0
  private level = 0
  private onsetAt: number | null = null
  private lastLoudAt = 0

  async start(): Promise<void> {
    this.stop()
    const generation = this.generation
    const devices =
      typeof navigator === "undefined" ? undefined : navigator.mediaDevices
    if (!devices?.getUserMedia || typeof AudioContext === "undefined") {
      this.state.set("unavailable")
      return
    }
    this.state.set("starting")
    let stream: MediaStream | null = null
    try {
      stream = await devices.getUserMedia({ audio: true })
      if (generation !== this.generation) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const context = new AudioContext()
      void context.resume().catch(() => undefined)
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0
      context.createMediaStreamSource(stream).connect(analyser)
      this.stream = stream
      this.context = context
      this.analyser = analyser
      this.buffer = new Float32Array(analyser.fftSize)
      this.timer = setInterval(() => this.sample(), 50)
      this.state.set("on")
    } catch {
      stream?.getTracks().forEach((track) => track.stop())
      if (generation === this.generation) this.state.set("unavailable")
    }
  }

  stop(): void {
    this.generation++
    clearInterval(this.timer)
    this.timer = undefined
    this.stream?.getTracks().forEach((track) => track.stop())
    void this.context?.close().catch(() => undefined)
    this.stream = null
    this.context = null
    this.analyser = null
    this.buffer = null
    this.level = 0
    this.onsetAt = null
    this.segments.set(0)
    this.state.set("off")
  }

  // Only the simulator calls this; real reads never do.
  showSimulated(level: number): void {
    this.segments.set(
      Math.round(Math.max(0, Math.min(1, level)) * meterSegments),
    )
  }

  // Milliseconds since the last voice onset, once. Null if no onset is pending.
  takeLatency(now: number): number | null {
    const onset = this.onsetAt
    this.onsetAt = null
    if (onset === null) return null
    const elapsed = now - onset
    return elapsed >= 0 && elapsed <= onsetExpiryMs ? elapsed : null
  }

  private sample(): void {
    if (!this.analyser || !this.buffer) return
    this.analyser.getFloatTimeDomainData(this.buffer)
    let sum = 0
    for (const value of this.buffer) sum += value * value
    const rms = Math.sqrt(sum / this.buffer.length)
    // Map -60 dBFS..-10 dBFS to 0..1.
    const decibels = 20 * Math.log10(Math.max(rms, 1e-8))
    const raw = Math.max(0, Math.min(1, (decibels + 60) / 50))
    this.level = Math.max(raw, this.level * 0.85)
    this.segments.set(Math.round(this.level * meterSegments))
    const now = Date.now()
    if (raw >= loudThreshold) {
      if (this.onsetAt === null && now - this.lastLoudAt > onsetSilenceMs)
        this.onsetAt = now
      this.lastLoudAt = now
    }
  }
}
