"use client";

import { useState, type ReactNode } from "react";
import {
  anchor, bandColumns, bandStyle, barChart, hourName, joinMonths, lineChart, monthNames, ratioWords, readingLabel,
  scatterChart, sector, spans, value, windRose, type EdaStats, type Reading,
} from "./charts";

const readings: Reading[] = ["aqi", "temp", "humidity", "uv", "wind"];
const trendReadings = ["aqi", "temp", "humidity"] as const;
const W = 600;
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function Pills<T extends string>({ options, value: current, onPick, label, names }: {
  options: readonly T[]; value: T; onPick: (v: T) => void; label: string; names?: Partial<Record<T, string>>;
}) {
  return (
    <div className="pills" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={o === current} onClick={() => onPick(o)}>{names?.[o] ?? readingLabel[o as Reading] ?? o}</button>
      ))}
    </div>
  );
}

export function Axis({ grid, left, right }: { grid: { y: number; label: string }[]; left: number; right: number }) {
  return <>{grid.map((g) => <g key={g.y}>
    <line x1={left} x2={right} y1={g.y} y2={g.y} stroke="var(--chart-grid)" strokeDasharray="4 5" />
    <text x={left - 6} y={g.y + 4} textAnchor="end" fontSize="11" fill="var(--chart-text)">{g.label}</text>
  </g>)}</>;
}

export function Chapter({ n, kicker, big, small, children, chart, reverse, tone = "teal", idPrefix = "fact-" }: {
  n: number; kicker: string; big: string; small?: string; children: ReactNode; chart: ReactNode;
  reverse?: boolean; tone?: "teal" | "red" | "blue"; idPrefix?: string;
}) {
  return (
    <section className={"chapter" + (reverse ? " reverse" : "")} aria-labelledby={idPrefix + n}>
      <div className="chapter-text">
        <span className={"kicker kicker-" + tone}>{n} · {kicker}</span>
        <p className="big" id={idPrefix + n}>{big}{small && <small> {small}</small>}</p>
        <p className="chapter-sentence">{children}</p>
      </div>
      <div className="chapter-chart">{chart}</div>
    </section>
  );
}

