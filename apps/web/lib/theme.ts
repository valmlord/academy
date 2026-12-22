// The app is light unless the learner chose dark with the header toggle; the operating system's scheme is never
// read (design/system/README.md "Dark-mode rules"). design/system/tokens.css keys dark mode on a `dark` class on
// <html>. Storage can be missing or blocked, so every access is guarded; what is stored is untrusted input.

/** The `academy:` prefix of the app's other stored choices. */
export const THEME_STORAGE_KEY = "academy:theme";

const DARK = "dark";
const LIGHT = "light";

/** Only the exact stored `"dark"` is dark; a missing key, another value or no storage reads as light. */
export function readStoredDark(getStorage: () => Storage): boolean {
  try {
    return getStorage().getItem(THEME_STORAGE_KEY) === DARK;
  } catch {
    // The `localStorage` getter throws a SecurityError where the browser blocks storage, and getItem can throw
    // too: either way the page is light, the default.
    return false;
  }
}

/** True when the choice was saved. Not saved, the page still shows it until the next load; nothing is logged. */
export function writeStoredDark(getStorage: () => Storage, isDark: boolean): boolean {
  try {
    getStorage().setItem(THEME_STORAGE_KEY, isDark ? DARK : LIGHT);
    return true;
  } catch {
    // Quota exceeded, storage disabled or blocked: a browser setting, not an incident.
    return false;
  }
}

export function applyDark(isDark: boolean): void {
  document.documentElement.classList.toggle(DARK, isDark);
}

// Runs inline in <head>, before <body> is parsed, so a stored dark choice never shows a light first paint. It
// runs only in a document the server rendered; components/stored-theme.tsx applies the same rule in one the
// client renders.
// It is the first inline script: a Content-Security-Policy needs a nonce or hash for it.
export const themeScript = `(() => {
  try {
    if (localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}) === ${JSON.stringify(DARK)}) {
      document.documentElement.classList.add(${JSON.stringify(DARK)});
    }
  } catch {
    // Storage blocked: the page stays light.
  }
})();`;
