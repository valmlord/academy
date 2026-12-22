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

/**
 * On a page that scrolls as a document (the quiz step), the prototype's focusInView: a target not
 * shown whole goes to the top of the window, below the exam strip when one is stuck there. The
 * browser's own focus scroll would leave a target that is in the window but under the strip where
 * it is.
 */
function focusInWindow(target: HTMLElement): void {
  target.focus({ preventScroll: true });
  const quiz = target.closest<HTMLElement>(".quiz");
  const strip = quiz?.querySelector<HTMLElement>('.quiz-progress[data-sticky="true"]') ?? null;
  const gap =
    STRIP_GAP_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const stripBottom = stripBottomOver(strip, target);
  const top = (stripBottom ?? 0) + gap;
  const rect = target.getBoundingClientRect();
  if (rect.top < top || rect.bottom > window.innerHeight) window.scrollBy(0, rect.top - top);
}

/** Focuses the target without the browser's own scroll, then reveals it below the strip. */
export function focusBelowStrip(target: HTMLElement): void {
  if (quizPartsOf(target) === null) {
    focusInWindow(target);
    return;
  }
  target.focus({ preventScroll: true });
  revealBelowStrip(target);
}

/** A view change's focus move to the new question's or the summary's heading. */
export function focusHeading(heading: HTMLElement): void {
  if (quizPartsOf(heading) === null) {
    focusInWindow(heading);
    return;
  }
  revealView(heading);
  heading.focus({ preventScroll: true });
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
