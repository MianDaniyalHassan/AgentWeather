"use client";

import { useState } from "react";
import { metrics } from "../data";
import { modelNames, units, withUnit, type regressionTargets } from "../models-info";
import { Chapter, Pills } from "../research/facts";
import type { ModelScores, RainScores } from "../results";

type Key = (typeof regressionTargets)[number];
export type StoryTarget = { key: Key; models: ModelScores[]; chosen: string; gain: number | null };
export type TrainingRun = { date: string; action: string; count: number };

const familyColor: Record<string, string> = {
  baseline: "#b8c6c2", statistical: "#5b82c0", "classical ML": "var(--chart-accent)", "deep learning": "#8a5bb8",
};
const actionStyle: Record<string, [string, string]> = {
  registered: ["var(--chart-accent)", "Saved to the registry"],
  promoted: ["var(--chart-accent)", "New model replaced the old one"],
  kept_incumbent: ["var(--chart-blue)", "Retrained, kept the saved models"],
  promotion_skipped: ["var(--chart-warm)", "Registry check skipped"],
  local_only: ["var(--chart-bar)", "Trained locally only"],
};
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Karachi" });
const W = 600;

function pct(v: number | null | undefined) {
  return v == null ? "—" : `${Math.round(100 * v)}%`;
}
/** Lower-case a label for use mid-sentence, keeping acronyms such as UV. */
function lower(label: string) {
  return label.replace(/^[A-Z][a-z]/, (m) => m.toLowerCase());
}
function list(items: string[]) {
  return items.length > 1 ? items.slice(0, -1).join(", ") + " and " + items.at(-1) : items[0] ?? "";
}
function nameOf(model: string) {
  return modelNames[model]?.[0] ?? model;
}

