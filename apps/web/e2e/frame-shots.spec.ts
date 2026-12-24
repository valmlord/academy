import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { toOklch } from "../lib/computed-colour";
import {
  brandName,
  closeLabel,
  darkSchemeLabel,
  deleteAccountLabel,
  homeTitle,
  learningTitle,
  lessonNotStartedLabel,
  myCoursesTitle,
  nextLessonHeading,
  programHeading,
} from "../lib/copy";
import { courseElementId } from "../lib/course/element-id";
import { ACCOUNT_PATH, catalogPath, MY_COURSES_PATH } from "../lib/routes";
import { STORAGE_STATE } from "../playwright.config";
import { repoCourse } from "./course";
import { credentials, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { coursesMenuButton, menuButton, menuDialog, sidebar } from "./frame";
import { storeTheme, type Theme } from "./theme";

// The #530 design conformance check of the signed-in frame (plans/530-design.md §9.1, ADR-0006 item 5): shots of
// the app and of its prototype side by side, the computed styles of the named elements of both, and the destructive
// button colours on /account. The comparison itself is the tester's; this file only writes the evidence. It runs
// on the main suite's stack (repo course, seeded user), so it needs no fixture course root.

class NoShotsDirError extends Error {
  constructor() {
    super("E2E_DESIGN_SHOTS_DIR is not an absolute path");
    this.name = "NoShotsDirError";
  }
}

const shotsVariable = process.env.E2E_DESIGN_SHOTS_DIR;
const shotsDir =
  shotsVariable !== undefined && path.isAbsolute(shotsVariable) ? shotsVariable : undefined;
test.skip(shotsDir === undefined, "needs an absolute directory: E2E_DESIGN_SHOTS_DIR=<dir>");

const REPO_ROOT = path.join(import.meta.dirname, "../../..");
const SHOT_HEIGHT = 800;
const NARROW_WIDTH = 375;
const WIDE_WIDTH = 1280;
const WIDTHS = [NARROW_WIDTH, WIDE_WIDTH];
const THEMES: readonly Theme[] = ["light", "dark"];

type Slug = "dashboard" | "my-courses" | "catalog";

// The state each slug is compared in: the seeded user has no stored progress unless another spec of the run wrote
// some, and the table rows name structure, not content. The catalog prototype draws no first run.
const PROTOTYPE_STATE: Record<Slug, string> = {
  dashboard: "first-run",
  "my-courses": "first-run",
  catalog: "default",
};

const course = await repoCourse();
const SLUG_URLS: Record<Slug, string> = {
  dashboard: "/",
  "my-courses": MY_COURSES_PATH,
  catalog: catalogPath(course.id),
};
const SLUGS: readonly Slug[] = ["dashboard", "my-courses", "catalog"];

interface MeasureRow {
  name: string;
  app: (page: Page) => Locator;
  proto: (page: Page) => Locator;
  slugs?: readonly Slug[];
  width?: number;
  hasGapToNext?: boolean;
}

/** The first match the prototype shows: proto.js hides every `[data-state]` element of the other states. */
function shown(page: Page, selector: string): Locator {
  return page.locator(selector).filter({ visible: true }).first();
}

function appMain(page: Page): Locator {
  return page.locator("main");
}

function appCard(page: Page): Locator {
  return page.getByRole("region", { name: nextLessonHeading, exact: true });
}

function firstModuleButton(page: Page): Locator {
  return appMain(page).locator('button[aria-haspopup="dialog"]').first();
}

function appFirstLessonLink(page: Page): Locator {
  return appMain(page)
    .locator("li > a")
    .filter({ has: page.locator("svg[data-status]") })
    .first();
}

// The other nav row is the my-courses link, except on the page it opens, where that link is the current row.
function otherNavName(slug: Slug): string {
  return slug === "my-courses" ? homeTitle : myCoursesTitle;
}

function rowsOf(slug: Slug): MeasureRow[] {
  return [
    {
      name: "header",
      app: (page) => page.getByRole("banner"),
      proto: (page) => shown(page, "header.topbar"),
    },
    {
      name: "brand",
      app: (page) => page.getByRole("banner").getByRole("link", { name: brandName, exact: true }),
      proto: (page) => shown(page, ".topbar-brand"),
    },
    {
      name: "header link",
      app: (page) =>
        page.getByRole("banner").getByRole("link", { name: learningTitle, exact: true }),
      proto: (page) => shown(page, ".topbar-links > a"),
      width: WIDE_WIDTH,
    },
    {
      name: "courses menu button",
      app: coursesMenuButton,
      proto: (page) => shown(page, "#courses-menu-trigger"),
      width: WIDE_WIDTH,
    },
    {
      name: "menu button",
      app: menuButton,
      proto: (page) => shown(page, ".topbar-menu"),
      width: NARROW_WIDTH,
    },
    {
      name: "theme toggle",
      app: (page) => page.getByRole("button", { name: darkSchemeLabel }),
      proto: (page) => shown(page, "[data-theme-toggle]"),
    },
    {
      name: "user menu button",
      app: (page) =>
        page.getByRole("banner").getByRole("button", { name: credentials().email }).first(),
      proto: (page) => shown(page, "#user-menu-trigger"),
    },
    {
      name: "sidebar",
      app: sidebar,
      proto: (page) => shown(page, "nav.sidebar"),
      width: WIDE_WIDTH,
    },
    {
      name: "current nav row",
      app: (page) => sidebar(page).locator("a[aria-current]").first(),
      proto: (page) => shown(page, ".sidebar .nav-link[aria-current]"),
      width: WIDE_WIDTH,
    },
    {
      name: "other nav row",
      app: (page) => sidebar(page).getByRole("link", { name: otherNavName(slug), exact: true }),
      proto: (page) =>
        page
          .locator(".sidebar .nav-link")
          .filter({ hasText: new RegExp(`^${otherNavName(slug)}$`) })
          .filter({ visible: true })
          .first(),
      width: WIDE_WIDTH,
    },
    {
      name: "sidebar title",
      app: (page) => sidebar(page).locator("p").first(),
      proto: (page) => shown(page, ".sidebar-title"),
      width: WIDE_WIDTH,
    },
    { name: "main", app: appMain, proto: (page) => shown(page, "main.page") },
    {
      name: "h1",
      app: (page) => appMain(page).locator("h1").first(),
      proto: (page) => shown(page, "main h1"),
      hasGapToNext: true,
    },
    {
      name: "dashboard Card",
      // The styled Card, not the section region around it, whose box has no border, padding or background.
      app: (page) => appCard(page).locator('[data-slot="card"]').first(),
      proto: (page) => shown(page, "section.card"),
      slugs: ["dashboard"],
    },
    {
      name: "Card lesson title",
      app: (page) => appCard(page).locator("p").nth(0),
      proto: (page) => shown(page, ".next-lesson-title"),
      slugs: ["dashboard"],
    },
    {
      name: "Card outcome",
      app: (page) => appCard(page).locator("p").nth(1),
      proto: (page) => shown(page, ".next-lesson > p.muted"),
      slugs: ["dashboard"],
    },
    {
      name: "Card button",
      app: (page) => appCard(page).getByRole("link").first(),
      proto: (page) => shown(page, ".card-footer .button"),
      slugs: ["dashboard"],
    },
    {
      name: "course line text",
      app: (page) => page.locator(`#${courseElementId(course.id, "line")}`).first(),
      proto: (page) => shown(page, ".course-line > p"),
    },
    {
      name: "course bar",
      app: (page) => appMain(page).getByRole("progressbar").first(),
      proto: (page) => shown(page, ".course-line .progress"),
    },
    {
      name: "program h2",
      app: (page) => page.getByRole("heading", { name: programHeading, exact: true }),
      proto: (page) => shown(page, "#program-heading"),
      slugs: ["dashboard"],
    },
    {
      name: "module h3",
      app: (page) => appMain(page).locator("h3").first(),
      proto: (page) => shown(page, ".program-module h3"),
      slugs: ["dashboard"],
    },
    {
      name: "module line",
      app: (page) => appMain(page).locator('p:has(+ span[aria-hidden="true"])').first(),
      proto: (page) => shown(page, ".module-line p"),
      slugs: ["dashboard"],
    },
    {
      name: "module bar",
      app: (page) => appMain(page).locator('p + span[aria-hidden="true"]').first(),
      proto: (page) => shown(page, ".module-line .progress"),
      slugs: ["dashboard"],
    },
    {
      name: "lesson line",
      app: appFirstLessonLink,
      proto: (page) => shown(page, "a.lesson-line"),
      slugs: ["dashboard"],
      hasGapToNext: true,
    },
    {
      name: "status icon",
      app: (page) => appFirstLessonLink(page).locator("svg[data-status]").first(),
      proto: (page) => shown(page, "a.lesson-line").locator(".status-icon").first(),
      slugs: ["dashboard"],
    },
    {
      name: "next badge",
      app: (page) =>
        appMain(page).locator("a").getByText(nextLessonHeading, { exact: true }).first(),
      proto: (page) => shown(page, ".lesson-line .badge"),
      slugs: ["dashboard"],
    },
    {
      name: "status label",
      app: (page) => appFirstLessonLink(page).getByText(lessonNotStartedLabel, { exact: true }),
      proto: (page) => shown(page, ".lesson-status"),
      slugs: ["dashboard"],
    },
    {
      name: "table head",
      app: (page) => appMain(page).locator("th").first(),
      proto: (page) => shown(page, ".table th"),
      slugs: ["my-courses"],
    },
    {
      name: "table cell",
      app: (page) => appMain(page).locator("td").first(),
      proto: (page) => shown(page, ".table td"),
      slugs: ["my-courses"],
    },
    {
      name: "course link",
      app: (page) => appMain(page).locator("td a").first(),
      proto: (page) => shown(page, ".table td > a"),
      slugs: ["my-courses"],
    },
    {
      name: "catalog description",
      app: (page) => appMain(page).locator("h1 ~ p").first(),
      proto: (page) => shown(page, ".course-header > p.muted"),
      slugs: ["catalog"],
    },
    {
      name: "program block",
      app: (page) => appMain(page).locator("section").first(),
      proto: (page) => shown(page, "section.program"),
      slugs: ["catalog"],
      hasGapToNext: true,
    },
    {
      name: "program button",
      app: (page) => appMain(page).getByRole("button", { name: programHeading, exact: true }),
      proto: (page) => shown(page, ".program-trigger"),
      slugs: ["catalog"],
    },
    {
      name: "module row",
      app: firstModuleButton,
      proto: (page) => shown(page, "button.module-row"),
      slugs: ["catalog"],
    },
    {
      name: "module dot",
      app: (page) => firstModuleButton(page).locator("[data-dot]"),
      proto: (page) => shown(page, "button.module-row .dot"),
      slugs: ["catalog"],
    },
  ];
}

const PROTO_DIALOG = "dialog.dialog[open]";

/** A row of the open module dialog, both sides looked up inside the dialog. */
function dialogRow(name: string, app: string, proto: string): MeasureRow {
  return {
    name: `dialog ${name}`,
    app: (page) => page.getByRole("dialog").locator(app).first(),
    proto: (page) => page.locator(`${PROTO_DIALOG} ${proto}`).first(),
  };
}

const DIALOG_ROWS: MeasureRow[] = [
  {
    name: "dialog",
    app: (page) => page.getByRole("dialog"),
    proto: (page) => page.locator(PROTO_DIALOG),
  },
  dialogRow("title", "h2", ".dialog-title"),
  dialogRow("close", `button[aria-label="${closeLabel}"]`, ".dialog-close"),
  dialogRow("body", '[data-slot="dialog-body"]', ".dialog-body"),
  dialogRow("caption", "caption > span", "caption > span"),
  dialogRow("number head", "thead th:nth-child(1)", "thead th:nth-child(1)"),
  dialogRow("quiz head", "thead th:nth-child(3)", "thead th:nth-child(3)"),
  dialogRow("lesson title", "tbody th", "tbody th"),
  dialogRow("lesson link", "tbody th a", "tbody th a"),
  dialogRow("dot link", "tbody td a", "tbody td a"),
  dialogRow("dot", "tbody [data-dot]", "tbody .dot"),
];

const SHEET_ROWS: MeasureRow[] = [
  { name: "Sheet", app: menuDialog, proto: (page) => page.locator("dialog.sheet[open]") },
  {
    name: "Sheet title",
    app: (page) => menuDialog(page).getByRole("heading").first(),
    proto: (page) => page.locator("dialog.sheet[open] .sheet-title"),
  },
  {
    name: "Sheet close",
    app: (page) => menuDialog(page).getByRole("button", { name: closeLabel, exact: true }),
    proto: (page) => page.locator("dialog.sheet[open] .sheet-close"),
  },
];

type Box = Record<string, string | number>;

/**
 * The computed styles and box of the first element `locator` matches, or null when the page has none (a content
 * state without that element, which the tester reads as "data"). `gapToNext` walks up from the element to the
 * first ancestor-or-self with a shown following sibling, so a lesson link inside its li measures to the next li.
 */
async function measure(locator: Locator, hasGapToNext: boolean): Promise<Box | null> {
  if ((await locator.count()) === 0) return null;
  return locator.first().evaluate((element, withGap) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const box: Record<string, string | number> = { width: rect.width, height: rect.height };
    for (const property of [
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "marginTop",
      "gap",
      "rowGap",
      "columnGap",
      "fontSize",
      "fontWeight",
      "lineHeight",
      "color",
      "backgroundColor",
      "borderTopColor",
      "borderRightColor",
      "borderBottomColor",
      "borderTopWidth",
      "borderRadius",
      "boxShadow",
    ] as const) {
      box[property] = style[property];
    }
    if (!withGap) return box;
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      for (let next = node.nextElementSibling; next !== null; next = next.nextElementSibling) {
        const nextRect = next.getBoundingClientRect();
        // Out-of-flow siblings are no layout neighbour: the sr-only #dashboard-status after the h1 is absolute.
        const position = getComputedStyle(next).position;
        if (nextRect.height === 0 || position === "absolute" || position === "fixed") continue;
        box.gapToNext = nextRect.top - rect.bottom;
        return box;
      }
    }
    return box;
  }, hasGapToNext);
}

