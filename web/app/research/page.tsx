import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import Image from "next/image";
import { formatTime, metrics, type Metric } from "../data";

export const metadata: Metadata = { title: "Research" };

// Captions restate the findings in notebooks/01_eda.ipynb in plain words.
const figures = [
  ["hourly_profile.png", "A normal day", "Temperature climbs from about 20 °C at 5 am to 30 °C at 2 pm. Air pollution is usually worst around 6 pm."],
  ["monthly_profile.png", "Month by month", "Winter has the dirtiest air: January averages AQI 222 and April 107. June is the hottest month, at 33 °C on average."],
  ["aqi_bands_by_month.png", "Air quality levels each month", "More than half of all hours (53%) are above AQI 150, which counts as unhealthy for everyone."],
  ["aqi_vs_pm.png", "Air quality and dust", "AQI rises and falls with fine dust (PM2.5). The two move together closely (correlation 0.74)."],
  ["rain_by_month.png", "When it rains", "Rain is rare: only about 8 of every 100 hours. August is the rainiest month (27% of hours), November the driest."],
  ["wind_rose.png", "Where the wind comes from", "The wind usually blows from the east or the north-west, and it is mostly gentle, around 6 km/h."],
  ["distributions.png", "How the readings spread out", "Half of all hours have zero UV, because it is night. Most hours have no rain at all."],
  ["correlation.png", "Which readings move together", "Strong colours mean two readings rise and fall together, like AQI and dust, or temperature and UV."],
  ["daily_trend.png", "Every day since January 2024", "Daily averages over almost three years. The same seasonal pattern repeats every year."],
  ["missingness.png", "Gaps we had to fill", "Hours where a reading was missing and we carried the last one forward. No kept rows in this snapshot needed filling."],
] as const;

const methods: Record<string, string> = {
  ridge_standardized_coefficient: "how much the forecast moves when this input changes (Ridge coefficients)",
  tree_shap: "average SHAP value: how much this input pushes each forecast (Tree SHAP)",
  lstm_window_permutation: "how much the forecast changes when this input's last 24 hours are swapped (permutation)",
};

const modelNames: Record<string, [string, string]> = {
  naive: ["Repeat yesterday", "baseline"],
  sarimax: ["SARIMAX", "statistical"],
  ridge: ["Ridge", "classical ML"],
  random_forest: ["Random Forest", "classical ML"],
  logistic: ["Logistic regression", "classical ML"],
  lstm: ["LSTM", "deep learning"],
};
const modelOrder = ["naive", "sarimax", "ridge", "random_forest", "logistic", "lstm"];
const units: Partial<Record<Metric, string>> = {
  aqi: "AQI", temp: "°C", precip: "mm", humidity: "%", uv: "", wind_speed: "km/h", wind_dir: "°",
};

const featureNames: Record<string, string> = {
  us_aqi: "air quality", temperature_2m: "temperature", relative_humidity_2m: "humidity",
  wind_speed_10m: "wind speed", wind_direction_10m: "wind direction", precipitation: "rain",
  pm10: "coarse dust (PM10)", pm2_5: "fine dust (PM2.5)", uv_index: "UV",
};
const featureSuffix: [string, string][] = [
  ["_diff_1h", "change in the last hour"], ["_diff_24h", "change since yesterday"],
  ["_roll_6h", "6-hour average"], ["_roll_24h", "24-hour average"],
];
const featureOther: Record<string, string> = {
  hour: "Hour of the day", month: "Month", dayofweek: "Day of the week", n_imputed: "Filled-in readings",
  wind_dir_sin: "Wind direction (east–west part)", wind_dir_cos: "Wind direction (north–south part)",
};

function featureLabel(name: string) {
  if (featureOther[name]) return featureOther[name];
  for (const [suffix, words] of featureSuffix) {
    if (name.endsWith(suffix)) {
      const base = featureNames[name.slice(0, -suffix.length)] ?? name;
      return base[0].toUpperCase() + base.slice(1) + ", " + words;
    }
  }
  const base = featureNames[name];
  return base ? base[0].toUpperCase() + base.slice(1) + " now" : name;
}

type Provenance = {
  target: string; model: string; method: string; local_packaged_at: string;
  sampled_test_origins: number; artifact_sha256: Record<string, string>;
};

function readProjectFile(...parts: string[]) {
  return readFileSync(join(process.cwd(), "..", ...parts), "utf8");
}

function simpleCsv(value: string) {
  return value.trim().split(/\r?\n/).map((line) => line.split(","));
}

function records(...files: string[]) {
  return files.flatMap((file) => {
    const [header, ...rows] = simpleCsv(readProjectFile("training", "results", file));
    return rows.map((row) => Object.fromEntries(header.map((column, i) => [column, row[i] ?? ""])));
  });
}

