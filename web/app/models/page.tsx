import type { Metadata } from "next";
import { modelNames } from "../models-info";
import { loadResults } from "../results";
import { Scoreboard } from "./scoreboard";
import { ModelStory } from "./story";

export const metadata: Metadata = { title: "Models" };

const meet = [
  ["naive", "Repeat yesterday", "Says tomorrow at 5 pm will be the same as today at 5 pm. Every real model has to beat this."],
  ["sarimax", "SARIMAX", "A statistical model that looks for patterns repeating over time, like the daily and seasonal cycles."],
  ["ridge", "Ridge", "A careful straight-line formula: each input gets a weight, and the weights are kept small so it doesn't overreact."],
  ["random_forest", "Random Forest", "Hundreds of small decision trees each make a guess, and the forest takes the average."],
  ["logistic", "Logistic regression", "Answers a yes-or-no question, here: will it rain? It gives a chance between 0% and 100%."],
  ["lstm", "LSTM", "A neural network that reads the last 24 hours in order, like reading a sentence, before it predicts."],
] as const;

function round(value: number | null, digits = 2) {
  return value === null ? "—" : value.toFixed(digits);
}

export default function Models() {
  const { targets, rain, rainChosen, registry } = loadResults();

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
        <a href="#meet">Meet the models</a><a href="#story">Five facts</a><a href="#scoreboard">Scoreboard</a><a href="#rain">All rain scores</a>
      </nav>

      <section id="meet" className="surface research-section">
        <h2>Meet the models</h2>
        <div className="meet-grid">
          {meet.map(([id, name, text]) => <article key={id} className={"meet-card family-" + modelNames[id][1].replace(" ", "-")}>
            <h3>{name}</h3><span className="family">{modelNames[id][1]}</span><p>{text}</p>
          </article>)}
        </div>
      </section>

      <section id="story" className="surface research-section">
        <h2>How well do our models forecast?</h2>
        <p>Five facts from the saved training results. Each model predicts 24 hours ahead and is scored on test data it never saw.</p>
        <ModelStory targets={targets} rain={rain} rainChosen={rainChosen} runs={runs} />
      </section>

      <section id="scoreboard" className="surface research-section">
        <h2>Scoreboard</h2>
        <p>Every model, every forecast. Switch between test and validation data, and between three ways of scoring.</p>
        <Scoreboard targets={targets} />
      </section>

      <section id="rain" className="surface research-section">
        <h2>All rain scores</h2>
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

    </>
  );
}
