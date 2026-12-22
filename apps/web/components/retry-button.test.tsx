import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryLabel } from "@/lib/copy";
import { recordTransitionStart } from "@/lib/router-transition-log";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { FocusOnMount } from "./focus-on-mount";
import {
  type PendingRetry,
  RetryButton,
  takeAnyRetryFocus,
  takePendingRetry,
} from "./retry-button";

// router.refresh re-renders the page from the server inside the button's transition; the mock does the
// same with a state update, so the transition ends in the commit that shows the new view.
let refreshOutcome: () => void = () => undefined;
const refresh = vi.fn(() => refreshOutcome());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  if (vi.isFakeTimers()) {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  }
  takeAnyRetryFocus();
});

beforeEach(() => {
  refresh.mockClear();
});

function Page({ willLoad }: { willLoad: boolean }): ReactElement {
  const [isLoaded, setIsLoaded] = useState(false);
  const [, setRenderCount] = useState(0);
  refreshOutcome = willLoad ? () => setIsLoaded(true) : () => setRenderCount((count) => count + 1);
  if (isLoaded) {
    return (
      <>
        <h1 id="success-target" tabIndex={-1}>
          loaded
        </h1>
        <FocusOnMount id="success-target" />
      </>
    );
  }
  return (
    <>
      <h1 id="error-target" tabIndex={-1}>
        error
      </h1>
      <RetryButton successTargetId="success-target" errorTargetId="error-target" />
    </>
  );
}

describe("RetryButton and FocusOnMount", () => {
  it("focuses the success target when the retried page loads", async () => {
    render(<Page willLoad />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "loaded" }));
  });

  it("focuses the error target when the retried page fails again", async () => {
    render(<Page willLoad={false} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "error" }));
  });

  it("leaves focus alone when a target mounts without a retry", () => {
    render(
      <>
        <h1 id="idle-target" tabIndex={-1}>
          idle
        </h1>
        <FocusOnMount id="idle-target" />
      </>,
    );

    expect(document.activeElement).toBe(document.body);
  });
});

type Phase = "error" | "removed" | "target";

let showPhase: (phase: Phase) => void = () => undefined;
let rerenderPage: () => void = () => undefined;

// The retried block, then either a view with no taker or the success target with its FocusOnMount, by the
// phase each test sets; rerenderPage re-renders the same phase.
function StagedPage(): ReactElement {
  const [phase, setPhase] = useState<Phase>("error");
  const [, setRenderCount] = useState(0);
  showPhase = setPhase;
  rerenderPage = () => setRenderCount((count) => count + 1);
  if (phase === "removed") return <p>other view</p>;
  if (phase === "target") {
    return (
      <>
        <h1 id="success-target" tabIndex={-1}>
          loaded
        </h1>
        <FocusOnMount id="success-target" />
      </>
    );
  }
  return (
    <>
      <h1 id="error-target" tabIndex={-1}>
        error
      </h1>
      <RetryButton successTargetId="success-target" errorTargetId="error-target" />
    </>
  );
}

async function pressRetry(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: retryLabel }));
  });
}

describe("the retry flag outside its own page", () => {
  it("does not focus a same-id target on another page when a navigation overtook the retry", async () => {
    window.history.replaceState(null, "", "/courses/a");
    render(<StagedPage />);
    refreshOutcome = () => {
      window.history.replaceState(null, "", "/courses/b");
      showPhase("target");
    };

    await pressRetry();

    expect(document.activeElement).toBe(document.body);
  });

  it("drops the flag when its button is removed with no taker, so a later view of the target does not move focus", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    window.history.replaceState(null, "", "/courses/c/lessons/l");
    render(<StagedPage />);
    refreshOutcome = () => showPhase("removed");
    await pressRetry();
    vi.runOnlyPendingTimers();

    await act(async () => showPhase("target"));

    expect(document.activeElement).toBe(document.body);
  });

  it("neither focuses nor keeps the flag when the pathname changed under a still-mounted button", async () => {
    window.history.replaceState(null, "", "/courses/a");
    render(<StagedPage />);
    refreshOutcome = () => {
      window.history.replaceState(null, "", "/courses/b");
      rerenderPage();
    };

    await pressRetry();

    expect(document.activeElement).toBe(screen.getByRole("button", { name: retryLabel }));

    window.history.replaceState(null, "", "/courses/a");
    await act(async () => showPhase("target"));

    expect(document.activeElement).toBe(document.body);
  });
});

