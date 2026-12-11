"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";
const storageKey = "agentweather-theme";
const darkQuery = "(prefers-color-scheme: dark)";

/** Runs in <head> before the page is drawn, so the page never flashes the wrong theme. */
export const themeScript = `(function(){var t=null;try{t=localStorage.getItem("${storageKey}")}catch(e){}
if(t!=="light"&&t!=="dark"){t=window.matchMedia("${darkQuery}").matches?"dark":"light"}
document.documentElement.dataset.theme=t})();`;

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(storageKey);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const query = window.matchMedia(darkQuery);
    setTheme(savedTheme() ?? (query.matches ? "dark" : "light"));
    // Until the visitor picks a theme, follow the system setting as it changes.
    const follow = () => {
      if (savedTheme()) return;
      const next: Theme = query.matches ? "dark" : "light";
      apply(next);
      setTheme(next);
    };
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    apply(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Private browsing can block storage; the switch still works for this visit.
    }
    setTheme(next);
  }

  const label = theme === null ? "Switch between light and dark mode" : theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label={label} title={label}>
      {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  );
}
