import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  type SimpleChanges,
  ViewChild,
} from "@angular/core"
import type { ScriptSection, ScriptWord } from "../models/script.model"

@Component({
  selector: "tp-script-reader",
  standalone: true,
  templateUrl: "./script-reader.component.html",
  styleUrl: "./script-reader.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScriptReaderComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  @Input({ required: true }) lines: ReadonlyArray<ReadonlyArray<ScriptWord>> =
    []
  @Input() fontSize = 48
  @Input() lineHeight = 1.55
  // Next unread word (the position kept by PresentationService).
  @Input() currentWordIndex = 0
  @Input() sections: ReadonlyArray<ScriptSection> = []
  @Input() highContrast = false
  @Input() clean = false
  @Input() interactive = false
  @Input() mirrorHorizontal = false
  @Input() mirrorVertical = false
  @Output() readonly wordSelected = new EventEmitter<number>()
  @ViewChild("viewport") private viewport?: ElementRef<HTMLDivElement>

  private resizeObserver?: ResizeObserver
  private alignmentFrame: number | undefined
  private smoothNext = false

  // The highlight stays on the last word recognised, so it does not jump to
  // the next word when the presenter pauses.
  get focusWordIndex(): number {
    return Math.max(
      0,
      Math.min(
        this.currentWordIndex - 1,
        this.lines.at(-1)?.at(-1)?.index ?? 0,
      ),
    )
  }

  protected sectionStartingAt(line: number): ScriptSection | undefined {
    return this.sections.find((section) => section.line === line)
  }

  // Clicking a word means "I am on this word": reading continues after it.
  protected select(index: number): void {
    this.wordSelected.emit(index + 1)
  }

  get textTransform(): string {
    return `scale(${this.mirrorHorizontal ? -1 : 1}, ${
      this.mirrorVertical ? -1 : 1
    })`
  }

  ngAfterViewInit(): void {
    this.resizeObserver = new ResizeObserver(() => this.scheduleAlignment(false))
    if (this.viewport) this.resizeObserver.observe(this.viewport.nativeElement)
    this.scheduleAlignment(false)
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Only reading progress glides; layout changes (font, size, mirror) jump.
    const onlyProgress = Object.keys(changes).every(
      (key) => key === "currentWordIndex",
    )
    this.scheduleAlignment(onlyProgress && !changes["currentWordIndex"]?.firstChange)
  }

  private scheduleAlignment(smooth: boolean): void {
    this.smoothNext = smooth
    if (this.alignmentFrame !== undefined)
      cancelAnimationFrame(this.alignmentFrame)
    this.alignmentFrame = requestAnimationFrame(() => {
      this.alignmentFrame = undefined
      const viewport = this.viewport?.nativeElement
      const word = viewport?.querySelector<HTMLElement>(
        `[data-word-index="${this.focusWordIndex}"]`,
      )
      if (!viewport || !word) return
      // Only the text is transformed. Its visual bounds include either mirror axis;
      // scrolling stays untransformed and aligns the logical word in all four cases.
      const wordBounds = word.getBoundingClientRect()
      const viewportBounds = viewport.getBoundingClientRect()
      const target =
        viewport.scrollTop +
        wordBounds.top +
        wordBounds.height / 2 -
        viewportBounds.top -
        viewport.clientHeight * 0.35
      if (Math.abs(target - viewport.scrollTop) < 1) return
      const reduceMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches
      viewport.scrollTo({
        top: target,
        behavior: this.smoothNext && !reduceMotion ? "smooth" : "auto",
      })
    })
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect()
    if (this.alignmentFrame !== undefined)
      cancelAnimationFrame(this.alignmentFrame)
  }
}
