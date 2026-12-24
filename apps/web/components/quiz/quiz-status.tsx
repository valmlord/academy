"use client";

import { type ReactElement, useEffect, useRef, useState } from "react";

const HIDDEN_BY_MODAL = '[aria-hidden="true"], [inert]';

// The quiz step's one live region (design/flows/quiz.md "Ordinary mode (#525)"): the verdict and the
// messages that appear while focus stays where it is. An open modal hides the page behind it from
// assistive technology, and a text put there then is never read, so it waits until the modal closes.
export function QuizStatus({ text }: { text: string }): ReactElement {
  const ref = useRef<HTMLParagraphElement>(null);
  const [shownText, setShownText] = useState("");

  useEffect(() => {
    const isHidden = (): boolean => (ref.current?.closest(HIDDEN_BY_MODAL) ?? null) !== null;
    if (text === "" || !isHidden()) {
      setShownText(text);
      return;
    }
    const observer = new MutationObserver(() => {
      if (isHidden()) return;
      observer.disconnect();
      setShownText(text);
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["aria-hidden", "inert"],
      subtree: true,
    });
    return () => observer.disconnect();
  }, [text]);

  return (
    <p ref={ref} role="status" className="sr-only">
      {shownText}
    </p>
  );
}