export function SixFacts({ stats }: { stats: EdaStats }) {
  const [day, setDay] = useState<Reading>("aqi");
  const [month, setMonth] = useState<Reading>("aqi");
  const [trend, setTrend] = useState<(typeof trendReadings)[number]>("aqi");
  const f = stats.facts;

  // 1 · Your day
  const hours = Array.from({ length: 24 }, (_, h) => hourName(h));
  const dayChart = lineChart(stats.hourly[day], day, W, hours);

  // 2 · Your year
  const monthChart = barChart(stats.monthly[month], (v, i) => `${monthNames[i]}: ${value(v, month)}`, W);

  // 3 · Air quality bands
  const columns = bandColumns(stats.bands_by_month, W);
  const worstMonthBad = f.worst_aqi_month === null ? null
    : (stats.bands_by_month[f.worst_aqi_month] ?? []).slice(3).reduce<number>((a, b) => a + (b ?? 0), 0);

  // 4 · Rain
  const rainChart = barChart(stats.rain_by_month, (v, i) => `${monthNames[i]}: rain in ${v.toFixed(1)}% of hours`, W);
  const wetMonths = [...stats.rain_by_month.keys()].sort((a, b) => (stats.rain_by_month[b] ?? 0) - (stats.rain_by_month[a] ?? 0)).slice(0, 2);

  // 5 · Wind
  const rose = windRose(stats.wind_sectors, stats.wind_share, 300, 132, 108);
  const [s1, s2] = f.top_wind_sectors;

  // 6 · Dust
  const scatter = scatterChart(stats.scatter, W);

  // Every week
  const weeks = stats.weekly;
  const trendValues = weeks.map((w) => w[trend]);
  const trendChart = lineChart(trendValues, trend, 1160, weeks.map((w) => "Week of " + dateFormat.format(Date.parse(w.week))));
  const known = trendValues.filter((v): v is number => v !== null);
  const peakWeek = weeks[trendValues.indexOf(Math.max(...known))];
  const step = weeks.length > 1 ? trendChart.x(1) - trendChart.x(0) : 0;
  const winters = spans(weeks.flatMap((w, i) => {
    const m = new Date(w.week).getUTCMonth();
    return m === 10 || m === 11 || m === 0 || m === 1 ? [trendChart.x(i)] : [];
  }), step);
  const yearTicks = weeks.flatMap((w, i) => (w.week.slice(5, 7) === "01" && Number(w.week.slice(8)) <= 7 ? [{ x: trendChart.x(i), label: "Jan " + w.week.slice(0, 4) }] : []));
  const peakWord = { aqi: "dirtiest", temp: "hottest", humidity: "most humid" }[trend];

  return (
    <div className="six-facts">
      <Chapter n={1} kicker="Your day" big={hourName(f.worst_aqi_hour)}
        chart={<>
          <Pills options={readings} value={day} onPick={setDay} label="Reading for the daily chart" />
          <svg viewBox={`0 0 ${W} 228`} role="img" aria-label={readingLabel[day] + " through an average day"}>
            <Axis grid={dayChart.grid} left={dayChart.left} right={dayChart.right} />
            <path d={dayChart.path} fill="none" stroke="var(--chart-line)" strokeWidth="2.5" />
            {dayChart.dots.map((d) => <circle key={d.x} cx={d.x} cy={d.y} r="6" fill="transparent"><title>{d.tip}</title></circle>)}
            <circle cx={dayChart.peak.x} cy={dayChart.peak.y} r="4.5" fill="var(--chart-warm)" />
            <text x={Math.min(Math.max(dayChart.peak.x, 70), W - 70)} y={Math.max(13, dayChart.peak.y - 10)} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--chart-warm-text)">{dayChart.peak.label}</text>
            {[0, 6, 12, 18, 23].map((h, i) => <text key={h} x={dayChart.x(h)} y="222" textAnchor={anchor(i, 5)} fontSize="11" fill="var(--chart-text)">{hours[h]}</text>)}
          </svg>
        </>}>
        is usually when the air is dirtiest (AQI {value(f.worst_aqi_hour_value, "aqi").replace(" AQI", "")} on average).
        The coolest time of day is {hourName(f.coolest_hour)} ({value(f.coolest_hour_temp, "temp")}) and the warmest is {hourName(f.warmest_hour)} ({value(f.warmest_hour_temp, "temp")}).
      </Chapter>

      <Chapter n={2} kicker="Your year" big={value(f.worst_aqi_month_value, "aqi").replace(" AQI", "")} small="AQI" reverse
        chart={<>
          <Pills options={readings} value={month} onPick={setMonth} label="Reading for the monthly chart" />
          <svg viewBox={`0 0 ${W} 228`} role="img" aria-label={readingLabel[month] + " by month"}>
            <Axis grid={monthChart.grid} left={monthChart.left} right={monthChart.right} />
            {monthChart.bars.map((b) => <g key={b.cx}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="4" fill={b.top ? "var(--chart-accent)" : "var(--chart-bar)"}><title>{b.tip}</title></rect>
              <text x={b.cx} y="222" textAnchor="middle" fontSize="11" fill="var(--chart-text)">{b.label}</text>
            </g>)}
          </svg>
        </>}>
        is the average air quality in {f.worst_aqi_month === null ? "the worst month" : monthNames[f.worst_aqi_month]}, the worst month of the year.
        {f.best_aqi_month !== null && f.best_aqi_month_value !== null && f.worst_aqi_month_value !== null &&
          ` In ${monthNames[f.best_aqi_month]}, the cleanest month, it is ${Math.round(f.best_aqi_month_value)}: ${ratioWords(f.best_aqi_month_value, f.worst_aqi_month_value)}.`}
      </Chapter>

      <Chapter n={3} kicker="Air quality" big={`${Math.round(f.share_above_150 ?? 0)}%`} small="of hours" tone="red"
        chart={<>
          <svg viewBox={`0 0 ${W} 228`} role="img" aria-label="Share of hours in each air quality band, by month">
            {columns.map((c) => <g key={c.cx}>
              {c.segs.map((s) => <rect key={s.y} x={c.x} y={s.y} width={c.w} height={s.h} fill={s.fill}><title>{s.tip}</title></rect>)}
              <text x={c.cx} y="222" textAnchor="middle" fontSize="11" fill="var(--chart-text)">{c.label}</text>
            </g>)}
          </svg>
          <ul className="band-legend">{bandStyle.map(([name, color]) => <li key={name}><i style={{ background: color }} />{name}</li>)}</ul>
        </>}>
        of all hours the air is unhealthy for everyone (above AQI 150).
        {worstMonthBad !== null && f.worst_aqi_month !== null && ` In ${monthNames[f.worst_aqi_month]} it is ${Math.round(worstMonthBad)}% of hours.`}
      </Chapter>

      <Chapter n={4} kicker="Rain" big={String(Math.round(f.rain_share ?? 0))} small="in 100 hours" reverse tone="blue"
        chart={<svg viewBox={`0 0 ${W} 228`} role="img" aria-label="Share of rainy hours by month">
          <Axis grid={rainChart.grid} left={rainChart.left} right={rainChart.right} />
          {rainChart.bars.map((b) => <g key={b.cx}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="4" fill={b.top ? "var(--chart-blue)" : "var(--chart-blue-soft)"}><title>{b.tip}</title></rect>
            <text x={b.cx} y="222" textAnchor="middle" fontSize="11" fill="var(--chart-text)">{b.label}</text>
          </g>)}
        </svg>}>
        have rain. Most of it falls in {joinMonths(wetMonths)}
        {f.wettest_month !== null && f.wettest_month_share !== null && ` (${monthNames[f.wettest_month]}: ${Math.round(f.wettest_month_share)}% of hours)`}.
        {f.driest_month !== null && ` ${monthNames[f.driest_month]} is the driest month.`}
      </Chapter>

      <Chapter n={5} kicker="Wind" big={s1 ? sector(s1)[0].toUpperCase() + sector(s1).slice(1) : "—"} small={s2 ? "& " + sector(s2) : undefined}
        chart={<svg viewBox={`0 0 ${W} 264`} role="img" aria-label="Wind direction rose">
          {rose.rings.map((r) => <circle key={r} cx="300" cy="132" r={r} fill="none" stroke="var(--chart-grid)" />)}
          {rose.wedges.map((w) => <g key={w.label}>
            <path d={w.d} fill={w.top ? "var(--chart-accent)" : "var(--chart-bar)"} stroke="var(--chart-gap)" strokeWidth="1.5"><title>{w.tip}</title></path>
            <text x={w.lx} y={w.ly} textAnchor="middle" fontSize="12" fontWeight="650" fill="var(--chart-ink)">{w.label}</text>
          </g>)}
        </svg>}>
        are where the wind usually comes from ({f.top_wind_shares.map((s) => `${Math.round(s ?? 0)}%`).join(" and ")} of hours).
        It is mostly gentle: half of all hours have wind under {value(f.median_wind, "wind")}.
      </Chapter>

      <Chapter n={6} kicker="Dust" big={f.aqi_pm25_correlation === null ? "—" : f.aqi_pm25_correlation.toFixed(2)} reverse
        chart={<svg viewBox={`0 0 ${W} 228`} role="img" aria-label="Air quality against fine dust">
          <Axis grid={scatter.grid} left={scatter.left} right={scatter.right} />
          {scatter.pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3" fill="var(--chart-line)" fillOpacity="0.35" />)}
          {scatter.xticks.map((t, i) => <text key={t.x} x={t.x} y="222" textAnchor={anchor(i, scatter.xticks.length)} fontSize="11" fill="var(--chart-text)">{t.label}</text>)}
          <text x={scatter.right} y="12" textAnchor="end" fontSize="11" fill="var(--chart-text)">→ fine dust, PM2.5 (µg/m³)</text>
          <text x={scatter.left + 4} y="12" fontSize="11" fill="var(--chart-text)">↑ AQI</text>
        </svg>}>
        is how closely air quality follows fine dust (PM2.5), where 1 would mean they move exactly together. When dust goes up, AQI goes up with it.
      </Chapter>

      <section className="trend" aria-labelledby="trend-title">
        <h3 id="trend-title">Every week since {dateFormat.format(Date.parse(stats.start.slice(0, 10)))}</h3>
        <p>{peakWeek ? `The ${peakWord} week was the week of ${dateFormat.format(Date.parse(peakWeek.week))} (${value(peakWeek[trend], trend)}). Shaded: winter months, November to February.` : ""}</p>
        <div className="chapter-chart">
          <Pills options={trendReadings} value={trend} onPick={setTrend} label="Reading for the weekly chart" />
          <svg viewBox="0 0 1160 228" role="img" aria-label={readingLabel[trend] + " every week"}>
            {winters.map((w) => <rect key={w.x} x={Math.max(42, w.x)} y="12" width={Math.min(w.w, 1152 - Math.max(42, w.x))} height="188" fill="var(--chart-shade)" />)}
            <Axis grid={trendChart.grid} left={42} right={1152} />
            <path d={trendChart.path} fill="none" stroke="var(--chart-line)" strokeWidth="2" />
            {trendChart.dots.map((d) => <circle key={d.x} cx={d.x} cy={d.y} r="4" fill="transparent"><title>{d.tip}</title></circle>)}
            {yearTicks.map((t) => <text key={t.x} x={t.x} y="222" textAnchor="middle" fontSize="11" fill="var(--chart-text)">{t.label}</text>)}
          </svg>
        </div>
      </section>
    </div>
  );
}
