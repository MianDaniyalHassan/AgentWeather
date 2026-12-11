"use client";

import {
  ArrowDown, Bot, Brain, CircleCheck, CircleHelp, CircleX, CloudSun, Database, ExternalLink, Globe,
  Hourglass, LoaderCircle, RefreshCw, type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatMetric, recent, timeValue, type Forecast } from "../data";
import { useFeeds } from "../feeds";
import { failureStreak, RateLimited, repo, runSteps, workflowRuns, type Run, type Step } from "../github";
import { ago, alertSentence, friendlyTime } from "../plain";

type Health = "ok" | "waiting" | "broken" | "running" | "unknown";
type Actions = {
  state: "loading" | "ready" | "limited" | "error";
  hourly: Run[]; agents: Run[]; train: Run[]; steps: Step[];
};

const healthIcon: Record<Health, LucideIcon> = {
  ok: CircleCheck, waiting: Hourglass, broken: CircleX, running: LoaderCircle, unknown: CircleHelp,
};
const healthWord: Record<Health, string> = {
  ok: "Working", waiting: "Waiting", broken: "Not working", running: "Running now", unknown: "Unknown",
};
const driftWords: Record<string, string> = {
  none: "Normal", watch: "Keeping an eye on it", retrain_triggered: "Retraining started",
  retrain_pending: "Retraining queued", alert_only: "Team alerted", dispatch_failed: "Could not start retraining",
  cooldown: "Retrained recently, waiting", cooldown_unavailable: "Could not check retraining",
};
const empty: Actions = { state: "loading", hourly: [], agents: [], train: [], steps: [] };
const refreshEvery = 10 * 60_000;

function useActions() {
  const [actions, setActions] = useState<Actions>(empty);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setActions((current) => ({ ...current, state: "loading" }));
    (async () => {
      const [hourly, agents, train] = await Promise.all([
        workflowRuns("hourly.yml", 100, signal), workflowRuns("agents.yml", 30, signal), workflowRuns("train.yml", 10, signal),
      ]);
      const lastDone = hourly.find((run) => run.status === "completed");
      const steps = lastDone ? await runSteps(lastDone.id, signal) : [];
      if (!signal.aborted) setActions({ state: "ready", hourly, agents, train, steps });
    })().catch((error: unknown) => {
      if (!signal.aborted) setActions((current) => ({ ...current, state: error instanceof RateLimited ? "limited" : "error" }));
    });
    const timer = window.setInterval(refresh, refreshEvery);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [tick, refresh]);

  return { actions, refresh };
}

