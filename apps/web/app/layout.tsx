import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/fraunces/wght-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cravo — Your smart meal companion",
  description: "Find meals that fit your budget, your kitchen, and your day.",
  other: { "page-type": "software", "site-kind": "software" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-IN" data-type="software"><body>
    <a className="skip-link" href="#main">Skip to content</a>
    {children}
  </body></html>;
}
