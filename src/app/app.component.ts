import { ChangeDetectionStrategy, Component, inject } from "@angular/core"
import { RouterOutlet } from "@angular/router"
import { SessionReporter } from "./presentation/session-reporter.service"

@Component({
  selector: "tp-root",
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: "./app.component.html",
  styleUrl: "./app.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
  // Instantiated here so finished presentations are reported to the backend.
  private readonly reporter = inject(SessionReporter)
}