export default function Pipeline() {
  const { inputs, forecast, archive, now } = useFeeds(true);
  const { actions, refresh } = useActions();
  const checked = actions.state === "ready";

  const latestInput = inputs.data?.history.at(-1);
  const inputsFresh = Boolean(latestInput && inputs.status === "available" && recent(latestInput.time, now));
  const published = forecast.data;
  const forecastFresh = Boolean(published && forecast.status === "available" && recent(published.origin_time, now));
  const shown = published ?? archive;

  // 1. Collect weather
  const collect: [Health, string] = inputsFresh
    ? ["ok", `New weather readings arrive every hour. The latest is from ${ago(timeValue(latestInput!.time), now)}.`]
    : latestInput ? ["broken", `No new weather readings since ${ago(timeValue(latestInput.time), now)}.`]
    : inputs.status === "loading" ? ["unknown", "Checking…"] : ["broken", "Weather readings are not available."];

  // 2. Save to Hopsworks (read from the hourly job's steps)
  const hourlyNow = actions.hourly[0];
  const hourlyDone = actions.hourly.find((run) => run.status === "completed");
  const ingestStep = actions.steps.find((step) => step.name.includes("ingestion.hourly"));
  const streak = failureStreak(actions.hourly);
  let store: [Health, string] = ["unknown", checked ? "No hourly runs found yet." : "Checking GitHub…"];
  if (hourlyNow && hourlyNow.status !== "completed") store = ["running", "Saving the newest readings right now."];
  else if (hourlyDone?.conclusion === "success") store = ["ok", `Hopsworks saved the newest readings ${ago(timeValue(hourlyDone.updated_at), now)}.`];
  else if (hourlyDone?.conclusion === "failure") {
    const since = streak.since ? ` It has failed ${streak.all ? "at least " : ""}${streak.count} times in a row, since ${friendlyTime(timeValue(streak.since))}.` : "";
    store = ingestStep?.conclusion === "failure" && inputsFresh
      ? ["broken", "Hopsworks is not accepting new data, so the readings can't be saved." + since]
      : ["broken", "The hourly job stopped with an error." + since];
  }

  // 3. Make the forecast (LangGraph agents)
  const agentsLast = actions.agents[0];
  let agents: [Health, string] = ["unknown", checked ? "No forecast runs found yet." : "Checking GitHub…"];
  if (agentsLast?.status !== "completed" && agentsLast) agents = ["running", "The forecast helpers are working right now."];
  else if (agentsLast?.conclusion === "success") agents = ["ok", `The forecast helpers last ran ${ago(timeValue(agentsLast.updated_at), now)}.`];
  else if (agentsLast?.conclusion === "skipped") agents = ["waiting", "Waiting. The forecast helpers only start after step 2 has saved the new readings."];
  else if (agentsLast) agents = ["broken", `The last forecast run stopped with an error ${ago(timeValue(agentsLast.updated_at), now)}.`];

  // 4. Show it on the website
  const site: [Health, string] = forecastFresh
    ? ["ok", `Showing a forecast made ${ago(timeValue(published!.origin_time), now)}.`]
    : shown ? ["waiting", `Showing the last forecast we have (made ${ago(timeValue(shown.origin_time), now)}) until a new one arrives.`]
    : forecast.status === "loading" ? ["unknown", "Checking…"] : ["waiting", "No forecast to show yet."];

  // Daily training
  const trainLast = actions.train.find((run) => run.status === "completed");
  const training: [Health, string] = !trainLast ? ["unknown", checked ? "No training runs found yet." : "Checking GitHub…"]
    : trainLast.conclusion === "success" ? ["ok", `Models were last checked and retrained ${ago(timeValue(trainLast.updated_at), now)}.`]
    : ["broken", `The last training run stopped with an error ${ago(timeValue(trainLast.updated_at), now)}.`];

  const steps = [
    { n: 1, title: "Collect the weather", icon: CloudSun, health: collect, what: "Every hour we download weather and air readings for Lahore from Open-Meteo.", link: hourlyNow?.html_url },
    { n: 2, title: "Save it in Hopsworks", icon: Database, health: store, what: "Hopsworks is an online store that keeps every hour of data and our trained models.", link: hourlyDone?.html_url },
    { n: 3, title: "Make the forecast", icon: Bot, health: agents, what: "Four AI helpers predict the next 24 hours, write warnings and a report, and check if anything changed.", link: agentsLast?.html_url },
    { n: 4, title: "Show it on this website", icon: Globe, health: site, what: "The newest forecast appears on the Overview page." },
  ];
  const firstBroken = steps.find((step) => step.health[0] === "broken");
  const waiting = steps.filter((step) => step.health[0] === "waiting").length;
  const trainingBroken = training[0] === "broken";
  const problems = Boolean(firstBroken || waiting || trainingBroken);

  return (
    <>
      <div className="page-heading pipeline-heading">
        <div>
          <h1>How AgentWeather works</h1>
          <p>Four steps run every hour. Green means working, orange means waiting, red means something is broken.</p>
        </div>
        <button type="button" className="refresh" onClick={refresh} disabled={actions.state === "loading"}>
          <RefreshCw size={16} aria-hidden="true" /> {actions.state === "loading" ? "Checking…" : "Check again"}
        </button>
      </div>

      {actions.state === "limited" && <p className="notice">GitHub only lets us check a few times an hour. Please try again in a few minutes.</p>}
      {actions.state === "error" && <p className="notice">We couldn’t reach GitHub to check the jobs. The other information below is still up to date.</p>}

      <div className={"summary-card " + (problems ? "attention" : "good")} role="status">
        {problems ? <CircleX size={22} aria-hidden="true" /> : <CircleCheck size={22} aria-hidden="true" />}
        <p>{firstBroken ? <><b>Step {firstBroken.n}, “{firstBroken.title}”, is not working.</b>{" "}
            {waiting ? "The steps after it are waiting for it. " : ""}The website keeps showing the last forecast in the meantime.</>
          : waiting ? <><b>Waiting for a new forecast.</b> The website keeps showing the last forecast in the meantime.</>
          : trainingBroken ? <><b>Hourly forecasts are working.</b> The daily training run needs attention.</>
          : <><b>Everything is working.</b> New forecasts arrive every hour.</>}</p>
      </div>

      <ol className="pipeline-steps">
        {steps.map((step, index) => <li key={step.n}>
          <StepCard {...step} />
          {index < steps.length - 1 && <ArrowDown className="step-arrow" size={22} aria-hidden="true" />}
        </li>)}
      </ol>

      <section className="surface training-card" aria-labelledby="training-title">
        <StepCard n={0} title="Learn from new data (once a day)" icon={Brain} health={training}
          what="Every night the models are trained again. A new model only replaces the old one if it is more accurate." link={trainLast?.html_url} headingId="training-title" />
      </section>

      <section className="surface" aria-labelledby="history-title">
        <h2 id="history-title">The last 24 hours of runs</h2>
        <p>Each square is one run. Hover or tap a square to see when it ran.</p>
        <RunStrip label="Collect and save (steps 1–2)" runs={actions.hourly} />
        <RunStrip label="Forecast (step 3)" runs={actions.agents} />
        <p className="legend"><i className="sq success" /> worked <i className="sq failure" /> failed <i className="sq skipped" /> skipped, waiting for step 2 <i className="sq running" /> running <i className="sq" /> cancelled or other</p>
        <p><a href={`https://github.com/${repo}/actions`}>See every run on GitHub <ExternalLink size={14} aria-hidden="true" /></a></p>
      </section>

      <ActivitySection run={published} fresh={forecastFresh} now={now} />
    </>
  );
}

