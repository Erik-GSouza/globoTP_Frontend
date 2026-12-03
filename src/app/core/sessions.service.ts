import { Injectable, inject } from "@angular/core"
import {
  parseSessionsSummary,
  type SessionsSummary,
} from "../models/sessions-summary"
import type { SessionRecord } from "../presentation/speech-metrics"
import { ApiClient, ApiError } from "./api-client.service"

@Injectable({ providedIn: "root" })
export class SessionsService {
  private readonly api = inject(ApiClient)

  // Sent once, when the presentation ends. Never retried automatically: the
  // server treats the presentation id as unique, so a repeat is a 409.
  async record(record: SessionRecord): Promise<void> {
    try {
      await this.api.request("POST", "/sessoes", record, true, true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) return
      throw error
    }
  }

  async summary(days: number, includeSimulated: boolean): Promise<SessionsSummary> {
    const query = new URLSearchParams({
      dias: String(days),
      simuladas: String(includeSimulated),
    })
    return parseSessionsSummary(
      await this.api.request("GET", `/sessoes/resumo?${query.toString()}`),
    )
  }
}
