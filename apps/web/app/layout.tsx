import type { Metadata } from "next";
import { OFFLINE } from "../components/offline";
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
    {OFFLINE && <div role="status" data-testid="offline-banner" style={{background:"#f9e9c9",color:"#402f19",padding:"9px 16px",textAlign:"center",fontSize:".85rem",fontWeight:600}}>
      Offline demo · Local account and saved data only. Live maps, prices, videos and external links require internet.
    </div>}
    {children}
  </body></html>;
}
