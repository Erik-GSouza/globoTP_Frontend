import { Injectable, inject } from "@angular/core"
import { SessionsService } from "../core/sessions.service"
import { PresentationService } from "./presentation.service"

// Connects "presentation ended" to the backend. Created once by AppComponent.
// A failed upload is dropped: telemetry must never disturb a live broadcast.
@Injectable({ providedIn: "root" })
export class SessionReporter {
  constructor() {
    const sessions = inject(SessionsService)
    inject(PresentationService).sessionEnded = (record) => {
      void sessions.record(record).catch(() => undefined)
    }
  }
}
