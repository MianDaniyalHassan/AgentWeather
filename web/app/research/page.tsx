import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import Image from "next/image";
import { formatTime, metrics, type Metric } from "../data";

export const metadata: Metadata = { title: "Research" };

const figures = [
  ["hourly_profile.png", "Average by hour"], ["monthly_profile.png", "Average by month"],
  ["aqi_bands_by_month.png", "AQI bands by month"], ["aqi_vs_pm.png", "AQI and particulate matter"],
  ["rain_by_month.png", "Rain hours by month"], ["wind_rose.png", "Wind direction"],
  ["distributions.png", "Metric distributions"], ["correlation.png", "Correlation matrix"],
  ["daily_trend.png", "Daily averages"], ["missingness.png", "Rows with imputed values"],
];

const methods: Record<string, string> = {
  ridge_standardized_coefficient: "Standardized Ridge coefficients",
  tree_shap: "Mean absolute Tree SHAP",
  lstm_window_permutation: "LSTM window permutation sensitivity",
};

type Provenance = {
  target: string; model: string; method: string; local_packaged_at: string;
  sampled_test_origins: number; artifact_sha256: Record<string, string>;
};

function readFigure(file: string) {
  return readFileSync(join(process.cwd(), "../notebooks/figures", file), "utf8");
}

function simpleCsv(value: string) {
  return value.trim().split(/\r?\n/).map((line) => line.split(","));
}

export default function Research() {
  const [columns, ...baseline] = simpleCsv(readFigure("naive_baseline.csv"));
  const [, ...importance] = simpleCsv(readFigure("explainability/feature_importance.csv"));
  const provenance: { models: Provenance[] } = JSON.parse(readFigure("explainability/model_provenance.json"));

  return (
    <>
      <div className="page-heading"><h1>Research</h1><p>Lahore feature-store archive · January 2024 to November 2026 · 25,194 hourly rows</p></div>
      <nav className="jump-links" aria-label="Research sections"><a href="#analysis">Data analysis</a><a href="#baseline">Baseline</a><a href="#explanations">Model explanations</a></nav>
      <section id="analysis" className="surface research-section">
        <h2>Exploratory data analysis</h2>
        <div className="figure-grid">{figures.map(([file, caption]) => <figure key={file}>
          <a href={"/project/" + file} aria-label={"Open full chart: " + caption}>
            <Image src={"/project/" + file} width={600} height={360} unoptimized alt={caption + " chart for Lahore"} />
          </a><figcaption>{caption}</figcaption>
        </figure>)}</div>
      </section>
      <section id="baseline" className="surface research-section">
        <h2>24-hour persistence baseline</h2>
        <p>Held-out forecast origins. Wind direction errors use circular distance.</p>
        <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{baseline.map(([name, ...values]) => <tr key={name}><th scope="row">{name.replaceAll('"', "")}</th>
            {values.map((value, index) => <td key={columns[index + 1]}>{value && Number.isFinite(Number(value)) ? Number(value).toFixed(3) : value || "—"}</td>)}</tr>)}</tbody>
        </table></div>
      </section>
      <section id="explanations" className="surface research-section">
        <h2>Model explanations</h2>
        <p>Attributions from saved local models. Registry version IDs are unverified.</p>
        {provenance.models.map((model) => {
          const key = model.target.replace("target_", "") as Metric;
          const features = importance.filter(([target]) => target === model.target)
            .sort((a, b) => Number(b[4]) - Number(a[4])).slice(0, 8);
          return <details key={model.target} className="data-details">
            <summary>{metrics[key].label} · {methods[model.method]}</summary>
            <p>{model.model} · Packaged {formatTime(model.local_packaged_at)} · {model.sampled_test_origins} cached test origins</p>
            <div className="table-wrap"><table>
              <thead><tr><th scope="col">Feature</th><th scope="col">Importance</th><th scope="col">Signed effect</th><th scope="col">Unit</th></tr></thead>
              <tbody>{features.map(([, , , name, score, effect, unit]) => <tr key={name}><td>{name}</td>
                <td>{Number(score).toFixed(3)}</td><td>{effect ? Number(effect).toFixed(3) : "—"}</td><td>{unit}</td></tr>)}</tbody>
            </table></div>
            <details className="data-details"><summary>Artifact checksums</summary>
              <dl className="checksums">{Object.entries(model.artifact_sha256).map(([file, digest]) => <div key={file}><dt>{file}</dt><dd><code>{digest}</code></dd></div>)}</dl>
            </details>
          </details>;
        })}
      </section>
    </>
  );
}
