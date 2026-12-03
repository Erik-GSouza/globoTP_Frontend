// Pure helpers (no Angular) for the "Status da IA" panel and the management
// dashboard. Every number comes from a real measurement; nothing is invented.

interface RateSample {
  readonly at: number
  readonly words: number
}

// Words per minute over a short sliding window. A silent stretch lowers the
// value because the window span keeps growing until old samples expire.
export class SpeechRateMeter {
  private samples: RateSample[] = []

  constructor(
    private readonly windowMs = 15_000,
    private readonly minSpanMs = 3_000,
    private readonly maxWordsPerSample = 12,
  ) {}

  add(words: number, now: number): void {
    if (!Number.isFinite(words) || words <= 0) return
    this.samples.push({ at: now, words: Math.min(words, this.maxWordsPerSample) })
    this.prune(now)
  }

  rate(now: number): number | null {
    this.prune(now)
    if (!this.samples.length) return null
    const total = this.samples.reduce((sum, sample) => sum + sample.words, 0)
    const span = Math.min(
      this.windowMs,
      Math.max(this.minSpanMs, now - this.samples[0].at),
    )
    return Math.round((total * 60_000) / span)
  }

  reset(): void {
    this.samples = []
  }

  private prune(now: number): void {
    this.samples = this.samples.filter(
      (sample) => sample.at >= now - this.windowMs,
    )
  }
}

export class LatencyStats {
  private total = 0
  private count = 0
  private latest: number[] = []

  constructor(private readonly recentSize = 10) {}

  add(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0 || ms > 30_000) return
    this.total += ms
    this.count++
    this.latest.push(ms)
    if (this.latest.length > this.recentSize) this.latest.shift()
  }

  get samples(): number {
    return this.count
  }

  get mean(): number | null {
    return this.count ? Math.round(this.total / this.count) : null
  }

  get recentMean(): number | null {
    return this.latest.length
      ? Math.round(this.latest.reduce((a, b) => a + b, 0) / this.latest.length)
      : null
  }

  reset(): void {
    this.total = 0
    this.count = 0
    this.latest = []
  }
}

// Body of POST /api/sessoes.
export interface SessionRecord {
  readonly apresentacaoId: string
  readonly roteiroId: string
  readonly iniciadaEm: string
  readonly finalizadaEm: string
  readonly usouVoz: boolean
  readonly simulada: boolean
  readonly concluida: boolean
  readonly progressoFinal: number
  readonly intervencoesManuais: number
  readonly latenciaMediaMs: number | null
  readonly amostrasLatencia: number
}

interface SessionBase {
  readonly presentationId: string
  readonly scriptId: string
  readonly startedAt: number
}

export class SessionMetrics {
  readonly latency = new LatencyStats()
  private base: SessionBase | null = null
  private usedVoice = false
  private usedSimulation = false
  private interventions = 0

  begin(presentationId: string, scriptId: string, startedAt: number): void {
    this.reset()
    this.base = { presentationId, scriptId, startedAt }
  }

  readingStarted(kind: "voice" | "simulation"): void {
    this.usedVoice = true
    if (kind === "simulation") this.usedSimulation = true
  }

  // Any manual correction of the position counts as an intervention: it means
  // the automatic reading did not do the job on its own.
  intervention(): void {
    this.interventions++
  }

  get interventionCount(): number {
    return this.interventions
  }

  // Returns null when there is nothing worth reporting: the operator opened the
  // script but never read it, or the script identifier is unusable.
  toRecord(
    now: number,
    progress: number,
    completed: boolean,
  ): SessionRecord | null {
    const base = this.base
    if (!base || !/^[a-f\d]{24}$/i.test(base.scriptId)) return null
    if (!this.usedVoice && this.interventions === 0) return null
    const samples = this.latency.samples
    return {
      apresentacaoId: base.presentationId,
      roteiroId: base.scriptId,
      iniciadaEm: new Date(base.startedAt).toISOString(),
      finalizadaEm: new Date(Math.max(now, base.startedAt)).toISOString(),
      usouVoz: this.usedVoice,
      simulada: this.usedSimulation,
      concluida: completed,
      progressoFinal: Math.max(0, Math.min(100, Math.round(progress))),
      intervencoesManuais: this.interventions,
      latenciaMediaMs: samples ? this.latency.mean : null,
      amostrasLatencia: samples,
    }
  }

  reset(): void {
    this.base = null
    this.usedVoice = false
    this.usedSimulation = false
    this.interventions = 0
    this.latency.reset()
  }
}
