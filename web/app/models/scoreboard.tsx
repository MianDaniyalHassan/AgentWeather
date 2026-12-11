"use client";

import { useState } from "react";
import { metrics } from "../data";
import { modelNames, units, withUnit, type regressionTargets } from "../models-info";
import type { ModelScores } from "../results";

export type ScoreTarget = { key: (typeof regressionTargets)[number]; models: ModelScores[]; chosen: string };

const columns = ["naive", "sarimax", "ridge", "random_forest", "lstm"];
const measures = {
  rmse: { label: "Typical error (RMSE)", better: "lower" },
  mae: { label: "Average error (MAE)", better: "lower" },
  r2: { label: "How much it explains (R²)", better: "higher" },
} as const;
const splits = {
  test: "Test data (never seen in training)",
  val: "Validation data (used to choose)",
} as const;

export function Scoreboard({ targets }: { targets: ScoreTarget[] }) {
  const [split, setSplit] = useState<keyof typeof splits>("test");
  const [measure, setMeasure] = useState<keyof typeof measures>("rmse");
  const lowerIsBetter = measures[measure].better === "lower";

  return (
    <div className="scoreboard">
      <div className="toggles">
        <fieldset>
          <legend>Data</legend>
          {Object.entries(splits).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={split === id} onClick={() => setSplit(id as keyof typeof splits)}>{label}</button>
          ))}
        </fieldset>
        <fieldset>
          <legend>Score</legend>
          {Object.entries(measures).map(([id, m]) => (
            <button key={id} type="button" aria-pressed={measure === id} onClick={() => setMeasure(id as keyof typeof measures)}>{m.label}</button>
          ))}
        </fieldset>
      </div>
      <p className="quiet">{lowerIsBetter ? "Lower is better." : "Higher is better; 1 would be perfect."} The best score in each row is green. A ring marks the model we chose.</p>
      <p className="swipe-hint">Swipe the table sideways to see every model.</p>
      <div className="table-wrap">
        <table className="score-table">
          <thead>
            <tr><th scope="col">Forecast</th>{columns.map((model) => <th key={model} scope="col">{modelNames[model][0]}<small>{modelNames[model][1]}</small></th>)}</tr>
          </thead>
          <tbody>
            {targets.map((target) => {
              const values = columns.map((model) => {
                const row = target.models.find((m) => m.model === model);
                const scores = split === "test" ? row?.test : row?.val;
                return scores?.[measure] ?? null;
              });
              const present = values.filter((v) => v !== null);
              const best = present.length ? (lowerIsBetter ? Math.min(...present) : Math.max(...present)) : null;
              const unit = measure === "r2" ? "" : units[target.key];
              return (
                <tr key={target.key}>
                  <th scope="row">{metrics[target.key].label}</th>
                  {values.map((value, i) => {
                    const model = columns[i];
                    const classes = [value !== null && value === best ? "best" : "", model === target.chosen ? "chosen" : ""].join(" ").trim();
                    return <td key={model} className={classes || undefined}>
                      {value === null ? "—" : withUnit(value.toFixed(measure === "r2" ? 3 : 2), unit)}
                      {model === target.chosen && <span className="visually-hidden"> (chosen)</span>}
                    </td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {measure === "r2" && <p className="quiet">Below 0 means the model did worse than always guessing the average. Wind direction has no R² because it goes round in a circle (359° is next to 0°); its errors use circular distance instead.</p>}
    </div>
  );
}
