"use client";

import {
  ArrowRight, CircleCheck, Clock3, CloudRain, Compass, Droplets, Gauge, Hourglass, MapPin,
  Sun, Thermometer, TriangleAlert, Umbrella, Wind,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { formatMetric, inputMetrics, metrics, recent, timeValue, type Forecast, type Metric, type PastForecast } from "./data";
import { useFeeds } from "./feeds";
import { ago, alertSentence, aqiBand, clockTime, friendlyTime, words } from "./plain";

const shortTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", hour12: true,
});
const nowTiles = [
  { key: "humidity", icon: Droplets }, { key: "wind_speed", icon: Wind },
  { key: "uv", icon: Sun }, { key: "precip", icon: CloudRain },
] as const;
const forecastTiles = [
  { key: "aqi", icon: Gauge }, { key: "temp", icon: Thermometer }, { key: "rain", icon: Umbrella },
  { key: "precip", icon: CloudRain }, { key: "humidity", icon: Droplets }, { key: "uv", icon: Sun },
  { key: "wind_speed", icon: Wind }, { key: "wind_dir", icon: Compass },
] as const;
const audiences = [
  ["public", "Everyone"], ["sensitive", "Children, elderly & asthma"], ["workers", "Outdoor workers"],
] as const;
type ChartMetric = Exclude<Metric, "rain">;

function entryOf(run: Forecast): PastForecast {
  return { origin_time: run.origin_time, target_time: run.target_time, forecast: run.forecast, alerts: run.alerts };
}

