// What the learner chose for the practice workspace, remembered per browser for every lesson (A764-10). Storage can be
// missing or blocked, so every access is guarded and the page works without it; what is stored is untrusted input.

export interface StoredChoice<T extends string> {
  /** With the `academy:` prefix of the app's storage keys. */
  key: string;
  values: readonly T[];
  fallback: T;
}

export type BottomTab = "guide" | "terminal-1" | "terminal-2" | "task";
export type PanelVisibility = "shown" | "hidden";

export const BOTTOM_TAB_CHOICE: StoredChoice<BottomTab> = {
  key: "academy:practice-bottom-tab",
  values: ["guide", "terminal-1", "terminal-2", "task"],
  fallback: "guide",
};
export const FILES_CHOICE: StoredChoice<PanelVisibility> = {
  key: "academy:practice-files",
  values: ["shown", "hidden"],
  fallback: "shown",
};
export const BOTTOM_PANEL_CHOICE: StoredChoice<PanelVisibility> = {
  key: "academy:practice-bottom",
  values: ["shown", "hidden"],
  fallback: "shown",
};

/** The member of `choice` equal to `value`, or null. */
export function parseChoice<T extends string>(choice: StoredChoice<T>, value: unknown): T | null {
  return choice.values.find((candidate) => candidate === value) ?? null;
}

/** The fallback for a missing key, a value outside the choice or a storage that cannot be read. */
export function readStoredChoice<T extends string>(
  getStorage: () => Storage,
  choice: StoredChoice<T>,
): T {
  try {
    return parseChoice(choice, getStorage().getItem(choice.key)) ?? choice.fallback;
  } catch {
    // The `localStorage` getter throws a SecurityError where the browser blocks storage, and getItem can throw too.
    return choice.fallback;
  }
}

/** True when the choice was saved. Not saved, it still applies to this page; nothing is logged. */
export function writeStoredChoice<T extends string>(
  getStorage: () => Storage,
  choice: StoredChoice<T>,
  value: T,
): boolean {
  try {
    getStorage().setItem(choice.key, value);
    return true;
  } catch {
    // Quota exceeded, storage disabled or blocked: a browser setting, not an incident.
    return false;
  }
}
