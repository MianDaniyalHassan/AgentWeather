"use client";

import { ArrowUpRight, Clock3, CloudRain, Droplets, Gauge, MapPin, Sun, Thermometer, Wind } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMetric, formatTime, inputMetrics, metricKeys, metrics, recent, timeValue, type Metric } from "./data";
import { useFeeds } from "./feeds";

const shortTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", hourCycle: "h23",
});
const smallMetrics = [
  { key: "humidity", icon: Droplets }, { key: "wind_speed", icon: Wind },
  { key: "uv", icon: Sun }, { key: "precip", icon: CloudRain },
] as const;

export default function Overview() {
  const { inputs, forecast, archive, now } = useFeeds(true);
  const [metric, setMetric] = useState<Exclude<Metric, "rain">>("aqi");
  const history = inputs.data?.history ?? [];
  const latest = history.at(-1);
  const snapshot = forecast.data ?? archive;
  const forecastFresh = forecast.data && forecast.status === "available" && recent(forecast.data.origin_time, now);
  const inputsFresh = latest && inputs.status === "available" && recent(latest.time, now);
  const forecastTitle = forecastFresh ? "Latest model forecast" : snapshot ? "Archived model forecast" : "Model forecast";
  const validTime = forecastFresh ? timeValue(forecast.data!.target_time) : null;
  const dotTime = validTime !== null && latest && validTime > timeValue(latest.time) ? validTime : null;
  const points = history.map((row) => ({ time: timeValue(row.time), reading: row[metric] }));
  const predicted = dotTime !== null ? forecast.data!.forecast[metric] : null;

  return (
    <>
      <section className="weather-hero" aria-labelledby="overview-title">
        <div className="location"><MapPin size={15} aria-hidden="true" /> Punjab, Pakistan</div>
        <div className="hero-heading">
          <h1 id="overview-title">Lahore</h1>
          <div className="hero-timestamp"><Clock3 size={16} aria-hidden="true" />
            {latest ? (inputsFresh ? "API inputs through " : "Last available API inputs ") + formatTime(latest.time)
              : inputs.status === "loading" ? "Loading hourly inputs" : "Hourly inputs unavailable"}
          </div>
        </div>
        <div className="primary-readings">
          <div><span><Gauge size={18} aria-hidden="true" /> Air quality</span><strong>{formatMetric("aqi", latest?.aqi)}</strong></div>
          <div><span><Thermometer size={18} aria-hidden="true" /> Temperature</span><strong>{formatMetric("temp", latest?.temp)}</strong></div>
        </div>
        <div className="secondary-readings">
          {smallMetrics.map(({ key, icon: Icon }) => (
            <div key={key}><Icon size={17} aria-hidden="true" /><span>{metrics[key].label}</span><b>{formatMetric(key, latest?.[key])}</b></div>
          ))}
        </div>
      </section>

      {forecastFresh && forecast.data!.alerts.length > 0 && (
        <div className="alert-summary">
          <strong>{forecast.data!.alerts.length} forecast {forecast.data!.alerts.length === 1 ? "alert" : "alerts"}</strong>
          <Link href="/status/#alerts">View guidance <ArrowUpRight size={14} aria-hidden="true" /></Link>
        </div>
      )}

      <div className="overview-grid">
        <section className="surface history-panel" aria-labelledby="history-title">
          <div className="section-heading">
            <div><h2 id="history-title">Hourly inputs</h2><p>Last 48 published hours · Asia/Karachi</p></div>
            <label className="control">Metric
              <select value={metric} onChange={(event) => setMetric(event.target.value as typeof metric)}>
                {inputMetrics.map((key) => <option key={key} value={key}>{metrics[key].label}</option>)}
              </select>
            </label>
          </div>
          {points.some((point) => point.reading !== null) || predicted !== null ? (
            <>
              <div className="history-chart" aria-label={metrics[metric].label + " chart"}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <ComposedChart data={points} margin={{ top: 20, right: 18, bottom: 6, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="#dce8e5" strokeDasharray="4 5" />
                    <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", dotTime ?? "dataMax"]}
                      tickFormatter={(value) => shortTime.format(value)} tick={{ fontSize: 11, fill: "#526b68" }}
                      minTickGap={28} axisLine={false} tickLine={false} />
                    <YAxis width={44} tick={{ fontSize: 11, fill: "#526b68" }} axisLine={false} tickLine={false} />
                    <Tooltip labelFormatter={(value) => typeof value === "number" ? shortTime.format(value) + " PKT" : ""}
                      formatter={(value) => [formatMetric(metric, typeof value === "number" ? value : null), "API input"]} />
                    <Line dataKey="reading" stroke="#087d72" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                    {dotTime !== null && predicted !== null && <ReferenceDot x={dotTime} y={predicted} r={6} fill="#a65225" stroke="#fff" ifOverflow="extendDomain" />}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="chart-legend"><span><i /> Open-Meteo</span>{dotTime !== null && <span><i /> 24-hour model prediction</span>}</div>
              <details className="data-details"><summary>View chart values</summary><div className="table-wrap">
                <table><thead><tr><th scope="col">Time (PKT)</th><th scope="col">{metrics[metric].label}</th></tr></thead>
                  <tbody>{history.slice().reverse().map((row) => <tr key={row.time}><td>{formatTime(row.time)}</td><td>{formatMetric(metric, row[metric])}</td></tr>)}</tbody>
                </table>
              </div></details>
            </>
          ) : <p className="empty">{inputs.status === "loading" ? "Loading Open-Meteo data…" : "No hourly values available for this metric."}</p>}
        </section>

        <section className="surface forecast-panel" aria-labelledby="forecast-title">
          <span className={forecastFresh ? "chip fresh" : "chip archive"}>{forecastFresh ? "Live · 24-hour lead" : snapshot ? "Archive · 24-hour lead" : "24-hour lead"}</span>
          <h2 id="forecast-title">{forecastTitle}</h2>
          {snapshot ? <>
            <p className="forecast-time">Valid {formatTime(snapshot.target_time)}<br />Issued {formatTime(snapshot.origin_time)}</p>
            <dl className="forecast-metrics">
              {metricKeys.map((key) => <div key={key}><dt>{metrics[key].label}</dt><dd>{formatMetric(key, snapshot.forecast[key])}</dd></div>)}
            </dl>
            <details className="data-details"><summary>Weather report</summary><p>{snapshot.report}</p></details>
          </> : <p className="empty">{forecast.status === "loading" ? "Loading the latest model forecast…" : "Waiting for a published forecast."}</p>}
        </section>
      </div>
    </>
  );
}
