import type { Metadata } from "next";
import { metrics } from "../data";
import { modelNames, units, withUnit } from "../models-info";
import { loadResults } from "../results";
import { Scoreboard } from "./scoreboard";

export const metadata: Metadata = { title: "Models" };

const meet = [
  ["naive", "Repeat yesterday", "Says tomorrow at 5 pm will be the same as today at 5 pm. Every real model has to beat this."],
  ["sarimax", "SARIMAX", "A statistical model that looks for patterns repeating over time, like the daily and seasonal cycles."],
  ["ridge", "Ridge", "A careful straight-line formula: each input gets a weight, and the weights are kept small so it doesn't overreact."],
  ["random_forest", "Random Forest", "Hundreds of small decision trees each make a guess, and the forest takes the average."],
  ["logistic", "Logistic regression", "Answers a yes-or-no question, here: will it rain? It gives a chance between 0% and 100%."],
  ["lstm", "LSTM", "A neural network that reads the last 24 hours in order, like reading a sentence, before it predicts."],
] as const;

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric" });
const registryWords: Record<string, (count: number) => string> = {
  registered: (n) => `${n} models were trained and saved to the Hopsworks model registry for the first time.`,
  kept_incumbent: (n) => `${n} models were retrained. None beat the saved models on validation data, so all the saved models were kept.`,
  promoted: (n) => `${n} new models beat the saved ones on validation data and replaced them.`,
  local_only: (n) => `${n} models were retrained on a local computer only, without uploading to the registry.`,
  promotion_skipped: (n) => `${n} models were retrained, but the registry could not be checked safely, so the saved models were left unchanged.`,
};

function round(value: number | null, digits = 2) {
  return value === null ? "—" : value.toFixed(digits);
}

