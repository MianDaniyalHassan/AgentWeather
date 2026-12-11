"use client";

import { useEffect, useState } from "react";
import { fetchForecast, fetchInputs, type Forecast, type Inputs } from "./data";

type Feed<T> = { data: T | null; status: "loading" | "available" | "unavailable" };
const refreshInterval = 5 * 60_000;

export function useFeeds(includeArchive = false) {
  const [inputs, setInputs] = useState<Feed<Inputs>>({ data: null, status: "loading" });
  const [forecast, setForecast] = useState<Feed<Forecast>>({ data: null, status: "loading" });
  const [archive, setArchive] = useState<Forecast | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let lastRefresh = 0;
    function refresh() {
      if (document.visibilityState !== "visible") return;
      const current = Date.now();
      setNow(current);
      if (current - lastRefresh < refreshInterval) return;
      lastRefresh = current;
      void fetchInputs(signal).then(
        (data) => { if (!signal.aborted) setInputs({ data, status: "available" }); },
        () => { if (!signal.aborted) setInputs((feed) => ({ ...feed, status: "unavailable" })); },
      );
      void fetchForecast(signal).then(
        (data) => { if (!signal.aborted) setForecast({ data, status: "available" }); },
        () => { if (!signal.aborted) setForecast((feed) => ({ ...feed, status: "unavailable" })); },
      );
    }

    if (includeArchive) void fetchForecast(signal, true).then(setArchive, () => {});
    refresh();
    const timer = window.setInterval(refresh, refreshInterval);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [includeArchive]);

  return { inputs, forecast, archive, now };
}