export function ModelStory({ targets, rain, rainChosen, runs }: {
  targets: StoryTarget[]; rain: RainScores[]; rainChosen: string; runs: TrainingRun[];
}) {
  const [pick, setPick] = useState<Key>(targets[0]?.key ?? "aqi");

  // 1 · Beat the baseline
  const beat = targets.filter((t) => (t.gain ?? 0) > 0);
  const gains = targets.map((t) => t.gain ?? 0);
  const gMin = Math.min(0, ...gains) - 4, gMax = Math.max(...gains) + 8;
  const gx = (v: number) => 130 + ((W - 150) * (v - gMin)) / (gMax - gMin);
  const best = targets.reduce((a, b) => ((b.gain ?? -Infinity) > (a.gain ?? -Infinity) ? b : a), targets[0]);
  const worse = targets.filter((t) => (t.gain ?? 0) < 0);

  // 2 · Families
  const tiles = [
    ...targets.map((t) => ({ label: metrics[t.key].label, model: t.chosen })),
    { label: metrics.rain.label, model: rainChosen },
  ];
  const familyCount = (family: string) => tiles.filter((t) => modelNames[t.model]?.[1] === family).length;
  const families = ["classical ML", "deep learning", "statistical"].map((f) => ({ f, n: familyCount(f) })).sort((a, b) => b.n - a.n);
  const deepFor = tiles.filter((t) => modelNames[t.model]?.[1] === "deep learning").map((t) => lower(t.label));

  // 3 · Head to head
  const target = targets.find((t) => t.key === pick) ?? targets[0];
  const rows = target.models.filter((m) => m.test.rmse !== null);
  const max = Math.max(...rows.map((m) => m.test.rmse ?? 0));
  const naive = rows.find((m) => m.model === "naive")?.test.rmse ?? null;
  const chosenRow = rows.find((m) => m.model === target.chosen);
  const testBest = rows.reduce((a, b) => ((b.test.rmse ?? Infinity) < (a.test.rmse ?? Infinity) ? b : a), rows[0]);
  const unit = units[target.key];

  // 4 · Rain
  const rainTest = rain.filter((r) => r.split === "test");
  const chosenRain = rainTest.find((r) => r.model === rainChosen);

  // 5 · Training
  const decisions = runs.filter((r) => r.action !== "local_only");
  const last = decisions.at(-1);
  const times = runs.map((r) => Date.parse(r.date + (r.date.length > 10 ? "" : "T00:00:00") + "+05:00"));
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const tx = (t: number) => 40 + ((W - 80) * (t - t0)) / Math.max(1, t1 - t0);

  return (
    <div className="six-facts">
      <Chapter idPrefix="models-fact-" n={1} kicker="Better than guessing" big={`${beat.length} of ${targets.length}`} small="forecasts"
        chart={<svg className="dense" viewBox={`0 0 ${W} ${targets.length * 30 + 34}`} role="img" aria-label="How much smaller each chosen model's error is than repeating yesterday">
          <line x1={gx(0)} x2={gx(0)} y1="6" y2={targets.length * 30 + 10} stroke="var(--chart-axis)" />
          <text x={gx(0)} y={targets.length * 30 + 28} textAnchor="middle" fontSize="11" fill="var(--chart-text)">same as repeating yesterday</text>
          {targets.map((t, i) => {
            const g = t.gain ?? 0, y = 10 + i * 30;
            return <g key={t.key}>
              <text x="122" y={y + 15} textAnchor="end" fontSize="12.5" fill="var(--chart-ink)">{metrics[t.key].label}</text>
              <rect x={Math.min(gx(0), gx(g))} y={y + 3} width={Math.abs(gx(g) - gx(0))} height="18" rx="4" fill={g >= 0 ? "var(--chart-accent)" : "var(--chart-neg)"}>
                <title>{`${metrics[t.key].label}: ${nameOf(t.chosen)}'s error is ${Math.abs(g).toFixed(1)}% ${g >= 0 ? "smaller" : "larger"} than repeating yesterday`}</title>
              </rect>
              <text x={g >= 0 ? gx(g) + 6 : gx(g) - 6} y={y + 16} textAnchor={g >= 0 ? "start" : "end"} fontSize="12" fontWeight="700" fill={g >= 0 ? "var(--chart-good-text)" : "var(--chart-warm-text)"}>{(g >= 0 ? "+" : "−") + Math.abs(g).toFixed(1)}%</text>
            </g>;
          })}
        </svg>}>
        are better than simply repeating yesterday&apos;s value.
        {best && ` The biggest win is ${lower(metrics[best.key].label)}: ${(best.gain ?? 0).toFixed(1)}% smaller error.`}
        {worse.length > 0 && ` For ${list(worse.map((t) => lower(metrics[t.key].label)))}, repeating yesterday is still slightly better.`}
      </Chapter>

      <Chapter idPrefix="models-fact-" n={2} kicker="Which kind of model" reverse big={`${families[0].n} of ${tiles.length}`} small="forecasts"
        chart={<>
          <ul className="model-tiles">{tiles.map((t) => <li key={t.label} style={{ borderTopColor: familyColor[modelNames[t.model]?.[1] ?? "baseline"] }}>
            <span>{t.label}</span><b>{nameOf(t.model)}</b><small>{modelNames[t.model]?.[1] ?? ""}</small>
          </li>)}</ul>
          <ul className="band-legend">{["classical ML", "deep learning", "statistical"].map((f) => <li key={f}><i style={{ background: familyColor[f] }} />{f}</li>)}</ul>
        </>}>
        use a {families[0].f} model ({[...new Set(tiles.filter((t) => modelNames[t.model]?.[1] === families[0].f).map((t) => nameOf(t.model)))].join(" or ")}).
        {deepFor.length > 0 && ` Deep learning (LSTM) does ${list(deepFor)}.`}
        {familyCount("statistical") === 0 && " The statistical model (SARIMAX) was compared but never chosen."}
      </Chapter>

      <Chapter idPrefix="models-fact-" n={3} kicker="Head to head"
        big={target.gain === null ? "—" : `${Math.abs(target.gain).toFixed(1)}%`} small={(target.gain ?? 0) >= 0 ? "smaller error" : "larger error"}
        chart={<>
          <Pills options={targets.map((t) => t.key)} value={pick} onPick={setPick} label="Forecast to compare"
            names={Object.fromEntries(targets.map((t) => [t.key, metrics[t.key].label])) as Partial<Record<Key, string>>} />
          <svg className="dense" viewBox={`0 0 ${W} ${rows.length * 34 + 10}`} role="img" aria-label={`Test error of every model for ${lower(metrics[target.key].label)}`}>
            {rows.map((m, i) => {
              const y = 6 + i * 34, w = ((W - 260) * (m.test.rmse ?? 0)) / max, chosen = m.model === target.chosen;
              return <g key={m.model}>
                <text x="150" y={y + 13} textAnchor="end" fontSize="12.5" fontWeight={chosen ? 700 : 400} fill="var(--chart-ink)">{nameOf(m.model)}</text>
                <text x="150" y={y + 27} textAnchor="end" fontSize="10.5" fill="var(--chart-text)">{modelNames[m.model]?.[1]}</text>
                <rect x="160" y={y + 6} width={w} height="18" rx="4" fill={chosen ? "var(--chart-accent)" : m.model === "naive" ? "var(--chart-base)" : "var(--chart-bar)"}
                  stroke={m.model === "naive" ? "var(--chart-base-line)" : "none"} strokeDasharray="4 3">
                  <title>{`${nameOf(m.model)}: typical error ${withUnit((m.test.rmse ?? 0).toFixed(2), unit)}`}</title>
                </rect>
                <text x={166 + w} y={y + 20} fontSize="12" fontWeight={chosen ? 700 : 400} fill="var(--chart-ink)">{withUnit((m.test.rmse ?? 0).toFixed(2), unit)}{chosen ? "  ← chosen" : ""}</text>
              </g>;
            })}
          </svg>
        </>}>
        for {lower(metrics[target.key].label)} with {nameOf(target.chosen)} than with repeating yesterday
        {chosenRow && naive !== null && ` (typical error ${withUnit((chosenRow.test.rmse ?? 0).toFixed(2), unit)} instead of ${withUnit(naive.toFixed(2), unit)})`}.
        {testBest && testBest.model !== target.chosen && ` ${nameOf(testBest.model)} scored slightly better on the test data, but models are chosen on validation data so the test stays fair.`}
      </Chapter>

      <Chapter idPrefix="models-fact-" n={4} kicker="Rain" reverse tone="blue" big={pct(chosenRain?.recall)} small="of rainy hours caught"
        chart={<>
          <svg className="dense" viewBox={`0 0 ${W} ${rainTest.length * 52 + 8}`} role="img" aria-label="Rain forecasts: rainy hours caught and how often a rain forecast was right">
            {rainTest.map((r, i) => {
              const y = 6 + i * 52, chosen = r.model === rainChosen;
              return <g key={r.model}>
                <text x="150" y={y + 14} textAnchor="end" fontSize="12.5" fontWeight={chosen ? 700 : 400} fill="var(--chart-ink)">{nameOf(r.model)}</text>
                {chosen && <text x="150" y={y + 28} textAnchor="end" fontSize="10.5" fill="var(--chart-good-text)">chosen</text>}
                <rect x="160" y={y + 3} width={(W - 230) * (r.recall ?? 0)} height="16" rx="4" fill="var(--chart-blue)"><title>{`${nameOf(r.model)}: caught ${pct(r.recall)} of rainy hours`}</title></rect>
                <text x={166 + (W - 230) * (r.recall ?? 0)} y={y + 15} fontSize="11.5" fill="var(--chart-ink)">{pct(r.recall)} caught</text>
                <rect x="160" y={y + 23} width={(W - 230) * (r.precision ?? 0)} height="16" rx="4" fill="var(--chart-blue-soft)"><title>{`${nameOf(r.model)}: right ${pct(r.precision)} of the time it said rain`}</title></rect>
                <text x={166 + (W - 230) * (r.precision ?? 0)} y={y + 35} fontSize="11.5" fill="var(--chart-ink)">{pct(r.precision)} right</text>
              </g>;
            })}
          </svg>
          <ul className="band-legend"><li><i style={{ background: "var(--chart-blue)" }} />Rainy hours caught</li><li><i style={{ background: "var(--chart-blue-soft)" }} />Right when it says rain</li></ul>
        </>}>
        by {nameOf(rainChosen)}, the chosen rain model. When it says rain, it is right {pct(chosenRain?.precision)} of the time:
        rain is rare, so some false alarms are the price of not missing showers.
      </Chapter>

      <Chapter idPrefix="models-fact-" n={5} kicker="Training" big={last ? `${last.count}` : "—"}
        small={last ? (last.action === "kept_incumbent" ? `of ${last.count} models kept` : last.action === "registered" || last.action === "promoted" ? "models saved" : "models") : undefined}
        chart={<>
          <svg className="dense" viewBox={`0 0 ${W} 120`} role="img" aria-label="Training runs over time">
            <line x1="30" x2={W - 30} y1="56" y2="56" stroke="var(--chart-grid)" strokeWidth="3" strokeLinecap="round" />
            {runs.map((r, i) => <g key={r.date + i}>
              <circle cx={tx(times[i])} cy="56" r="9" fill={actionStyle[r.action]?.[0] ?? "var(--chart-bar)"} stroke="var(--chart-gap)" strokeWidth="2">
                <title>{`${dayFormat.format(times[i])}: ${r.count} models · ${actionStyle[r.action]?.[1] ?? r.action}`}</title>
              </circle>
              <text x={tx(times[i])} y={i % 2 ? 92 : 30} textAnchor="middle" fontSize="11" fill="var(--chart-text)">{dayFormat.format(times[i])}</text>
            </g>)}
          </svg>
          <ul className="band-legend">{Object.entries(actionStyle).filter(([a]) => runs.some((r) => r.action === a)).map(([a, [color, label]]) => <li key={a}><i style={{ background: color, borderRadius: "50%" }} />{label}</li>)}</ul>
        </>}>
        {!last ? "No registry decisions yet." : last.action === "kept_incumbent"
          ? `On ${dayFormat.format(Date.parse(last.date + "+05:00"))}, retraining found no model that beat the saved ones on validation data, so all ${last.count} saved models stayed.`
          : `On ${dayFormat.format(Date.parse(last.date + "+05:00"))}, ${last.count} models were saved to the registry.`}
        {" "}A new model only replaces the saved one when it does better on validation data.
      </Chapter>
    </div>
  );
}
