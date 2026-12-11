"use client";

import { formatMetric, formatTime, metrics, recent } from "../data";
import { useFeeds } from "../feeds";

export default function Status() {
  const { inputs, forecast, now } = useFeeds();
  const latest = inputs.data?.history.at(-1);
  const run = forecast.data;
  const isFresh = run && forecast.status === "available" && recent(run.origin_time, now);
  const guidance = run?.alert_guidance;
  const audiences = [
    ["public", "General public"], ["sensitive", "Sensitive groups"], ["workers", "Outdoor workers"],
  ] as const;

  return (
    <>
      <div className="page-heading"><h1>System status</h1><p>Feed freshness and the latest published agent results.</p></div>
      <div className="feed-grid">
        <section className="surface"><h2>Hourly Open-Meteo inputs</h2>
          <p>{latest ? (inputs.status === "available" && recent(latest.time, now) ? "Latest inputs · " : "Last available inputs · ") + formatTime(latest.time)
            : inputs.status === "loading" ? "Checking feed…" : "Inputs unavailable."}</p></section>
        <section className="surface"><h2>Model forecast</h2>
          <p>{run ? (isFresh ? "Latest forecast · " : "Archived forecast · ") + formatTime(run.origin_time)
            : forecast.status === "loading" ? "Checking feed…" : "Waiting for a published agent run."}</p></section>
      </div>
      <div className="status-grid">
        <section id="alerts" className="surface"><h2>Forecast alerts</h2>
          {!run ? <p>Alerts will appear after an agent run is published.</p> : <>
            <p>Valid {formatTime(run.target_time)} · {isFresh ? "Latest forecast" : "Archived forecast"}</p>
            {run.alerts.length ? <>
              <ul className="alert-list">{run.alerts.map((alert, index) => <li key={alert.metric + index}>
                <strong>{metrics[alert.metric].label} · {alert.level}</strong>
                <span>Forecast {formatMetric(alert.metric, alert.forecast_value)} · Threshold {alert.direction === "below" ? "≤" : "≥"} {formatMetric(alert.metric, alert.threshold)}</span>
              </li>)}</ul>
              {audiences.map(([id, label]) => guidance?.[id] && <details className="data-details" key={id}><summary>{label}</summary><p>{guidance[id]}</p></details>)}
            </> : <p>No thresholds crossed in this forecast.</p>}
          </>}
        </section>
        <section className="surface"><h2>Agent activity</h2>
          {run?.report_provider && <p>Weather report · {run.report_provider === "template" ? "Built-in template" : run.report_provider}</p>}
          {run?.failed_llm_calls.length ? <div className="table-wrap"><table>
            <thead><tr><th scope="col">Time (PKT)</th><th scope="col">Agent</th><th scope="col">Provider</th><th scope="col">Latency</th><th scope="col">Failure</th><th scope="col">Fallback</th></tr></thead>
            <tbody>{run.failed_llm_calls.map((call, index) => <tr key={index}><td>{formatTime(call.time)}</td><td>{call.agent}</td>
              <td>{call.provider}</td><td>{call.latency_ms} ms</td><td>{call.failure}</td><td>{call.fallback || "—"}</td></tr>)}</tbody>
          </table></div> : <p>{run ? "No failed LLM calls published for this run." : "Activity will appear after an agent run is published."}</p>}
        </section>
        <section className="surface drift"><h2>Drift checks</h2>
          {run?.drift_action && <p>Run status · {run.drift_action.replaceAll("_", " ")}</p>}
          {run?.drift_events.length ? <div className="table-wrap"><table>
            <thead><tr><th scope="col">Time (PKT)</th><th scope="col">Metric</th><th scope="col">Check</th>
              <th scope="col">Score</th><th scope="col">Threshold</th><th scope="col">Action</th></tr></thead>
            <tbody>{run.drift_events.map((row, index) => <tr key={index}><td>{formatTime(row.time)}</td><td>{row.metric}</td>
              <td>{row.kind}</td><td>{row.score.toFixed(3)}</td><td>{row.threshold.toFixed(3)}</td><td>{row.action}</td></tr>)}</tbody>
          </table></div> : <p>{run ? "No drift scores published for this run." : "Drift scores will appear after an agent run is published."}</p>}
        </section>
      </div>
    </>
  );
}
