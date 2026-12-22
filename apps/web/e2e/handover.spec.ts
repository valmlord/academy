import { expect, type Locator, type Page, test } from "@playwright/test";
import { brandName, homeTitle, nextLessonHeading, startLessonLabel } from "../lib/copy";
import { catalogPath, lessonPath, lessonStepPath } from "../lib/routes";
import { isSwitchOn, STORAGE_STATE } from "../playwright.config";
import { repoCourse, repoDashboard } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { menuButton, menuDialog, sidebarLink } from "./frame";
import { handoverViolations, swapSummary } from "./handover-checks";
import {
  HandoverRecordSchema,
  installHandoverSampler,
  SAMPLER_KEY,
  SAMPLER_WINDOW_MS,
} from "./handover-sampler";
import {
  type BoundaryPrefetches,
  HANDOVER_READ_HOLD_MS,
  HELD_TEST_TIMEOUT_MS,
  HOLD_RELEASE_MARGIN_MS,
  holdBoundaryPrefetchOfRootUntilNavigation,
  holdDashboardRead,
  trackBoundaryPrefetchesOfRoot,
} from "./held-navigation";

// #334 AC68 (the dashboard acceptance notes of #334): every press of a home link on a page other than / is a handover
// that LD1-LD5 bind, checked on every frame with the dashboard read held 3 s. The home links are the header's brand
// link on every page, and the homeTitle link: in the sidebar on the catalog and the not-found page (frame pages, the
// sidebar shows at 1280), in the menu Sheet on the lesson page, which has no sidebar. The lesson page is the next
// lesson's theory step: the user has not started it, so its bare URL redirects there, on a document load and on the
// Card's client navigation alike. Each repetition is a test of its own in a fresh context, so the router cache and
// the announcer start clean.

export class InvalidHandoverRepetitionsError extends Error {
  constructor(value: string) {
    super(`E2E_HANDOVER_REPETITIONS must be unset, empty or 1 to 10, not "${value}"`);
    this.name = "InvalidHandoverRepetitionsError";
  }
}

function handoverRepetitions(): number {
  const value = process.env.E2E_HANDOVER_REPETITIONS;
  if (value === undefined || value === "") return 10;
  if (!/^(10|[1-9])$/.test(value)) throw new InvalidHandoverRepetitionsError(value);
  return Number(value);
}

const REPETITIONS = handoverRepetitions();

test.skip(
  !isSwitchOn("E2E_HANDOVER"),
  "E2E_HANDOVER=1 runs the AC68 handovers (CI job e2e-handover, isolated-stack.sh --handover)",
);
test.describe.configure({ mode: "parallel", timeout: HELD_TEST_TIMEOUT_MS });

type PreviousPage = "catalog" | "lesson page" | "not-found page";
type Arrival = "a document load" | "a client navigation from /";
type Prefetch = "ended" | "held until the activation's request";

const LINKS = [homeTitle, brandName];
const PRESSES: ("click" | "Enter")[] = ["click", "Enter"];
const PREVIOUS: [PreviousPage, Arrival][] = [
  ["catalog", "a document load"],
  ["lesson page", "a document load"],
  ["not-found page", "a document load"],
  ["catalog", "a client navigation from /"],
  ["lesson page", "a client navigation from /"],
];
const PREFETCHES: Prefetch[] = ["ended", "held until the activation's request"];

async function arrive(page: Page, previous: PreviousPage, arrival: Arrival): Promise<void> {
  const course = await repoCourse();
  const next = (await repoDashboard()).next;
  if (next === null) throw new Error("the repo course needs a next lesson for the Card");
  const lesson = lessonPath(course.id, next.id);
  const theory = lessonStepPath(course.id, next.id, "theory");
  if (arrival === "a document load") {
    const url =
      previous === "catalog"
        ? catalogPath(course.id)
        : previous === "lesson page"
          ? lesson
          : "/no/such/path";
    await page.goto(url);
    return;
  }
  await page.goto("/");
  const card = page.getByRole("region", { name: nextLessonHeading });
  await expect(card).toBeVisible();
  // The sidebar names the course by its course.yaml title, as repoCourse reads it.
  const link =
    previous === "lesson page"
      ? card.getByRole("link", { name: startLessonLabel })
      : sidebarLink(page, course.title);
  await waitForHydration(link, "the link on / hydrated before the arrival");
  await link.click();
  await page.waitForURL(previous === "lesson page" ? theory : catalogPath(course.id));
  const h1 = previous === "lesson page" ? next.title : course.title;
  await expect(page.getByRole("heading", { level: 1, name: h1 })).toBeVisible();
}

