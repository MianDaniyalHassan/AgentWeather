import type { Metadata } from "next";
import { Activity, CloudSun, FlaskConical, LayoutDashboard, Trophy } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import "./style.css";
import { ThemeToggle, themeScript } from "./theme-toggle";

export const metadata: Metadata = {
  title: { default: "AgentWeather | Lahore", template: "%s | AgentWeather" },
  description: "Air quality and weather for Lahore right now, a 24-hour forecast, and how the forecasting pipeline is doing.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip" href="#content">Skip to content</a>
        <header className="header">
          <div className="shell header-inner">
            <Link href="/" className="brand"><span><CloudSun size={22} aria-hidden="true" /></span>AgentWeather</Link>
            <nav aria-label="Main navigation">
              <Link href="/"><LayoutDashboard size={17} aria-hidden="true" /> Overview</Link>
              <Link href="/pipeline/"><Activity size={17} aria-hidden="true" /> How it works</Link>
              <Link href="/models/"><Trophy size={17} aria-hidden="true" /> Models</Link>
              <Link href="/research/"><FlaskConical size={17} aria-hidden="true" /> Research</Link>
            </nav>
            <ThemeToggle />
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
