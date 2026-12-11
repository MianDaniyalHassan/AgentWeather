// Build-time access to the saved training results (training/results/*.csv).
// Only server components may import this file, because it reads from disk.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { modelOrder, regressionTargets } from "./models-info";
import type { EdaStats } from "./research/charts";

export function readProjectFile(...parts: string[]) {
  return readFileSync(join(process.cwd(), "..", ...parts), "utf8");
}

export function simpleCsv(value: string) {
  return value.trim().split(/\r?\n/).map((line) => line.split(","));
}

export function records(...files: string[]) {
  return files.flatMap((file) => {
    const [header, ...rows] = simpleCsv(readProjectFile("training", "results", file));
    return rows.map((row) => Object.fromEntries(header.map((column, i) => [column, row[i] ?? ""])));
  });
}

export function number(value: string | undefined) {
  return value === undefined || value === "" ? null : Number(value);
}

export type Scores = { rmse: number | null; mae: number | null; r2: number | null };
export type ModelScores = { model: string; val: Scores | null; test: Scores };
export type RainScores = {
  model: string; split: string; accuracy: number | null; precision: number | null; recall: number | null;
  f1: number | null; roc_auc: number | null; brier: number | null; threshold: number | null;
};

function scores(row: Record<string, string> | undefined): Scores | null {
  return row ? { rmse: number(row.rmse), mae: number(row.mae), r2: number(row.r2) } : null;
}

export function loadResults() {
  const regression = records("classical_regression.csv", "statistical_regression.csv", "lstm_regression.csv");
  const rain = records("classical_rain.csv", "lstm_rain.csv");
  const leaderboard = Object.fromEntries(records("leaderboard.csv").map((row) => [row.target, row]));

  const targets = regressionTargets.map((key) => {
    const target = "target_" + key;
    const models: ModelScores[] = modelOrder.flatMap((model) => {
      const find = (split: string) => regression.find((r) => r.target === target && r.model === model && r.split === split);
      const test = scores(find("test"));
      return test ? [{ model, val: scores(find("val")), test }] : [];
    });
    const best = leaderboard[target];
    return { key, models, chosen: best?.best_model ?? "", gain: number(best?.["test_gain_vs_naive_%"]) };
  });

  const rainRows: RainScores[] = rain.filter((r) => r.target === "target_rain").map((r) => ({
    model: r.model, split: r.split, accuracy: number(r.accuracy), precision: number(r.precision), recall: number(r.recall),
    f1: number(r.f1), roc_auc: number(r.roc_auc), brier: number(r.brier), threshold: number(r.threshold),
  })).sort((a, b) => modelOrder.indexOf(a.model) - modelOrder.indexOf(b.model));

  return { targets, rain: rainRows, rainChosen: leaderboard.target_rain?.best_model ?? "", registry: records("registry_log.csv") };
}

/** Summary numbers for the Research page, or null before `python -m training.eda_stats` has run. */
export function loadEdaStats(): EdaStats | null {
  try {
    return JSON.parse(readProjectFile("training", "results", "eda_stats.json")) as EdaStats;
  } catch {
    return null;
  }
}