function number(value: string | undefined) {
  return value === undefined || value === "" ? null : Number(value);
}

function round(value: number | null, digits = 2) {
  return value === null ? "—" : value.toFixed(digits);
}

export default function Research() {
  const regression = records("classical_regression.csv", "statistical_regression.csv", "lstm_regression.csv");
  const rain = records("classical_rain.csv", "lstm_rain.csv");
  const chosen = Object.fromEntries(records("leaderboard.csv").map((row) => [row.target, row]));
  const [, ...importance] = simpleCsv(readProjectFile("notebooks", "figures", "explainability", "feature_importance.csv"));
  const provenance: { models: Provenance[] } = JSON.parse(readProjectFile("notebooks", "figures", "explainability", "model_provenance.json"));

  const regressionTargets = ["aqi", "temp", "precip", "humidity", "uv", "wind_speed", "wind_dir"] as const;
  const cards = regressionTargets.map((key) => {
    const target = "target_" + key;
    const rows = modelOrder.map((model) => {
      const test = regression.find((r) => r.target === target && r.model === model && r.split === "test");
      const val = regression.find((r) => r.target === target && r.model === model && r.split === "val");
      return test ? { model, rmse: number(test.rmse)!, mae: number(test.mae), r2: number(test.r2), val: number(val?.rmse) } : null;
    }).filter((row) => row !== null);
    const best = chosen[target];
    const testBest = rows.reduce((a, b) => (b.rmse < a.rmse ? b : a));
    return { key, rows, chosen: best?.best_model, gain: number(best?.["test_gain_vs_naive_%"]), max: Math.max(...rows.map((r) => r.rmse)), testBest: testBest.model };
  });
  const rainRows = modelOrder.map((model) => {
    const test = rain.find((r) => r.target === "target_rain" && r.model === model && r.split === "test");
    return test && test.brier ? { model, brier: Number(test.brier), f1: number(test.f1), recall: number(test.recall), auc: number(test.roc_auc) } : null;
  }).filter((row) => row !== null);
  const rainMax = Math.max(...rainRows.map((r) => r.brier));
  const rainChosen = chosen.target_rain?.best_model;
  const rainTestBest = rainRows.reduce((a, b) => (b.brier < a.brier ? b : a)).model;

  return (
    <>
      <div className="page-heading">
        <h1>Research</h1>
        <p>What we learned from almost three years of Lahore weather (January 2024 to November 2026, 25,194 hours), and how well each model forecasts.</p>
      </div>
      <nav className="jump-links" aria-label="Research sections">
        <a href="#models">Which model is best?</a><a href="#analysis">What the data shows</a><a href="#explanations">What the models pay attention to</a>
      </nav>

      <section id="models" className="surface research-section">
        <h2>Which model forecasts best?</h2>
        <p>For every reading we trained models from three families: statistical (SARIMAX), classical machine learning (Ridge, Random Forest) and deep learning (LSTM). Each is compared with the simplest guess: <b>repeat what it was at this hour yesterday</b>.</p>
        <p>The bars show the typical error on test data the models never saw. <b>Shorter is better.</b> The chosen model is picked on separate validation data, then checked on the test data.</p>
        <div className="model-grid">
          {cards.map((card) => <article key={card.key} className="model-card">
            <h3>{metrics[card.key].label}</h3>
            <ul className="bars" aria-label={metrics[card.key].label + " test error by model"}>
              {card.rows.map((row) => <li key={row.model} className={row.model === card.chosen ? "chosen" : row.model === "naive" ? "baseline" : ""}>
                <span className="bar-name">{modelNames[row.model][0]} <small>{modelNames[row.model][1]}</small></span>
                <span className="bar-track"><span className="bar-fill" style={{ width: `${(100 * row.rmse) / card.max}%` }} /></span>
                <span className="bar-value">{round(row.rmse)} {units[card.key]}</span>
              </li>)}
            </ul>
            {card.chosen && <p className="verdict">
              <b>Chosen: {modelNames[card.chosen]?.[0] ?? card.chosen}.</b>{" "}
              {card.gain === null ? "" : card.gain >= 0 ? `Its error is ${card.gain.toFixed(1)}% smaller than repeating yesterday.`
                : `Its error is ${Math.abs(card.gain).toFixed(1)}% larger than repeating yesterday on the test data.`}
              {card.key === "uv" && " Sunlight follows the same pattern every day, so repeating yesterday is very hard to beat."}
              {card.key === "precip" && " Rain is rare and sudden, so every model has trouble with heavy showers."}
            </p>}
            {card.chosen && card.testBest !== card.chosen && <p className="test-note">Best on the test data: {modelNames[card.testBest][0]}. We choose on validation data, so the test stays a fair check.</p>}
            <details className="data-details"><summary>All scores</summary><div className="table-wrap"><table>
              <thead><tr><th scope="col">Model</th><th scope="col">Validation RMSE</th><th scope="col">Test RMSE</th><th scope="col">Test MAE</th><th scope="col">Test R²</th></tr></thead>
              <tbody>{card.rows.map((row) => <tr key={row.model}><th scope="row">{modelNames[row.model][0]}</th>
                <td>{round(row.val, 3)}</td><td>{round(row.rmse, 3)}</td><td>{round(row.mae, 3)}</td><td>{round(row.r2, 3)}</td></tr>)}</tbody>
            </table></div></details>
          </article>)}

          <article className="model-card">
            <h3>Chance of rain</h3>
            <ul className="bars" aria-label="Rain chance Brier score by model">
              {rainRows.map((row) => <li key={row.model} className={row.model === rainChosen ? "chosen" : ""}>
                <span className="bar-name">{modelNames[row.model][0]} <small>{modelNames[row.model][1]}</small></span>
                <span className="bar-track"><span className="bar-fill" style={{ width: `${(100 * row.brier) / rainMax}%` }} /></span>
                <span className="bar-value">{round(row.brier, 3)}</span>
              </li>)}
            </ul>
            <p className="verdict"><b>Chosen: {modelNames[rainChosen ?? ""]?.[0] ?? rainChosen}.</b> These bars are Brier scores: how far the rain chance was from what happened, where 0 is perfect. Repeating yesterday can only say yes or no, so it has no Brier score.</p>
            {rainTestBest !== rainChosen && <p className="test-note">Best on the test data: {modelNames[rainTestBest][0]}. We choose on validation data, so the test stays a fair check.</p>}
            <details className="data-details"><summary>All scores</summary><div className="table-wrap"><table>
              <thead><tr><th scope="col">Model</th><th scope="col">Brier</th><th scope="col">F1</th><th scope="col">Recall</th><th scope="col">ROC AUC</th></tr></thead>
              <tbody>{rainRows.map((row) => <tr key={row.model}><th scope="row">{modelNames[row.model][0]}</th>
                <td>{round(row.brier, 3)}</td><td>{round(row.f1, 3)}</td><td>{round(row.recall, 3)}</td><td>{round(row.auc, 3)}</td></tr>)}</tbody>
            </table></div></details>
          </article>
        </div>
      </section>

      <section id="analysis" className="surface research-section">
        <h2>What the data shows</h2>
        <p>Charts from our exploratory data analysis. Select a chart to open it full size.</p>
        <div className="figure-grid">{figures.map(([file, title, insight]) => <figure key={file}>
          <a href={"/project/" + file} aria-label={"Open full chart: " + title}>
            <Image src={"/project/" + file} width={600} height={360} unoptimized alt={title + " chart for Lahore"} />
          </a>
          <figcaption><b>{title}</b><span>{insight}</span></figcaption>
        </figure>)}</div>
      </section>

      <section id="explanations" className="surface research-section">
        <h2>What the models pay attention to</h2>
        <p>For each chosen model, the inputs that change its forecast the most. A longer bar means the model relies on that input more.</p>
        {provenance.models.map((model) => {
          const key = model.target.replace("target_", "") as Metric;
          const features = importance.filter(([target]) => target === model.target)
            .sort((a, b) => Number(b[4]) - Number(a[4])).slice(0, 6);
          const top = Math.max(...features.map((row) => Number(row[4])));
          return <details key={model.target} className="data-details explain">
            <summary>{metrics[key].label} · {modelNames[model.model]?.[0] ?? model.model}</summary>
            <p>Measured as {methods[model.method] ?? model.method}, on {model.sampled_test_origins} test forecasts.</p>
            <ul className="bars">
              {features.map(([, , , name, score, effect, unit]) => <li key={name}>
                <span className="bar-name">{featureLabel(name)}{effect ? <small>{Number(effect) >= 0 ? "pushes it up" : "pushes it down"}</small> : null}</span>
                <span className="bar-track"><span className="bar-fill" style={{ width: `${(100 * Number(score)) / top}%` }} /></span>
                <span className="bar-value">{Number(score).toFixed(2)} <small>{unit}</small></span>
              </li>)}
            </ul>
            <details className="data-details"><summary>Model file fingerprints (SHA-256)</summary>
              <p>Packaged {formatTime(model.local_packaged_at)}.</p>
              <dl className="checksums">{Object.entries(model.artifact_sha256).map(([file, digest]) => <div key={file}><dt>{file}</dt><dd><code>{digest}</code></dd></div>)}</dl>
            </details>
          </details>;
        })}
      </section>
    </>
  );
}
