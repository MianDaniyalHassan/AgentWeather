import type { Metadata } from "next";
import { Activity, CloudSun, FlaskConical, LayoutDashboard } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import "./style.css";

export const metadata: Metadata = {
  title: { default: "AgentWeather | Lahore", template: "%s | AgentWeather" },
  description: "Hourly weather and air quality inputs, 24-hour model forecasts, and forecast research for Lahore.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#content">Skip to content</a>
        <header className="header">
          <div className="shell header-inner">
            <Link href="/" className="brand"><span><CloudSun size={22} aria-hidden="true" /></span>AgentWeather</Link>
            <nav aria-label="Main navigation">
              <Link href="/"><LayoutDashboard size={17} aria-hidden="true" /> Overview</Link>
              <Link href="/status/"><Activity size={17} aria-hidden="true" /> System status</Link>
              <Link href="/research/"><FlaskConical size={17} aria-hidden="true" /> Research</Link>
            </nav>
          </div>
        </header>
        <main id="content" className="shell">{children}</main>
        <footer className="shell footer">
          <span>AgentWeather · Lahore, Pakistan</span>
          <a href="https://github.com/MianDaniyalHassan/AgentWeather">Project repository</a>
        </footer>
      </body>
    </html>
  );
}
