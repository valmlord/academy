"use client";

import { MoonIcon } from "lucide-react";
import { type ReactElement, useSyncExternalStore } from "react";
import { Toggle } from "@/components/ui/toggle";
import { darkSchemeLabel } from "@/lib/copy";
import { applyDark, writeStoredDark } from "@/lib/theme";

// The `dark` class on <html> is the one source of the state: the head script and StoredTheme set it before this
// toggle hydrates, so the toggle reads it rather than storage, and follows any other writer through the observer.
function subscribeRootClass(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function isRootDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

// The server cannot see the stored choice, so it renders the unpressed toggle; hydration then re-renders with the
// client value without a mismatch warning.
function isRootDarkOnServer(): boolean {
  return false;
}

function onPressedChange(isPressed: boolean): void {
  applyDark(isPressed);
  // Not saved (storage refused): the page still follows the press until the next load, which is light.
  writeStoredDark(() => window.localStorage, isPressed);
}

// design/system/README.md "Header rules": the words stay the accessible name below 48rem, where only the icon shows.
export function ThemeToggle(): ReactElement {
  const isDark = useSyncExternalStore(subscribeRootClass, isRootDark, isRootDarkOnServer);
  return (
    <Toggle variant="theme" data-theme-toggle pressed={isDark} onPressedChange={onPressedChange}>
      <MoonIcon />
      <span className="max-md:sr-only">{darkSchemeLabel}</span>
    </Toggle>
  );
}
