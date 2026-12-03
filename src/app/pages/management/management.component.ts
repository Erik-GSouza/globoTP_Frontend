import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from "@angular/core"
import { Router, RouterLink } from "@angular/router"
import { ApiClient, ApiError } from "../../core/api-client.service"
import { SessionsService } from "../../core/sessions.service"
import { dayLabel, type SessionsSummary } from "../../models/sessions-summary"

interface Bar {
  readonly label: string
  readonly value: number
  readonly height: number
}

function toBars(
  summary: SessionsSummary,
  pick: (day: SessionsSummary["perDay"][number]) => number,
): ReadonlyArray<Bar> {
  const total = summary.perDay.length
  const max = Math.max(1, ...summary.perDay.map(pick))
  return summary.perDay.map((day, index) => ({
    label: dayLabel(index, total, day.date),
    value: pick(day),
    height: (pick(day) / max) * 100,
  }))
}

@Component({
  selector: "tp-management",
  standalone: true,
  imports: [RouterLink],
  templateUrl: "./management.component.html",
  styleUrl: "./management.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ManagementComponent implements OnInit {
  protected readonly session = inject(ApiClient)
  private readonly sessions = inject(SessionsService)
  private readonly router = inject(Router)
  protected readonly periods = [7, 14, 30] as const
  protected readonly days = signal<number>(7)
  protected readonly includeSimulated = signal(false)
  protected readonly loading = signal(true)
  protected readonly error = signal<string | null>(null)
  protected readonly summary = signal<SessionsSummary | null>(null)
  private requestId = 0

  protected readonly automaticBars = computed(() => {
    const summary = this.summary()
    return summary ? toBars(summary, (day) => day.automaticScripts) : []
  })
  protected readonly manualBars = computed(() => {
    const summary = this.summary()
    return summary ? toBars(summary, (day) => day.manualInterventions) : []
  })

  ngOnInit(): void {
    void this.load()
  }

  protected setDays(value: number): void {
    this.days.set(value)
    void this.load()
  }

  protected setIncludeSimulated(event: Event): void {
    this.includeSimulated.set(
      event.target instanceof HTMLInputElement && event.target.checked,
    )
    void this.load()
  }

  protected async load(): Promise<void> {
    const request = ++this.requestId
    this.loading.set(true)
    this.error.set(null)
    try {
      const summary = await this.sessions.summary(
        this.days(),
        this.includeSimulated(),
      )
      if (request === this.requestId) this.summary.set(summary)
    } catch (error) {
      if (request !== this.requestId) return
      this.summary.set(null)
      this.error.set(
        error instanceof ApiError && error.status === 403
          ? "Esta conta não tem permissão para ver o Painel da Gestão."
          : error instanceof Error
            ? error.message
            : "Não foi possível carregar o painel.",
      )
    } finally {
      if (request === this.requestId) this.loading.set(false)
    }
  }

  protected logout(): void {
    this.session.logout()
    void this.router.navigateByUrl("/login", { replaceUrl: true })
  }
}
