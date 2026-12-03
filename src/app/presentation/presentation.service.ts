import { Injectable, computed, inject, signal } from "@angular/core"
import { createReaderScript, type Script, sectionAt } from "../models/script.model"
import {
  defaultOperatorSettings,
  defaultPresenterSettings,
  type ActivePresentation,
  type PresentationView,
  type ReadingState,
} from "./presentation.model"

import { SpeechService } from "./speech.service"
import { alignTranscript } from "./speech-alignment"
import { createPresentationId } from "./presentation-id"
import { MicrophoneMeter } from "./microphone-meter"
import { SessionTelemetry } from "./session-telemetry"
import type { SessionRecord } from "./speech-metrics"

const simulatedWordsPerMinute = 150

@Injectable({ providedIn: "root" })
export class PresentationService {
  private readonly current = signal<ActivePresentation | null>(null)
  private readonly position = signal(0)
  private readonly status = signal<ReadingState>("waiting")
  readonly speech = inject(SpeechService)
  readonly mode = signal<"voice" | "manual">("voice")
  readonly matchFound = signal<boolean | null>(null)
  // Retranca (story slug) of the word being read.
  readonly currentSection = computed(() =>
    sectionAt(this.reader().sections, Math.max(0, this.index() - 1)),
  )
  // Real measurements (microphone level, latency, confidence, speech rate) and
  // the counters sent to the management dashboard.
  readonly meter = new MicrophoneMeter()
  readonly telemetry = new SessionTelemetry()
  // Demonstration only: advances the text at a fixed pace without a microphone.
  // Sessions that use it are flagged "simulada" and kept out of the dashboard.
  readonly simulationMode = signal(false)
  readonly simulating = signal(false)
  // Set by SessionReporter; receives the finished session when it is worth saving.
  sessionEnded: ((record: SessionRecord) => void) | null = null
  private simulationTimer: ReturnType<typeof setInterval> | undefined
  private readonly operator = signal(defaultOperatorSettings())
  private readonly presenter = signal(defaultPresenterSettings())
  private readonly currentView = signal<PresentationView>("operator")

  readonly active = this.current.asReadonly()
  readonly index = this.position.asReadonly()
  readonly state = this.status.asReadonly()
  readonly operatorSettings = this.operator.asReadonly()
  readonly presenterSettings = this.presenter.asReadonly()
  readonly view = this.currentView.asReadonly()
  readonly reader = computed(() =>
    createReaderScript(this.current()?.script.content ?? ""),
  )
  readonly totalWords = computed(() => this.reader().totalWords)
  readonly stateLabel = computed(() => {
    if (this.state() === "completed") return "Leitura concluída"
    if (this.state() === "paused") return "Leitura pausada"
    if (this.mode() === "manual") return "Controle manual"
    if (this.state() === "running") {
      if (this.simulating()) return "Simulação em andamento"
      return this.speech.phase() === "starting"
        ? "Conectando microfone…"
        : "Acompanhando a fala"
    }
    return "Aguardando início da leitura"
  })
  readonly progress = computed(() => {
    const total = this.totalWords()
    if (total === 0) return 0
    return this.index() >= total
      ? 100
      : Math.floor((this.index() / total) * 100)
  })
  readonly toggleLabel = computed(() => {
    if (this.state() === "running") return "Pausar leitura"
    if (this.state() === "paused") return "Retomar leitura"
    if (this.state() === "completed") return "Leitura concluída"
    return this.simulationMode() ? "Iniciar simulação" : "Iniciar leitura por voz"
  })

  begin(script: Script): void {
    this.end()
    // Read a snapshot, never a live editor draft or a mutable stored record.
    this.current.set({
      id: createPresentationId(),
      script: { title: script.title, content: script.content },
    })
    this.operator.set(defaultOperatorSettings())
    this.presenter.set(defaultPresenterSettings())
    this.mode.set(this.speech.supported ? "voice" : "manual")
    this.matchFound.set(null)
    this.currentView.set("operator")
    this.simulationMode.set(false)
    this.telemetry.begin(this.current()?.id ?? "", script.id, Date.now())
  }

