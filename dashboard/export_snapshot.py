"""Refresh the dashboard fixture from local artifacts, with no cloud calls."""

import json
from pathlib import Path

import pandas as pd
import torch

from agents import drift, graph, rules
from config import CITY, TIMEZONE
from ingestion.features import TARGET_SRC
from training import data, predict

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "training" / "models" / "best"
SNAPSHOT = ROOT / "dashboard" / "offline_snapshot.json"


def simulated_activity(origin):
    calls = [
        (9, "Weather report", "openai/gpt-oss-120b", 30_000, "Provider request timed out", "Secondary model"),
        (6, "Hazard alert", "openai/gpt-oss-120b", 814, "Alert JSON missed an audience field", "Secondary model"),
        (2, "Weather report", "openai/gpt-oss-120b", 632, "Empty response", "Tried secondary model"),
        (2, "Weather report", "openai/gpt-oss-20b", 701, "Provider rate limit", "Built-in template"),
    ]
    failures = [
        {"time": (origin - pd.Timedelta(hours=hours)).isoformat(), "agent": agent,
         "provider": provider, "latency_ms": latency, "failure": failure, "fallback": fallback}
        for hours, agent, provider, latency, failure, fallback in calls
    ]
    series = [
        ("AQI", "Model error ratio", drift.RATIO["default"], [0.91, 1.03, 1.09, 1.16, 1.21, 1.37, 1.57, 1.46]),
        ("AQI", "Data PSI", drift.PSI_THRESHOLD, [0.22, 0.31, 0.28, 0.42, 0.51, 0.57, 0.68, 0.81]),
        ("Temperature", "Model error ratio", drift.RATIO["default"], [0.89, 0.94, 0.88, 0.98, 1.09, 1.13, 1.18, 1.10]),
        ("Rain probability", "Model error ratio", drift.RATIO["rain"], [1.27, 1.33, 1.49, 1.37, 1.62, 1.57, 1.71, 1.84]),
    ]
    drift_events = []
    for metric, kind, threshold, scores in series:
        for hours, score in zip(range(21, -1, -3), scores):
            above = score >= threshold
            action = "Within threshold"
            if above:
                action = "Watch" if kind == "Data PSI" else "Retraining suggested"
            drift_events.append({
                "time": (origin - pd.Timedelta(hours=hours)).isoformat(), "metric": metric,
                "kind": kind, "score": score, "threshold": threshold, "action": action,
            })
    return failures, drift_events


def main():
    torch.set_num_threads(1)
    if not data.CACHE.is_file():
        raise FileNotFoundError(f"An offline feature cache is required: {data.CACHE}")
    features = pd.read_parquet(data.CACHE).sort_values("time").tail(48)
    folders = {target: MODELS / target for target in predict.TARGETS}
    forecast = predict.forecast(folders, features)
    origin = forecast["origin_time"]
    alerts = rules.evaluate(forecast, predict.manifest(folders["target_rain"])["rain_threshold"])
    failures, drift_events = simulated_activity(origin)
    readings = features[["time", *TARGET_SRC.values()]].rename(
        columns={feature: target.removeprefix("target_") for target, feature in TARGET_SRC.items()}
    )
    snapshot = {
        "city": CITY, "timezone": TIMEZONE,
        "origin_time": origin.isoformat(), "target_time": forecast["target_time"].isoformat(),
        "forecast": {target.removeprefix("target_"): value for target, value in forecast["forecast"].items()},
        "report": graph.report_template(forecast, alerts),
        "alerts": alerts, "alert_guidance": graph.alert_template(alerts) if alerts else {},
        "history": json.loads(readings.to_json(orient="records", date_format="iso")),
        "failed_llm_calls": failures, "drift_events": drift_events,
    }
    SNAPSHOT.write_text(json.dumps(snapshot, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Wrote {SNAPSHOT} from {CITY} forecast origin {origin}")


if __name__ == "__main__":
    main()