export default function Overview() {
  const { inputs, forecast, archive, now } = useFeeds(true);
  const [metric, setMetric] = useState<ChartMetric>("aqi");
  const [audience, setAudience] = useState<(typeof audiences)[number][0]>("public");

  const history = inputs.data?.history ?? [];
  const latest = history.at(-1);
  const run = forecast.data ?? archive;
  const fromFeed = Boolean(forecast.data);
  const fresh = Boolean(forecast.data && forecast.status === "available" && recent(forecast.data.origin_time, now));
  const inputsFresh = Boolean(latest && inputs.status === "available" && recent(latest.time, now));
  const band = aqiBand(latest?.aqi);

  // Every forecast we know about: earlier runs, then the newest one.
  const runs = run ? [...(fromFeed ? run.previous_forecasts : []), entryOf(run)] : [];
  const firstTime = history.length ? timeValue(history[0].time) : Infinity;
  const latestTime = latest ? timeValue(latest.time) : null;
  const forecastPoints = runs
    .map((entry) => ({ time: timeValue(entry.target_time), forecast: entry.forecast[metric] }))
    .filter((point) => point.time >= firstTime);
  const chartData = [
    ...history.map((row) => ({ time: timeValue(row.time), reading: row[metric] as number | null, forecast: null as number | null })),
    ...forecastPoints.map((point) => ({ time: point.time, reading: null, forecast: point.forecast })),
  ].sort((a, b) => a.time - b.time);
  const measured = new Map(history.map((row) => [timeValue(row.time), row]));
  const checks = runs
    .map((entry) => {
      const actual = measured.get(timeValue(entry.target_time))?.[metric];
      return actual == null ? null : { time: timeValue(entry.target_time), made: timeValue(entry.origin_time), predicted: entry.forecast[metric], actual };
    })
    .filter((row) => row !== null)
    .reverse()
    .slice(0, 6);

  const runAge = run ? ago(timeValue(run.origin_time), now) : "";
  const guidance: Partial<Record<(typeof audiences)[number][0], string>> = run?.alert_guidance ?? {};
  const tabs = audiences.filter(([id]) => guidance[id]);

  return (
    <>
      <StatusBanner
        loading={forecast.status === "loading" && !archive}
        fresh={fresh}
        inputsFresh={inputsFresh}
        madeAt={run ? timeValue(run.origin_time) : null}
        lastInput={latestTime}
        archived={!fromFeed && Boolean(run)}
        now={now}
      />

      <section className="weather-hero" aria-labelledby="overview-title">
        <div className="hero-top">
          <div>
            <div className="location"><MapPin size={15} aria-hidden="true" /> Lahore, Pakistan</div>
            <h1 id="overview-title">Right now in Lahore</h1>
          </div>
          <div className="hero-timestamp"><Clock3 size={16} aria-hidden="true" />
            {latest ? (inputsFresh ? "Measured at " + clockTime(timeValue(latest.time)) : "Last measured " + ago(timeValue(latest.time), now))
              : inputs.status === "loading" ? "Getting the latest readings…" : "Readings are not available right now"}
          </div>
        </div>
        <div className="hero-main">
          <div className="hero-air">
            <span className="hero-label"><Gauge size={18} aria-hidden="true" /> Air quality</span>
            <strong>{latest?.aqi == null ? "—" : Math.round(latest.aqi)} <small>AQI</small></strong>
            {band && <span className={"band band-" + band.tone}>{band.label}</span>}
            {band && <p>{band.advice}</p>}
          </div>
          <div className="hero-temp">
            <span className="hero-label"><Thermometer size={18} aria-hidden="true" /> Temperature</span>
            <strong>{formatMetric("temp", latest?.temp)}</strong>
            <p>{words.temp(latest?.temp)}</p>
          </div>
        </div>
        <div className="secondary-readings">
          {nowTiles.map(({ key, icon: Icon }) => (
            <div key={key}><Icon size={17} aria-hidden="true" /><span>{metrics[key].label}</span>
              <b>{formatMetric(key, latest?.[key])}</b><em>{words[key](latest?.[key])}</em></div>
          ))}
        </div>
      </section>

      {run && run.alerts.length > 0 && timeValue(run.target_time) >= now && (
        <section className="surface alerts-card" aria-labelledby="alerts-title">
          <div className="alerts-head">
            <TriangleAlert size={22} aria-hidden="true" />
            <div>
              <h2 id="alerts-title">Heads up for {friendlyTime(timeValue(run.target_time))}</h2>
              {!fresh && <p>From the forecast made {runAge}. A newer one is on its way.</p>}
            </div>
          </div>
          <ul className="alert-lines">
            {run.alerts.map((alert, index) => (
              <li key={alert.metric + index} className={"level-" + alert.level}>
                <b>{alertSentence(alert.metric, alert.level, alert.direction)}</b>
                <span>Expected {formatMetric(alert.metric, alert.forecast_value)}</span>
              </li>
            ))}
          </ul>
          {tabs.length > 0 && <>
            <div className="tabs" role="tablist" aria-label="Advice for">
              {tabs.map(([id, label]) => (
                <button key={id} type="button" role="tab" id={"tab-" + id} aria-controls="advice-panel"
                  aria-selected={audience === id} onClick={() => setAudience(id)}>{label}</button>
              ))}
            </div>
            <p id="advice-panel" role="tabpanel" aria-labelledby={"tab-" + audience} className="advice">
              {guidance[audience] ?? guidance[tabs[0][0]]}
            </p>
          </>}
        </section>
      )}

      <div className="overview-grid">
        <section className="surface history-panel" aria-labelledby="history-title">
          <div className="section-heading">
            <div><h2 id="history-title">The last two days</h2><p>Measured every hour. Dots show what we forecast.</p></div>
            <label className="control">Show
              <select value={metric} onChange={(event) => setMetric(event.target.value as ChartMetric)}>
                {inputMetrics.map((key) => <option key={key} value={key}>{metrics[key].label}</option>)}
              </select>
            </label>
          </div>
          {chartData.some((point) => point.reading !== null || point.forecast !== null) ? <>
            <div className="history-chart" aria-label={metrics[metric].label + " chart"}>
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <ComposedChart data={chartData} margin={{ top: 20, right: 18, bottom: 6, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="4 5" />
                  <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]}
                    tickFormatter={(value) => shortTime.format(value)} tick={{ fontSize: 11, fill: "var(--chart-text)" }}
                    minTickGap={28} axisLine={false} tickLine={false} />
                  <YAxis width={44} tick={{ fontSize: 11, fill: "var(--chart-text)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", color: "var(--ink)", borderRadius: 10 }}
                    labelFormatter={(value) => typeof value === "number" ? shortTime.format(value) : ""}
                    formatter={(value, name) => [formatMetric(metric, typeof value === "number" ? value : null), name]} />
                  {latestTime !== null && <ReferenceLine x={latestTime} stroke="var(--chart-axis)" strokeDasharray="3 4" label={{ value: "Now", position: "top", fontSize: 11, fill: "var(--chart-text)" }} />}
                  <Line name="Measured" dataKey="reading" stroke="var(--chart-line)" strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} />
                  <Line name="Forecast" dataKey="forecast" stroke="var(--chart-warm)" strokeWidth={2} strokeDasharray="5 4"
                    dot={{ r: 3.5, fill: "var(--chart-warm)", strokeWidth: 0 }} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="chart-legend"><span><i className="measured" /> Measured</span>
              {forecastPoints.length > 0 && <span><i className="forecast" /> Forecast</span>}</div>
          </> : <p className="empty">{inputs.status === "loading" ? "Getting the latest readings…" : "No readings for this yet."}</p>}

          <h3 className="sub-heading">How close were our forecasts?</h3>
          {checks.length ? <div className="table-wrap"><table>
            <thead><tr><th scope="col">For</th><th scope="col">We said</th><th scope="col">It was</th><th scope="col">Off by</th></tr></thead>
            <tbody>{checks.map((row) => <tr key={row.time}>
              <td>{friendlyTime(row.time)}</td><td>{formatMetric(metric, row.predicted)}</td><td>{formatMetric(metric, row.actual)}</td>
              <td>{metric === "wind_dir" ? Math.round(Math.abs(((row.predicted - row.actual + 540) % 360) - 180)) + "°" : formatMetric(metric, Math.abs(row.predicted - row.actual))}</td>
            </tr>)}</tbody>
          </table></div> : <p className="quiet">Each forecast looks 24 hours ahead. Once a day has passed, you will see here how close it was to what really happened.</p>}
        </section>

        <section className="surface forecast-panel" aria-labelledby="forecast-title">
          <span className={fresh ? "chip fresh" : "chip archive"}>
            {fresh ? "New forecast" : run ? "Old forecast · made " + runAge : "Forecast"}
          </span>
          <h2 id="forecast-title">{run ? "Forecast for " + friendlyTime(timeValue(run.target_time)) : "Tomorrow's forecast"}</h2>
          {run ? <>
            <p className="forecast-time">Made {friendlyTime(timeValue(run.origin_time))}, looking 24 hours ahead.</p>
            <dl className="forecast-metrics">
              {forecastTiles.map(({ key, icon: Icon }) => <div key={key}>
                <dt><Icon size={15} aria-hidden="true" /> {metrics[key].label}</dt>
                <dd>{formatMetric(key, run.forecast[key])}</dd>
                <dd className="word">{words[key](run.forecast[key])}</dd>
              </div>)}
            </dl>
            <h3 className="sub-heading">Weather report</h3>
            <p className="report">{run.report}</p>
            {run.report_provider && <p className="byline">Written by {run.report_provider === "template" ? "the built-in template (the AI writer was unavailable)" : "AI model " + run.report_provider}</p>}
          </> : <p className="empty">{forecast.status === "loading" ? "Getting the latest forecast…" : "No forecast yet."}</p>}
        </section>
      </div>
    </>
  );
}