function StepCard({ n, title, icon: Icon, health, what, link, headingId }: {
  n: number; title: string; icon: LucideIcon;
  health: [Health, string]; what: string; link?: string; headingId?: string;
}) {
  const [state, sentence] = health;
  const StateIcon = healthIcon[state];
  return (
    <div className={"step health-" + state}>
      <div className="step-icon"><Icon size={24} aria-hidden={true} /></div>
      <div className="step-body">
        <div className="step-top">
          <h2 id={headingId}>{n > 0 && <span className="step-number">Step {n}</span>}{title}</h2>
          <span className="health-badge"><StateIcon size={16} aria-hidden={true} /> {healthWord[state]}</span>
        </div>
        <p className="step-sentence">{sentence}</p>
        <p className="step-what">{what}</p>
        {link && <a className="step-link" href={link}>Open this run on GitHub <ExternalLink size={13} aria-hidden="true" /></a>}
      </div>
    </div>
  );
}

const runTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

function RunStrip({ label, runs }: { label: string; runs: Run[] }) {
  const last = runs.slice(0, 24).reverse();
  return (
    <div className="run-strip">
      <span>{label}</span>
      {last.length ? <ol aria-label={label}>
        {last.map((run) => {
          const kind = run.status !== "completed" ? "running" : run.conclusion ?? "unknown";
          const word = kind === "success" ? "worked" : kind === "failure" ? "failed" : kind === "skipped" ? "skipped" : kind;
          return <li key={run.id}><a className={"sq " + kind} href={run.html_url} title={`${runTime.format(Date.parse(run.created_at))} · ${word}`}>
            <span className="visually-hidden">Run {run.run_number}, {runTime.format(Date.parse(run.created_at))}, {word}</span></a></li>;
        })}
      </ol> : <em>No runs to show.</em>}
    </div>
  );
}

function ActivitySection({ run, fresh, now }: { run: Forecast | null; fresh: boolean; now: number }) {
  return (
    <section className="surface activity" aria-labelledby="activity-title">
      <h2 id="activity-title">What the AI helpers did last time</h2>
      {!run ? <p>Nothing to show yet. This fills in after the next forecast run.</p> : <>
        <p>From the run {friendlyTime(timeValue(run.origin_time))}{fresh ? "." : `, ${ago(timeValue(run.origin_time), now)}. A newer run hasn’t happened yet.`}</p>

        <h3 className="sub-heading">Warnings</h3>
        {run.alerts.length ? <ul className="alert-lines">{run.alerts.map((alert, index) => <li key={alert.metric + index} className={"level-" + alert.level}>
          <b>{alertSentence(alert.metric, alert.level, alert.direction)}</b>
          <span>Expected {formatMetric(alert.metric, alert.forecast_value)} · limit {alert.direction === "below" ? "≤" : "≥"} {formatMetric(alert.metric, alert.threshold)}</span>
        </li>)}</ul> : <p>No warnings. Nothing crossed a danger limit.</p>}
        <p>Warnings written by {writer(run.alert_provider)}. Weather report written by {writer(run.report_provider)}.</p>

        <h3 className="sub-heading">AI calls that failed</h3>
        {run.failed_llm_calls.length ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Time</th><th scope="col">Helper</th><th scope="col">AI model</th><th scope="col">Waited</th><th scope="col">What happened</th><th scope="col">Used instead</th></tr></thead>
          <tbody>{run.failed_llm_calls.map((call, index) => <tr key={index}><td>{friendlyTime(timeValue(call.time))}</td><td>{call.agent}</td>
            <td>{call.provider}</td><td>{(call.latency_ms / 1000).toFixed(1)} s</td><td>{call.failure}</td><td>{call.fallback || "—"}</td></tr>)}</tbody>
        </table></div> : <p>None. Every AI call worked.</p>}

        <h3 className="sub-heading">Has anything changed? (drift checks)</h3>
        <p className="quiet">We compare new data with the data the models learned from. A score above the limit means things have changed and the models may need retraining.</p>
        {run.drift_events.length ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">What</th><th scope="col">Check</th><th scope="col">Score</th><th scope="col">Limit</th><th scope="col">Result</th></tr></thead>
          <tbody>{run.drift_events.map((row, index) => <tr key={index} className={row.score >= row.threshold ? "over" : ""}>
            <td>{row.metric}</td><td>{row.kind === "data" ? "New data looks different" : row.kind === "model" ? "Forecast errors grew" : row.kind}</td>
            <td>{row.score.toFixed(3)}</td><td>{row.threshold.toFixed(3)}</td><td>{driftWords[row.action] ?? row.action}</td></tr>)}</tbody>
        </table></div> : <p>No drift checks in this run.</p>}
      </>}
    </section>
  );
}

function writer(provider?: string) {
  if (!provider) return "an unknown writer";
  return provider === "template" ? "the built-in template (AI was unavailable)" : "AI model " + provider;
}