async function measureRows(
  rows: readonly MeasureRow[],
  app: Page,
  proto: Page,
): Promise<Record<string, { app: Box | null; proto: Box | null }>> {
  const result: Record<string, { app: Box | null; proto: Box | null }> = {};
  for (const row of rows) {
    const hasGapToNext = row.hasGapToNext === true;
    result[row.name] = {
      app: await measure(row.app(app), hasGapToNext),
      proto: await measure(row.proto(proto), hasGapToNext),
    };
  }
  return result;
}

/** Lets the Sheet's open transition end, so the shot and the box are of the settled dialog. */
async function waitForAnimations(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
}

async function openApp(browser: Browser, slug: Slug, width: number, theme: Theme): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: SHOT_HEIGHT },
    storageState: STORAGE_STATE,
  });
  await storeTheme(context, theme);
  const page = await context.newPage();
  await useOwnBucket(page);
  trackLoadFailures(page);
  await page.goto(SLUG_URLS[slug]);
  await waitForHydration(
    page.getByRole("banner").getByRole("link", { name: brandName, exact: true }),
    "hydrated before the shot",
  );
  if (theme === "dark") await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
  else await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
  return page;
}

// proto.js follows the OS scheme until its toggle is used, so the context's colorScheme sets the prototype's.
async function openPrototype(
  browser: Browser,
  slug: Slug,
  width: number,
  theme: Theme,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: SHOT_HEIGHT },
    colorScheme: theme,
  });
  const page = await context.newPage();
  const file = pathToFileURL(path.join(REPO_ROOT, "design/pages", slug, "prototype.html"));
  await page.goto(`${file.href}#state-${PROTOTYPE_STATE[slug]}`);
  await expect(page.locator("html")).toHaveAttribute("data-active-state", PROTOTYPE_STATE[slug]);
  return page;
}