describe("the pending retry for one taker", () => {
  it("hands over both targets and the block, and leaves the button's own effect no flag", async () => {
    render(<StagedPage />);
    let taken: PendingRetry | null = null;
    refreshOutcome = () => {
      taken = takePendingRetry();
      rerenderPage();
    };

    await pressRetry();

    const button = screen.getByRole("button", { name: retryLabel });
    expect(taken).toEqual({
      successTargetId: "success-target",
      errorTargetId: "error-target",
      block: button,
    });
    expect(document.activeElement).toBe(button);
  });

  it("drops a pending retry set on another pathname and hands over nothing", async () => {
    window.history.replaceState(null, "", "/courses/a");
    render(<StagedPage />);
    let taken: PendingRetry | null | undefined;
    refreshOutcome = () => {
      window.history.replaceState(null, "", "/courses/b");
      taken = takePendingRetry();
      rerenderPage();
    };

    await pressRetry();

    expect(taken).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: retryLabel }));
  });
});

describe("the retry focus guard", () => {
  const errorView = (
    <>
      <h1 id="error-target" tabIndex={-1}>
        error
      </h1>
      <RetryButton successTargetId="success-target" errorTargetId="error-target" />
    </>
  );
  const successView = (
    <>
      <h1 id="success-target" tabIndex={-1}>
        loaded
      </h1>
      <FocusOnMount id="success-target" />
    </>
  );
  const alertErrorView = (
    <div data-slot="alert">
      <h1 id="error-target" tabIndex={-1}>
        error
      </h1>
      <a href="#inside">inside</a>
      <RetryButton successTargetId="success-target" errorTargetId="error-target" />
    </div>
  );

  beforeEach(() => {
    refreshOutcome = refreshRetriedPage;
  });

  function retryButton(): HTMLElement {
    return screen.getByRole("button", { name: retryLabel });
  }

  function link(name: string): HTMLElement {
    return screen.getByRole("link", { name });
  }

  function renderRetried(view: ReactElement): void {
    render(
      <>
        <a href="#outside">outside</a>
        <RetriedPage initial={view} />
      </>,
    );
  }

  it("lets focus fall to body when the focused element is removed (jsdom focus fixup, which the guard tests rely on)", () => {
    const { rerender } = render(<button type="button">removed</button>);
    screen.getByRole("button", { name: "removed" }).focus();

    rerender(<p>other view</p>);

    expect(document.activeElement).toBe(document.body);
  });

  it("focuses Повторить on a press that did not, so a retry that loads still moves focus (Safari)", async () => {
    renderRetried(errorView);
    link("outside").focus();
    queueRetryAnswer(successView);

    await pressRetry();

    expect(document.activeElement).toBe(retryButton());
    await releaseRetryAnswer();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "loaded" }));
  });

  it("focuses Повторить on a press that did not, so a retry that fails again still moves focus (Safari)", async () => {
    renderRetried(errorView);
    link("outside").focus();
    queueRetryAnswer(errorView);

    await pressRetry();

    expect(document.activeElement).toBe(retryButton());
    await releaseRetryAnswer();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "error" }));
  });

  it("keeps focus on an element outside the block when the retry loads", async () => {
    renderRetried(alertErrorView);
    queueRetryAnswer(successView);
    await pressRetry();

    link("outside").focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(link("outside"));
  });

  it("keeps focus on an element outside the block when the retry fails again", async () => {
    renderRetried(alertErrorView);
    queueRetryAnswer(alertErrorView);
    await pressRetry();

    link("outside").focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(link("outside"));
  });

  it("moves focus to the error target when focus moved to another element inside the block", async () => {
    renderRetried(alertErrorView);
    queueRetryAnswer(alertErrorView);
    await pressRetry();

    link("inside").focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "error" }));
  });

  it("counts an element marked outside the guard as outside its block", async () => {
    const markedView = (
      <div id="guard-block">
        <h1 id="error-target" tabIndex={-1}>
          error
        </h1>
        <RetryButton
          successTargetId="success-target"
          errorTargetId="error-target"
          guardBlockSelector="#guard-block"
        />
        <section data-retry-guard-outside="">
          <a href="#marked">marked</a>
        </section>
      </div>
    );
    renderRetried(markedView);
    queueRetryAnswer(markedView);
    await pressRetry();

    link("marked").focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(link("marked"));
  });

  it("guards with the button alone when no ancestor matches the block selector", async () => {
    renderRetried(errorView);
    queueRetryAnswer(errorView);
    await pressRetry();

    link("outside").focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(link("outside"));
  });

  it("holds the old view until the queued answer is released", async () => {
    renderRetried(errorView);
    queueRetryAnswer(successView);

    await pressRetry();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "error" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "loaded" })).toBeNull();
    await releaseRetryAnswer();
    expect(screen.getByRole("heading", { name: "loaded" })).toBeInTheDocument();
  });
});

