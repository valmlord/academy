import type { ReactElement } from "react";
import { SystemTheme } from "@/components/system-theme";
import { skipLinkLabel } from "@/lib/copy";
import { themeScript } from "@/lib/theme-script";
import "./globals.css";

// No metadata title here, not even a default: it can win over a page's own <title>. Pages render their own because
// Next (seen in 16.4.5) can drop a metadata title for good when the prefetch a click picked up fails:
// https://github.com/vercel/next.js/issues/103027 (#426).

export default function RootLayout({ children }: LayoutProps<"/">): ReactElement {
  return (
    // The theme script sets the `dark` class before hydration, so React must not report the mismatch.
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <SystemTheme />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-foreground"
        >
          {skipLinkLabel}
        </a>
        {children}
      </body>
    </html>
  );
}