export default function Models() {
  const { targets, rain, rainChosen, registry } = loadResults();

  // Who won: chosen on validation data, and best on the test data.
  const rainTest = rain.filter((r) => r.split === "test" && r.brier !== null);
  const rainTestBest = rainTest.reduce((a, b) => (b.brier! < a.brier! ? b : a)).model;
  const chosen = [...targets.map((t) => t.chosen), rainChosen];
  const testBest = [
    ...targets.map((t) => t.models.reduce((a, b) => (b.test.rmse! < a.test.rmse! ? b : a)).model),
    rainTestBest,
  ];
  const count = (list: string[], model: string) => list.filter((m) => m === model).length;
  const families = ["statistical", "classical ML", "deep learning"];
  const familyChosen = (family: string) => chosen.filter((m) => modelNames[m]?.[1] === family).length;
  const beatBaseline = targets.filter((t) => (t.gain ?? 0) > 0).length;

  // Registry history, one line per training run: rows with the same action less than 30 minutes apart.
  const runs: { date: string; action: string; count: number }[] = [];
  for (const row of [...registry].sort((a, b) => a.time.localeCompare(b.time))) {
    const last = runs.at(-1);
    const close = last && Date.parse(row.time) - Date.parse(last.date) < 30 * 60_000;
    if (last && close && last.action === row.action) last.count += 1;
    else runs.push({ date: row.time, action: row.action, count: 1 });
  }

  return (
    <>
      <div className="page-heading">
        <h1>Model comparison</h1>
        <p>Every model we trained, compared on the same data. Each one predicts the weather 24 hours ahead for Lahore.</p>
      </div>
      <nav className="jump-links" aria-label="Model sections">
        <a href="#meet">Meet the models</a><a href="#winners">Who won?</a><a href="#scoreboard">Scoreboard</a>
        <a href="#side-by-side">Each forecast</a><a href="#rain">Rain</a><a href="#registry">Training history</a>
      </nav>

      <section id="meet" className="surface research-section">
        <h2>Meet the models</h2>
        <div className="meet-grid">
          {meet.map(([id, name, text]) => <article key={id} className={"meet-card family-" + modelNames[id][1].replace(" ", "-")}>
            <h3>{name}</h3><span className="family">{modelNames[id][1]}</span><p>{text}</p>
          </article>)}
        </div>
      </section>

      <section id="winners" className="surface research-section">
        <h2>Who won?</h2>
        <p>We pick each forecast&apos;s model on <b>validation data</b>, then check it on <b>test data</b> it has never seen. That keeps the test fair.</p>
        <div className="win-grid">
          <div className="win-stat"><strong>{beatBaseline} of {targets.length}</strong><span>forecasts where the chosen model beats repeating yesterday</span></div>
          {families.map((family) => <div key={family} className="win-stat"><strong>{familyChosen(family)} of {chosen.length}</strong><span>forecasts use a {family} model</span></div>)}
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">Model</th><th scope="col">Family</th><th scope="col">Chosen for</th><th scope="col">Best on test data for</th></tr></thead>
          <tbody>{["sarimax", "ridge", "random_forest", "logistic", "lstm"].map((model) => <tr key={model}>
            <th scope="row">{modelNames[model][0]}</th><td>{modelNames[model][1]}</td>
            <td>{count(chosen, model)} of {chosen.length}</td><td>{count(testBest, model)} of {testBest.length}</td>
          </tr>)}</tbody>
        </table></div>
      </section>

      <section id="scoreboard" className="surface research-section">
        <h2>Scoreboard</h2>
        <p>Every model, every forecast. Switch between test and validation data, and between three ways of scoring.</p>
        <Scoreboard targets={targets} />
      </section>

      <section id="side-by-side" className="surface research-section">
        <h2>Each forecast, side by side</h2>
        <p>The bars show the typical error on test data. <b>Shorter is better.</b> The chosen model is dark green; the striped bar is the repeat-yesterday baseline.</p>
        <div className="model-grid">
          {targets.map((card) => {
            const max = Math.max(...card.models.map((m) => m.test.rmse ?? 0));
            const best = card.models.reduce((a, b) => (b.test.rmse! < a.test.rmse! ? b : a)).model;
            return <article key={card.key} className="model-card">
              <h3>{metrics[card.key].label}</h3>
              <ul className="bars" aria-label={metrics[card.key].label + " test error by model"}>
                {card.models.map((row) => <li key={row.model} className={row.model === card.chosen ? "chosen" : row.model === "naive" ? "baseline" : ""}>
                  <span className="bar-name">{modelNames[row.model][0]} <small>{modelNames[row.model][1]}</small></span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(100 * (row.test.rmse ?? 0)) / max}%` }} /></span>
                  <span className="bar-value">{withUnit(round(row.test.rmse), units[card.key])}</span>
                </li>)}
              </ul>
              <p className="verdict"><b>Chosen: {modelNames[card.chosen]?.[0] ?? card.chosen}.</b>{" "}
                {card.gain === null ? "" : card.gain >= 0 ? `Its error is ${card.gain.toFixed(1)}% smaller than repeating yesterday.`
                  : `Its error is ${Math.abs(card.gain).toFixed(1)}% larger than repeating yesterday on the test data.`}
                {card.key === "uv" && " Sunlight follows the same pattern every day, so repeating yesterday is very hard to beat."}
                {card.key === "precip" && " Rain is rare and sudden, so every model has trouble with heavy showers."}
              </p>
              {best !== card.chosen && <p className="test-note">Best on the test data: {modelNames[best][0]}.</p>}
            </article>;
          })}
        </div>
      </section>

      <section id="rain" className="surface research-section">
        <h2>Will it rain? (yes or no)</h2>
        <p>Rain chance is scored differently, because the answer is yes or no. <b>Recall</b> is how many rainy hours we caught. <b>Precision</b> is how often a “rain” forecast was right. The <b>Brier score</b> checks the percentage itself: 0 is perfect.</p>
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">Model</th><th scope="col">Data</th><th scope="col">Brier</th><th scope="col">ROC AUC</th><th scope="col">F1</th><th scope="col">Recall</th><th scope="col">Precision</th><th scope="col">Accuracy</th><th scope="col">Rain if chance ≥</th></tr></thead>
          <tbody>{rain.map((row) => <tr key={row.model + row.split} className={row.model === rainChosen ? "chosen-row" : undefined}>
            <th scope="row">{modelNames[row.model]?.[0] ?? row.model}{row.model === rainChosen && <small> chosen</small>}</th>
            <td>{row.split === "test" ? "Test" : "Validation"}</td>
            <td>{round(row.brier, 3)}</td><td>{round(row.roc_auc, 3)}</td><td>{round(row.f1, 3)}</td><td>{round(row.recall, 3)}</td>
            <td>{round(row.precision, 3)}</td><td>{round(row.accuracy, 3)}</td><td>{row.threshold === null ? "—" : Math.round(row.threshold * 100) + "%"}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="quiet">Only about 8 of every 100 hours have rain, so accuracy alone is misleading: always saying “no rain” would already be right most of the time.</p>
      </section>

      <section id="registry" className="surface research-section">
        <h2>Training history</h2>
        <p>Each time the models are retrained, a new model only replaces the saved one if it does better on validation data.</p>
        <ol className="history-list">
          {runs.map((run) => <li key={run.date + run.action}>
            <b>{dateFormat.format(Date.parse(run.date + "+05:00"))}</b>
            <span>{(registryWords[run.action] ?? ((n: number) => `${n} models: ${run.action.replaceAll("_", " ")}.`))(run.count)}</span>
          </li>)}
        </ol>
      </section>
    </>
  );
}
