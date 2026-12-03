// Adapter for GET /api/sessoes/resumo. Validates the shape before the
// dashboard draws anything.

export interface DailySummary {
  readonly date: string
  readonly sessions: number
  readonly automaticScripts: number
  readonly manualInterventions: number
  readonly latencyMs: number | null
}

export interface PeriodSummary {
  readonly sessions: number
  readonly automaticScripts: number
  readonly manualInterventions: number
  readonly latencyMs: number | null
}

export interface SessionsSummary {
  readonly days: number
  readonly includesSimulated: boolean
  readonly today: DailySummary
  readonly period: PeriodSummary
  readonly perDay: ReadonlyArray<DailySummary>
}

const invalid = () =>
  new Error("O resumo retornado pelo servidor é inválido.")

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw invalid()
  return value
}

function latency(value: unknown): number | null {
  if (value === null) return null
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw invalid()
  return value
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw invalid()
  return value as Record<string, unknown>
}

function parseDay(value: unknown): DailySummary {
  const day = record(value)
  if (typeof day["data"] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day["data"]))
    throw invalid()
  return {
    date: day["data"],
    sessions: count(day["sessoes"]),
    automaticScripts: count(day["jornaisAutomaticos"]),
    manualInterventions: count(day["intervencoesManuais"]),
    latencyMs: latency(day["latenciaMediaMs"]),
  }
}

export function parseSessionsSummary(raw: unknown): SessionsSummary {
  const data = record(raw)
  const period = record(data["periodo"])
  if (!Array.isArray(data["porDia"]) || data["porDia"].length === 0)
    throw invalid()
  const perDay = data["porDia"].map(parseDay)
  return {
    days: count(data["dias"]),
    includesSimulated: data["incluiSimuladas"] === true,
    today: parseDay(data["hoje"]),
    period: {
      sessions: count(period["sessoes"]),
      automaticScripts: count(period["jornaisAutomaticos"]),
      manualInterventions: count(period["intervencoesManuais"]),
      latencyMs: latency(period["latenciaMediaMs"]),
    },
    perDay,
  }
}

// "Hoje", "Ontem", "Há N dias" (up to a week), otherwise dd/MM.
export function dayLabel(index: number, total: number, date: string): string {
  const back = total - 1 - index
  if (back === 0) return "Hoje"
  if (back === 1) return "Ontem"
  if (total <= 7) return `Há ${back} dias`
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`
}