/**
 * The link to press. The homeTitle link on the lesson page is in the menu Sheet: the menu button is pressed once hydrated (a
 * row that arrived by a document load would otherwise press a button with no handler yet, and no dialog opens), and
 * Radix has put focus on that link already. The Sheet's open frames are in the sampler's record before the
 * activation; LD1-LD5 bind from the activation on.
 */
async function homeLink(page: Page, name: string, previous: PreviousPage): Promise<Locator> {
  if (name === brandName) return page.getByRole("banner").getByRole("link", { name, exact: true });
  if (previous !== "lesson page") return sidebarLink(page, name);
  await waitForHydration(menuButton(page), "hydrated before the menu button");
  await menuButton(page).click();
  const dialog = menuDialog(page);
  await expect(dialog).toBeVisible();
  return dialog.getByRole("link", { name, exact: true });
}

// Step 4 of the procedure: the prefetch condition the case needs at the activation.
function isPrefetchReady(
  prefetch: Prefetch,
  arrival: Arrival,
  prefetches: BoundaryPrefetches,
): boolean {
  if (prefetch === "ended") {
    return arrival === "a document load"
      ? prefetches.started() >= 1 && prefetches.inFlight() === 0
      : prefetches.inFlight() === 0;
  }
  // Under #334 a page reached from / sends no boundary prefetch of / (#350), so the held case has no requirement.
  return arrival === "a document load" ? prefetches.inFlight() >= 1 : true;
}

for (const name of LINKS) {
  for (const press of PRESSES) {
    for (const [previous, arrival] of PREVIOUS) {
      for (const prefetch of PREFETCHES) {
        for (let repetition = 1; repetition <= REPETITIONS; repetition += 1) {
          test(`AC68 "${name}" by ${press} from the ${previous} reached by ${arrival}, prefetch ${prefetch}, repetition ${repetition}/${REPETITIONS}`, async ({
            browser,
          }) => {
            const context = await browser.newContext({
              storageState: STORAGE_STATE,
              viewport: { width: 1280, height: 800 },
            });
            let page: Page | undefined;
            let prefetchHold: { release(): void } | undefined;
            try {
              await context.addInitScript(installHandoverSampler, {
                key: SAMPLER_KEY,
                windowMs: SAMPLER_WINDOW_MS,
              });
              page = await context.newPage();
              await useOwnBucket(page);
              trackLoadFailures(page);
              const prefetches = trackBoundaryPrefetchesOfRoot(page);
              if (prefetch !== "ended") {
                prefetchHold = await holdBoundaryPrefetchOfRootUntilNavigation(page);
              }

              await arrive(page, previous, arrival);
              const startedAtArrival = prefetches.started();
              const link = await homeLink(page, name, previous);
              await waitForHydration(link, "the home link hydrated before the press");
              const onArrival = await page.evaluate(() => ({
                title: document.title,
                announcer:
                  document
                    .querySelector("next-route-announcer")
                    ?.shadowRoot?.querySelector("#__next-route-announcer__")?.textContent ?? null,
              }));
              test
                .info()
                .annotations.push({ type: "arrival", description: JSON.stringify(onArrival) });
              await expect
                .poll(() => isPrefetchReady(prefetch, arrival, prefetches), {
                  message: `boundary prefetch of / ${prefetch} at the activation`,
                })
                .toBe(true);
              test.info().annotations.push({
                type: "boundary prefetch of /",
                description: `in flight at the activation: ${prefetches.inFlight()}; started since the arrival: ${prefetches.started() - startedAtArrival}`,
              });

              await holdDashboardRead(context, HANDOVER_READ_HOLD_MS);
              if (press === "click") await link.click();
              else {
                await link.focus();
                await page.keyboard.press("Enter");
              }
              await page.waitForFunction(
                (key) => {
                  const shown: unknown = Reflect.get(window, key);
                  return (
                    typeof shown === "object" &&
                    shown !== null &&
                    Reflect.get(shown, "isDone") === true
                  );
                },
                SAMPLER_KEY,
                { timeout: SAMPLER_WINDOW_MS + HOLD_RELEASE_MARGIN_MS },
              );
              const record = HandoverRecordSchema.parse(
                await page.evaluate((key): unknown => Reflect.get(window, key), SAMPLER_KEY),
              );

              expect(handoverViolations(record), swapSummary(record)).toEqual([]);
              await expect(page.getByRole("region", { name: nextLessonHeading })).toBeVisible();
            } finally {
              prefetchHold?.release();
              await page?.unrouteAll({ behavior: "ignoreErrors" });
              await context.close();
            }
          });
        }
      }
    }
  }
}
