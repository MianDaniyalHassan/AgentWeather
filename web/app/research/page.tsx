import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { formatTime, metrics, type Metric } from "../data";
import { modelNames } from "../models-info";
import { loadEdaStats, loadResults, readProjectFile, simpleCsv } from "../results";
import { SixFacts } from "./facts";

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

export default function Research() {
  const { targets, rainChosen } = loadResults();
  const [, ...importance] = simpleCsv(readProjectFile("notebooks", "figures", "explainability", "feature_importance.csv"));
  const provenance: { models: Provenance[] } = JSON.parse(readProjectFile("notebooks", "figures", "explainability", "model_provenance.json"));
  const beat = targets.filter((t) => (t.gain ?? 0) > 0).length;
  const stats = loadEdaStats();
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const figureGrid = <div className="figure-grid">{figures.map(([file, title, insight]) => <figure key={file}>
    <a href={"/project/" + file} aria-label={"Open full chart: " + title}>
      <Image src={"/project/" + file} width={600} height={360} unoptimized alt={title + " chart for Lahore"} />
    </a>
    <figcaption><b>{title}</b><span>{insight}</span></figcaption>
  </figure>)}</div>;

  return (
    <>
      <div className="page-heading">
        <h1>Research</h1>
        <p>What we learned from almost three years of Lahore weather (January 2024 to November 2026, 25,194 hours), and how well each model forecasts.</p>
      </div>
      <nav className="jump-links" aria-label="Research sections">
        {stats && <a href="#facts">Six facts</a>}<a href="#models">Which model is best?</a><a href="#analysis">{stats ? "All data charts" : "What the data shows"}</a><a href="#explanations">What the models pay attention to</a>
      </nav>

      {stats && <section id="facts" className="surface research-section">
        <h2>Lahore&apos;s weather in six facts</h2>
        <p>From {stats.rows.toLocaleString("en-GB")} hourly readings, {day.format(Date.parse(stats.start.slice(0, 10)))} to {day.format(Date.parse(stats.end.slice(0, 10)))}. Hover a bar or point to see its value, and use the buttons to switch readings.</p>
        <SixFacts stats={stats} />
      </section>}

      <section id="models" className="surface research-section models-teaser">
        <h2>Which model forecasts best?</h2>
        <p>We trained statistical (SARIMAX), classical machine learning (Ridge, Random Forest) and deep learning (LSTM) models for every reading, and compared each with simply repeating yesterday. The chosen models beat that baseline for {beat} of {targets.length} readings.</p>
        <ul className="chosen-list">
          {targets.map((t) => <li key={t.key}><span>{metrics[t.key].label}</span><b>{modelNames[t.chosen]?.[0] ?? t.chosen}</b></li>)}
          <li><span>{metrics.rain.label}</span><b>{modelNames[rainChosen]?.[0] ?? rainChosen}</b></li>
        </ul>
        <Link className="button-link" href="/models/">See the full model comparison</Link>
      </section>

      <section id="analysis" className="surface research-section">
        <h2>{stats ? "All charts from the data analysis" : "What the data shows"}</h2>
        {stats ? <details className="data-details">
          <summary>Show the 10 charts from the EDA notebook</summary>
          <p>The original charts from our exploratory data analysis, including spreads, correlations and gaps. Select a chart to open it full size.</p>
          {figureGrid}
        </details> : <>
          <p>Charts from our exploratory data analysis. Select a chart to open it full size.</p>
          {figureGrid}
        </>}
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
