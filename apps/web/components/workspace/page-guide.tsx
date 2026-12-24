import type { ReactElement } from "react";
import { pageGuideHeading, pageGuideItems, regionKeysText } from "@/lib/copy";

/** The id of the keys text, which also describes the terminal. */
export const KEYS_TEXT_ID = "keys-text";

/** The content of the "Инструкция" tab: how the page is laid out and the keys that move between its regions. */
export function PageGuide(): ReactElement {
  return (
    <div className="prose">
      <h3>{pageGuideHeading}</h3>
      <ul>
        {pageGuideItems.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p id={KEYS_TEXT_ID}>{regionKeysText}</p>
    </div>
  );
}