for (const slug of SLUGS) {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`FS1 ${slug} ${width} ${theme}: writes the app and prototype shots and measure-${width}-${theme}.json`, async ({
        browser,
      }) => {
        if (shotsDir === undefined) throw new NoShotsDirError();
        // Under frame/: design-shots.spec.ts writes <slug>/app-<width>-<theme>.png into the same directory later
        // in the isolated run, from the fixture root, and would overwrite these app shots.
        const slugDir = path.join(shotsDir, "frame", slug);
        const app = await openApp(browser, slug, width, theme);
        const proto = await openPrototype(browser, slug, width, theme);
        try {
          await app.screenshot({
            path: path.join(slugDir, `app-${width}-${theme}.png`),
            fullPage: true,
          });
          await proto.screenshot({
            path: path.join(slugDir, `proto-${width}-${theme}.png`),
            fullPage: true,
          });
          const rows = rowsOf(slug).filter(
            (row) =>
              (row.slugs === undefined || row.slugs.includes(slug)) &&
              (row.width === undefined || row.width === width),
          );
          const measured = await measureRows(rows, app, proto);

          if (slug === "catalog") {
            await waitForHydration(firstModuleButton(app), "hydrated before the dialog");
            await firstModuleButton(app).click();
            await expect(app.getByRole("dialog")).toBeVisible();
            await proto.locator("button.module-row").first().click();
            await expect(proto.locator(PROTO_DIALOG)).toBeVisible();
            await app.screenshot({ path: path.join(slugDir, `app-${width}-${theme}-dialog.png`) });
            await proto.screenshot({
              path: path.join(slugDir, `proto-${width}-${theme}-dialog.png`),
            });
            Object.assign(measured, await measureRows(DIALOG_ROWS, app, proto));
            await app.keyboard.press("Escape");
            await proto.keyboard.press("Escape");
            await expect(app.getByRole("dialog")).toHaveCount(0);
          }

          if (width === NARROW_WIDTH) {
            await menuButton(app).click();
            await expect(menuDialog(app)).toBeVisible();
            await proto.locator(".topbar-menu").click();
            await expect(proto.locator("dialog.sheet[open]")).toBeVisible();
            await waitForAnimations(app);
            await waitForAnimations(proto);
            await app.screenshot({ path: path.join(slugDir, `app-${width}-${theme}-sheet.png`) });
            await proto.screenshot({
              path: path.join(slugDir, `proto-${width}-${theme}-sheet.png`),
            });
            Object.assign(measured, await measureRows(SHEET_ROWS, app, proto));
          }

          await mkdir(slugDir, { recursive: true });
          await writeFile(
            path.join(slugDir, `measure-${width}-${theme}.json`),
            `${JSON.stringify(measured, null, 2)}\n`,
          );
        } finally {
          await app.context().close();
          await proto.context().close();
        }
      });
    }
  }
}

