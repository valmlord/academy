// Every scripted focus move of the exam screen ends here (design/pages/lesson/prototype.html revealView,
// revealBelowStrip, focusBelowStrip): a focused target is never hidden under the sticky strip (WCAG 2.4.11).
// Plain scrollTop, not scrollIntoView: the strip's scroll margin is for content the browser scrolls itself, and
// a nearest-edge scroll would show the wrong stretch of a target taller than the pane.

/** The gap kept under the stuck strip, the question's 1rem scroll margin. */
const STRIP_GAP_REM = 1;

interface QuizParts {
  area: HTMLElement;
  quiz: HTMLElement;
  strip: HTMLElement | null;
}

function quizPartsOf(target: HTMLElement): QuizParts | null {
  const area = target.closest<HTMLElement>('[data-slot="scroll-area"]');
  const quiz = target.closest<HTMLElement>(".quiz");
  if (area === null || quiz === null) return null;
  const strip = quiz.querySelector<HTMLElement>('.quiz-progress[data-sticky="true"]');
  return { area, quiz, strip };
}

function scrollToTopOfArea(area: HTMLElement, element: HTMLElement): void {
  area.scrollTop += element.getBoundingClientRect().top - area.getBoundingClientRect().top;
}

/** The stuck strip's bottom edge when the strip sits above the target, else null. */
function stripBottomOver(strip: HTMLElement | null, target: HTMLElement): number | null {
  if (strip === null || getComputedStyle(strip).position !== "sticky") return null;
  const isAbove = (strip.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  return isAbove ? strip.getBoundingClientRect().bottom : null;
}

/**
 * A target shown whole below the strip does not move; otherwise its top goes to the top of the pane and then
 * below the stuck strip, measured where it sticks, so a target taller than the pane shows its top line.
 */
export function revealBelowStrip(target: HTMLElement): void {
  const parts = quizPartsOf(target);
  if (parts === null) return;
  const { area, strip } = parts;
  const gap =
    STRIP_GAP_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const areaRect = area.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const stripBottom = stripBottomOver(strip, target);
  const isShown =
    rect.top >= (stripBottom === null ? areaRect.top : stripBottom + gap) &&
    rect.bottom <= areaRect.bottom;
  if (isShown) return;
  scrollToTopOfArea(area, target);
  const stuckBottom = stripBottomOver(strip, target);
  if (stuckBottom !== null) {
    area.scrollTop -= stuckBottom + gap - target.getBoundingClientRect().top;
  }
}

/** Focuses the target without the browser's own scroll, then reveals it below the strip. */
export function focusBelowStrip(target: HTMLElement): void {
  if (quizPartsOf(target) === null) {
    // Outside a lesson scroll area this module scrolls nothing, so the browser's own scroll does it.
    target.focus();
    return;
  }
  target.focus({ preventScroll: true });
  revealBelowStrip(target);
}

/**
 * Before a view change moves focus: a pane that shows the quiz's top and the whole new heading does not move;
 * otherwise the strip goes to the top of the pane (or the quiz's top, where the pane cannot scroll that far)
 * and the heading follows it.
 */
export function revealView(heading: HTMLElement): void {
  const parts = quizPartsOf(heading);
  if (parts === null || parts.strip === null) return;
  const { area, quiz, strip } = parts;
  const areaRect = area.getBoundingClientRect();
  const isQuizTopShown = quiz.getBoundingClientRect().top >= areaRect.top;
  const isHeadingShown = heading.getBoundingClientRect().bottom <= areaRect.bottom;
  if (isQuizTopShown && isHeadingShown) return;
  const main = strip.parentElement ?? quiz;
  const room = area.scrollHeight - area.clientHeight - area.scrollTop;
  const toMain = main.getBoundingClientRect().top - areaRect.top;
  scrollToTopOfArea(area, toMain <= room ? main : quiz);
}
