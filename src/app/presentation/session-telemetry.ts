import { signal } from "@angular/core"
import {
  SessionMetrics,
  SpeechRateMeter,
  type SessionRecord,
} from "./speech-metrics"

// Signals shown in the "Status da IA" panel plus the per-session counters sent
// to the backend. Created by PresentationService (no dependency injection).
export class SessionTelemetry {
  readonly confidence = signal<number | null>(null)
  readonly latencyMs = signal<number | null>(null)
  readonly speechRate = signal<number | null>(null)
  private readonly metrics = new SessionMetrics()
  private readonly rate = new SpeechRateMeter()

  begin(presentationId: string, scriptId: string, now: number): void {
    this.clearLive()
    this.metrics.begin(presentationId, scriptId, now)
  }

  readingStarted(kind: "voice" | "simulation"): void {
    this.metrics.readingStarted(kind)
  }

  intervention(): void {
    this.metrics.intervention()
  }

  recordLatency(ms: number): void {
    this.metrics.latency.add(ms)
    this.latencyMs.set(this.metrics.latency.recentMean)
  }

  recordConfidence(value: number): void {
    if (Number.isFinite(value) && value > 0 && value <= 1)
      this.confidence.set(value)
  }

  recordWords(words: number, now: number): void {
    this.rate.add(words, now)
  }

  refreshRate(now: number, listening: boolean): void {
    this.speechRate.set(listening ? this.rate.rate(now) : null)
  }

  finish(now: number, progress: number, completed: boolean): SessionRecord | null {
    const record = this.metrics.toRecord(now, progress, completed)
    this.metrics.reset()
    this.clearLive()
    return record
  }

  private clearLive(): void {
    this.rate.reset()
    this.confidence.set(null)
    this.latencyMs.set(null)
    this.speechRate.set(null)
  }
}