const BARE_PATH = "/courses/c/lessons/l";
const STEP_PATH = "/courses/c/lessons/l/theory";
type RedirectPhase = "error" | "interim" | "step";
let showRedirectPhase: (phase: RedirectPhase) => void = () => undefined;

// The bare lesson URL's course error inside `main` under a header, then the interim commit of the redirect (no
// page content), then the step page with its h1 and a taker, as the redirect leg commits them.
function RedirectingPage(): ReactElement {
  const [phase, setPhase] = useState<RedirectPhase>("error");
  showRedirectPhase = setPhase;
  return (
    <>
      <header>
        <button type="button">learner@example.com</button>
      </header>
      {phase === "step" ? (
        <main>
          <h1 id="step-title" tabIndex={-1}>
            step
          </h1>
          <FocusOnMount id="step-title" />
        </main>
      ) : null}
      {phase === "error" ? (
        <main>
          <h1 id="error-target" tabIndex={-1}>
            error
          </h1>
          <RetryButton
            successTargetId="step-title"
            errorTargetId="error-target"
            guardBlockSelector="main"
            redirectPathnames={[STEP_PATH]}
          />
        </main>
      ) : null}
    </>
  );
}

// The retry's refresh answers with the redirect: the interim commit unmounts the button, its macrotasks run, then
// Next replaces the bare URL with the step URL, recording that start before the step page commits.
async function retryAcrossTheRedirect(beforeStep: () => void = () => undefined): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  window.history.replaceState(null, "", BARE_PATH);
  render(<RedirectingPage />);
  refreshOutcome = () => showRedirectPhase("interim");
  await pressRetry();
  vi.runOnlyPendingTimers();
  beforeStep();
  recordTransitionStart(STEP_PATH, "replace", `http://localhost${BARE_PATH}`);
  window.history.replaceState(null, "", STEP_PATH);
  await act(async () => showRedirectPhase("step"));
}

describe("a retry handed over across its page's redirect", () => {
  it("survives its button's unmount and focuses the step h1 once the step page arrives", async () => {
    await retryAcrossTheRedirect();

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "step" }));
  });

  it("keeps focus in the header when the learner moved there before the step page arrived", async () => {
    await retryAcrossTheRedirect(() =>
      screen.getByRole("button", { name: "learner@example.com" }).focus(),
    );

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "learner@example.com" }),
    );
  });

  it("is dropped by a Back or Forward before the step page arrives", async () => {
    await retryAcrossTheRedirect(() =>
      recordTransitionStart(STEP_PATH, "traverse", `http://localhost${BARE_PATH}`),
    );

    expect(document.activeElement).toBe(document.body);
  });

  it("is dropped by a navigation to a pathname the redirect does not reach", async () => {
    await retryAcrossTheRedirect(() =>
      recordTransitionStart("/courses/c", "push", `http://localhost${BARE_PATH}`),
    );

    expect(document.activeElement).toBe(document.body);
  });
});