for (const theme of THEMES) {
  test(`FS2 account ${theme}: writes the computed colours of "${deleteAccountLabel}" to destructive-colours-${theme}.json`, async ({
    browser,
  }) => {
    if (shotsDir === undefined) throw new NoShotsDirError();
    const context = await browser.newContext({
      viewport: { width: WIDE_WIDTH, height: SHOT_HEIGHT },
      storageState: STORAGE_STATE,
      reducedMotion: "reduce",
    });
    try {
      await storeTheme(context, theme);
      const page = await context.newPage();
      await useOwnBucket(page);
      trackLoadFailures(page);
      await page.goto(ACCOUNT_PATH);
      const button = page.getByRole("button", { name: deleteAccountLabel, exact: true });
      await waitForHydration(button, "hydrated before reading the colours");
      if (theme === "dark") await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
      else await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
      // The pointer stays away from the button, so the colours are the resting ones, not the hover state.
      await page.mouse.move(0, 0);
      const colours = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.color, backgroundColor: style.backgroundColor };
      });

      const accountDir = path.join(shotsDir, "account");
      await mkdir(accountDir, { recursive: true });
      await writeFile(
        path.join(accountDir, `destructive-colours-${theme}.json`),
        `${JSON.stringify(
          {
            ...colours,
            colorOklch: toOklch(colours.color),
            backgroundColorOklch: toOklch(colours.backgroundColor),
          },
          null,
          2,
        )}\n`,
      );
    } finally {
      await context.close();
    }
  });
}
