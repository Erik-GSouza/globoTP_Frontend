import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostListener,
  effect,
  OnChanges,
  OnDestroy,
  inject,
  input,
  signal,
} from "@angular/core"
import { Router, RouterLink } from "@angular/router"
import { ApiClient } from "../../core/api-client.service"
import { blockTypes, type Script } from "../../models/script.model"
import { plainText } from "../../models/formatted-text"
import { meterSegments } from "../../presentation/microphone-meter"
import { PresentationService } from "../../presentation/presentation.service"
import { PresenterWindowService } from "../../presentation/presenter-window.service"
import { PresenterViewComponent } from "../../presenter-view/presenter-view.component"
import { ScriptReaderComponent } from "../../script-reader/script-reader.component"

@Component({
  selector: "tp-operator",
  standalone: true,
  imports: [ScriptReaderComponent, PresenterViewComponent, RouterLink],
  providers: [PresenterWindowService],
  templateUrl: "./operator.component.html",
  styleUrl: "./operator.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OperatorComponent implements OnChanges, OnDestroy {
  readonly script = input.required<Script>()
  protected readonly presentation = inject(PresentationService)
  protected readonly projection = inject(PresenterWindowService)
  protected readonly session = inject(ApiClient)
  private readonly router = inject(Router)
  protected readonly time = signal(new Date())
  protected readonly online = signal(navigator.onLine)
  protected readonly segmentIndexes = Array.from(
    { length: meterSegments },
    (_, index) => index,
  )
  protected readonly maxSpeechRate = 240
  protected readonly simulatorOpen = signal(false)
  protected readonly connection = computed(() => {
    const speech = this.presentation.speech
    if (this.presentation.simulationMode())
      return { label: "Simulado", tone: "neutral" }
    if (!this.online()) return { label: "Sem internet", tone: "bad" }
    switch (speech.phase()) {
      case "listening":
        return { label: "Conectado", tone: "good" }
      case "starting":
        return { label: "Conectando…", tone: "neutral" }
      case "error":
        return { label: "Falha", tone: "bad" }
      default:
        return { label: "Inativo", tone: "neutral" }
    }
  })
  protected readonly microphone = computed(() => {
    if (this.presentation.simulating()) return "Simulado"
    switch (this.presentation.meter.state()) {
      case "on":
        return "Ativo"
      case "starting":
        return "Iniciando…"
      case "unavailable":
        return "Indisponível"
      default:
        return "Desligado"
    }
  })
  protected readonly confidencePercent = computed(() => {
    const value = this.presentation.telemetry.confidence()
    return value === null ? null : Math.round(value * 100)
  })
  protected readonly rateBarPercent = computed(() =>
    Math.min(
      100,
      ((this.presentation.telemetry.speechRate() ?? 0) / this.maxSpeechRate) *
        100,
    ),
  )
  protected readonly modeLabel = computed(() =>
    this.presentation.simulationMode()
      ? "Simulação"
      : this.presentation.mode() === "voice"
        ? "Automático (voz)"
        : "Manual",
  )
  protected readonly productionNotes = computed(() =>
    this.script().blocks.filter((block) => block.tipo !== "fala"),
  )
  protected readonly plainText = plainText
  protected blockTypeLabel(value: string): string {
    return blockTypes.find(([key]) => key === value)?.[1] ?? value
  }
  private readonly clockTimer = window.setInterval(() => {
    this.time.set(new Date())
    this.presentation.refreshMetrics()
  }, 1000)

  constructor() {
    effect(() => {
      if (!this.session.account()) {
        this.projection.end()
        this.presentation.end()
      }
    })
  }

  protected setReadingMode(event: Event): void {
    const value = (event.target as HTMLSelectElement).value
    if (value === "voice" || value === "manual")
      this.presentation.setMode(value)
  }

  @HostListener("window:online")
  @HostListener("window:offline")
  protected updateOnline(): void {
    this.online.set(navigator.onLine)
  }

  protected toggleSimulationMode(event: Event): void {
    this.presentation.setSimulationMode(
      event.target instanceof HTMLInputElement && event.target.checked,
    )
  }

  protected clockText(): string {
    return this.time().toLocaleTimeString("pt-BR", { hour12: false })
  }

  protected inputNumber(event: Event): number {
    return event.target instanceof HTMLInputElement
      ? Number(event.target.value)
      : NaN
  }

  protected inputChecked(event: Event): boolean {
    return event.target instanceof HTMLInputElement && event.target.checked
  }

  protected formatSpacing(value: number): string {
    return value.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  @HostListener("window:keydown", ["$event"])
  protected handleShortcut(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
    const target = event.target
    if (
      target instanceof Element &&
      target.closest(
        "input, textarea, select, button, a, summary, [role=button], [role=slider], [contenteditable]:not([contenteditable=false])",
      )
    )
      return
    if (event.repeat) {
      if ([" ", "ArrowLeft", "ArrowRight", "Home"].includes(event.key))
        event.preventDefault()
      return
    }
    if (event.key === " ") this.presentation.toggle()
    else if (event.key === "ArrowLeft") this.presentation.step(-1)
    else if (event.key === "ArrowRight") this.presentation.step(1)
    else if (event.key === "Home") this.presentation.restart()
    else return
    event.preventDefault()
  }

  protected logout(): void {
    this.projection.end()
    this.presentation.end()
    this.session.logout()
    void this.router.navigateByUrl("/login", { replaceUrl: true })
  }

  ngOnChanges(): void {
    this.projection.end()
    this.presentation.begin(this.script())
  }

  ngOnDestroy(): void {
    window.clearInterval(this.clockTimer)
    this.projection.end()
    this.presentation.end()
  }
}