  toggle(): void {
    if (
      !this.active() ||
      this.state() === "completed" ||
      this.mode() === "manual"
    )
      return
    if (this.state() === "running") {
      this.pause()
      return
    }
    if (this.simulationMode()) {
      this.startSimulation()
      return
    }
    this.status.set("running")
    this.telemetry.readingStarted("voice")
    this.speech.start(
      (text, final, confidence) => {
        if (!this.active() || this.state() !== "running") return
        const now = Date.now()
        const latency = this.meter.takeLatency(now)
        if (latency !== null) this.telemetry.recordLatency(latency)
        if (final && confidence !== undefined)
          this.telemetry.recordConfidence(confidence)
        const previous = this.index()
        const next = alignTranscript(
          this.reader()
            .lines.flat()
            .map((word) => word.text),
          text,
          this.index(),
          final,
        )
        this.matchFound.set(next !== null)
        if (next !== null) {
          this.position.set(next)
          if (next > previous) this.telemetry.recordWords(next - previous, now)
          this.refreshMetrics()
          if (next === this.totalWords()) {
            this.stopListening()
            this.status.set("completed")
          }
        }
      },
      () => {
        this.meter.stop()
        if (this.active() && this.state() !== "completed")
          this.status.set("paused")
      },
      // The level meter opens its own capture only after recognition is
      // listening, so the two never compete for the permission prompt.
      () => {
        if (this.state() === "running" && this.meter.state() === "off")
          void this.meter.start()
      },
    )
  }
  pause(): void {
    this.stopListening()
    if (this.active() && this.state() !== "completed") this.status.set("paused")
  }
  restart(): void {
    if (!this.active()) return
    // Going back to the start after reading began is a manual correction.
    if (this.index() > 0) this.telemetry.intervention()
    this.stopListening()
    this.speech.clear()
    this.matchFound.set(null)
    this.position.set(0)
    this.status.set("waiting")
  }
  step(direction: -1 | 1): void {
    if (!this.active()) return
    this.telemetry.intervention()
    this.stopListening()
    const next = Math.max(
      0,
      Math.min(this.totalWords(), this.index() + direction),
    )
    this.position.set(next)
    this.status.set(next === this.totalWords() ? "completed" : "paused")
  }
  seek(index: number): void {
    if (!this.active() || !Number.isInteger(index)) return
    this.telemetry.intervention()
    this.stopListening()
    this.position.set(Math.max(0, Math.min(this.totalWords() - 1, index)))
    this.status.set("paused")
  }
  setMode(mode: "voice" | "manual"): void {
    this.pause()
    this.mode.set(mode)
    if (mode === "manual") this.simulationMode.set(false)
    this.matchFound.set(null)
  }

  setSimulationMode(enabled: boolean): void {
    if (!this.active()) return
    this.pause()
    this.simulationMode.set(enabled)
    if (enabled) this.mode.set("voice")
    this.matchFound.set(null)
  }

  // Called by the operator clock so the speech rate decays during silence.
  refreshMetrics(): void {
    this.telemetry.refreshRate(Date.now(), this.state() === "running")
  }

  setView(view: PresentationView): void {
    this.currentView.set(view)
  }

  setFontSize(view: PresentationView, value: number): void {
    if (!Number.isFinite(value)) return
    const fontSize = Math.round(
      Math.max(28, Math.min(view === "operator" ? 96 : 144, value)),
    )
    if (view === "operator")
      this.operator.update((settings) => ({ ...settings, fontSize }))
    else this.presenter.update((settings) => ({ ...settings, fontSize }))
  }

  setLineHeight(view: PresentationView, value: number): void {
    if (!Number.isFinite(value)) return
    const lineHeight = Number(Math.max(1.2, Math.min(2, value)).toFixed(2))
    if (view === "operator")
      this.operator.update((settings) => ({ ...settings, lineHeight }))
    else this.presenter.update((settings) => ({ ...settings, lineHeight }))
  }

  setContrast(view: PresentationView, highContrast: boolean): void {
    if (view === "operator")
      this.operator.update((settings) => ({ ...settings, highContrast }))
    else this.presenter.update((settings) => ({ ...settings, highContrast }))
  }

  setMirror(axis: "horizontal" | "vertical", enabled: boolean): void {
    this.presenter.update((settings) =>
      axis === "horizontal"
        ? { ...settings, mirrorHorizontal: enabled }
        : { ...settings, mirrorVertical: enabled },
    )
  }

  end(): void {
    const record = this.active()
      ? this.telemetry.finish(
          Date.now(),
          this.progress(),
          this.state() === "completed",
        )
      : null
    this.stopListening()
    this.speech.clear()
    this.current.set(null)
    this.position.set(0)
    this.status.set("waiting")
    this.matchFound.set(null)
    this.simulationMode.set(false)
    if (record) this.sessionEnded?.(record)
  }

  private stopListening(): void {
    this.speech.stop()
    this.meter.stop()
    this.stopSimulation()
  }

  private stopSimulation(): void {
    clearInterval(this.simulationTimer)
    this.simulationTimer = undefined
    this.simulating.set(false)
  }

  private startSimulation(): void {
    this.status.set("running")
    this.simulating.set(true)
    this.matchFound.set(true)
    this.telemetry.readingStarted("simulation")
    this.simulationTimer = setInterval(
      () => this.simulateWord(),
      Math.round(60_000 / simulatedWordsPerMinute),
    )
  }

  private simulateWord(): void {
    const total = this.totalWords()
    const next = Math.min(total, this.index() + 1)
    this.position.set(next)
    this.telemetry.recordWords(1, Date.now())
    this.telemetry.recordConfidence(0.93 + Math.random() * 0.06)
    if (next % 5 === 0) this.telemetry.recordLatency(120 + Math.random() * 80)
    this.meter.showSimulated(0.35 + Math.random() * 0.5)
    this.refreshMetrics()
    if (next >= total) {
      this.stopListening()
      this.status.set("completed")
    }
  }
}