function StatusBanner({ loading, fresh, inputsFresh, madeAt, lastInput, archived, now }: {
  loading: boolean; fresh: boolean; inputsFresh: boolean; madeAt: number | null; lastInput: number | null;
  archived: boolean; now: number;
}) {
  if (loading || !now) return null;
  if (fresh && madeAt !== null) {
    return <div className="status-banner ok" role="status">
      <CircleCheck size={20} aria-hidden="true" />
      <p><b>Everything is up to date.</b> This forecast was made {ago(madeAt, now)}.</p>
      <Link href="/pipeline/">See how it works <ArrowRight size={15} aria-hidden="true" /></Link>
    </div>;
  }
  const last = madeAt === null ? "We don’t have a forecast to show yet."
    : `The newest forecast we have was made ${ago(madeAt, now)}${archived ? ", from our saved copy" : ""}.`;
  const why = inputsFresh ? "Fresh weather readings still arrive every hour, but the forecast step is paused."
    : lastInput !== null ? `New weather readings have also stopped (last one ${ago(lastInput, now)}).` : "";
  return <div className="status-banner waiting" role="status">
    <Hourglass size={20} aria-hidden="true" />
    <p><b>Waiting for a new forecast.</b> {last} {why}</p>
    <Link href="/pipeline/">See what’s working <ArrowRight size={15} aria-hidden="true" /></Link>
  </div>;
}
