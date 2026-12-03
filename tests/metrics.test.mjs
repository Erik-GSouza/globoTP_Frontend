import { test } from "node:test"
import assert from "node:assert/strict"
import { pathToFileURL } from "node:url"
import { join } from "node:path"

const { SpeechRateMeter, LatencyStats, SessionMetrics } = await import(
  pathToFileURL(join(process.env.TEST_MODULE_ROOT, "presentation/speech-metrics.js"))
)
const scriptId = "0123456789abcdef01234567"
const presentationId = "123e4567-e89b-42d3-a456-426614174000"

test("speech rate is words per minute over the window and decays in silence", () => {
  const meter = new SpeechRateMeter()
  assert.equal(meter.rate(0), null)
  for (let i = 0; i < 10; i++) meter.add(5, i * 1000)
  // 50 words between t=0 and t=10s => 300 wpm; 15 s window not yet full.
  assert.equal(meter.rate(10_000), 300)
  assert.ok(meter.rate(14_000) < 300)
  assert.equal(meter.rate(60_000), null)
})

test("one distant jump does not inflate the rate", () => {
  const meter = new SpeechRateMeter()
  meter.add(80, 0)
  assert.equal(meter.rate(3_000), 240)
})

test("latency stats ignore invalid values and keep a rolling mean", () => {
  const stats = new LatencyStats(2)
  for (const value of [-1, NaN, 99_999]) stats.add(value)
  assert.equal(stats.samples, 0); assert.equal(stats.mean, null)
  stats.add(100); stats.add(200); stats.add(300)
  assert.equal(stats.samples, 3); assert.equal(stats.mean, 200); assert.equal(stats.recentMean, 250)
})

test("a session without reading or interventions is not reported", () => {
  const metrics = new SessionMetrics()
  metrics.begin(presentationId, scriptId, 1_000)
  assert.equal(metrics.toRecord(5_000, 0, false), null)
})

test("a session with an invalid script id is not reported", () => {
  const metrics = new SessionMetrics()
  metrics.begin(presentationId, "abc", 1_000); metrics.readingStarted("voice")
  assert.equal(metrics.toRecord(5_000, 10, false), null)
})

test("record carries interventions, latency and the simulation flag", () => {
  const metrics = new SessionMetrics()
  metrics.begin(presentationId, scriptId, Date.UTC(2026, 10, 25, 12))
  metrics.readingStarted("voice"); metrics.latency.add(150); metrics.latency.add(250)
  metrics.intervention(); metrics.intervention()
  const record = metrics.toRecord(Date.UTC(2026, 10, 25, 12, 5), 99.6, true)
  assert.equal(record.usouVoz, true); assert.equal(record.simulada, false)
  assert.equal(record.intervencoesManuais, 2); assert.equal(record.latenciaMediaMs, 200)
  assert.equal(record.amostrasLatencia, 2); assert.equal(record.progressoFinal, 100)
  assert.equal(record.iniciadaEm, "2026-11-25T12:00:00.000Z")
  metrics.readingStarted("simulation")
  assert.equal(metrics.toRecord(Date.UTC(2026, 10, 25, 12, 5), 50, false).simulada, true)
})

test("manual-only session is reported without latency", () => {
  const metrics = new SessionMetrics()
  metrics.begin(presentationId, scriptId, 1_000); metrics.intervention()
  const record = metrics.toRecord(2_000, 5, false)
  assert.equal(record.usouVoz, false); assert.equal(record.latenciaMediaMs, null)
  assert.equal(record.amostrasLatencia, 0)
})

const { parseSessionsSummary, dayLabel } = await import(
  pathToFileURL(join(process.env.TEST_MODULE_ROOT, "models/sessions-summary.js"))
)
const day = (data, n = 0) => ({ data, sessoes: n, jornaisAutomaticos: n, intervencoesManuais: n, latenciaMediaMs: n ? 180 : null, amostrasLatencia: n })
const payload = () => ({
  dias: 2, incluiSimuladas: false, hoje: day("2026-11-25", 3),
  periodo: { sessoes: 3, jornaisAutomaticos: 3, intervencoesManuais: 3, latenciaMediaMs: 180 },
  porDia: [day("2026-11-24"), day("2026-11-25", 3)],
})

test("summary adapter accepts the documented payload", () => {
  const summary = parseSessionsSummary(payload())
  assert.equal(summary.today.automaticScripts, 3); assert.equal(summary.perDay.length, 2)
  assert.equal(summary.perDay[0].latencyMs, null); assert.equal(summary.period.latencyMs, 180)
})

test("summary adapter rejects malformed payloads", () => {
  assert.throws(() => parseSessionsSummary(null))
  assert.throws(() => parseSessionsSummary({ ...payload(), porDia: [] }))
  assert.throws(() => parseSessionsSummary({ ...payload(), hoje: { ...day("2026-11-25"), sessoes: -1 } }))
  assert.throws(() => parseSessionsSummary({ ...payload(), porDia: [{ ...day("25/11/2026") }] }))
})

test("day labels are relative for a week and dates for longer periods", () => {
  assert.equal(dayLabel(6, 7, "2026-11-25"), "Hoje"); assert.equal(dayLabel(5, 7, "2026-11-24"), "Ontem")
  assert.equal(dayLabel(0, 7, "2026-11-19"), "Há 6 dias"); assert.equal(dayLabel(0, 14, "2026-11-12"), "12/11")
})
