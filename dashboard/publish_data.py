"""Build the small public datasets consumed by the Streamlit app."""

import json

from config import CITY, TIMEZONE
from ingestion.features import TARGET_SRC


def input_history(frame):
    readings = frame[["time", *TARGET_SRC.values()]].tail(48).rename(
        columns={column: target.removeprefix("target_") for target, column in TARGET_SRC.items()}
    )
    return json.loads(readings.to_json(orient="records", date_format="iso"))


def write_inputs(path, raw):
    if raw.empty:
        raise ValueError("No Open-Meteo hourly inputs to publish")
    path.write_text(json.dumps({
        "city": CITY,
        "timezone": TIMEZONE,
        "history": input_history(raw),
    }, allow_nan=False), encoding="utf-8")


def write_forecast(path, result, calls):
    from agents.graph import report_template

    forecast = result["forecast"]
    origin = forecast["origin_time"]
    alerts = result["alerts"]
    payload = {
        "city": CITY,
        "timezone": TIMEZONE,
        "origin_time": origin.isoformat(),
        "target_time": forecast["target_time"].isoformat(),
        "forecast": {target.removeprefix("target_"): value for target, value in forecast["forecast"].items()},
        "report": result.get("report") or report_template(forecast, alerts),
        "report_provider": result.get("report_provider", "template"),
        "alerts": alerts,
        "alert_guidance": result.get("alert_text", {}),
        "alert_provider": result.get("alert_provider", "template"),
        "history": input_history(result["history"]),
        "failed_llm_calls": [
            {"time": row["time"].isoformat(), "agent": row["agent"], "provider": row["provider"],
             "latency_ms": row["latency_ms"], "failure": "Provider call or response validation failed",
             "fallback": result.get(f"{row['agent']}_provider", "")}
            for row in calls if row["status"] == "failed"
        ],
        "drift_events": [
            {"time": origin.isoformat(), "metric": row["metric"], "kind": row["drift_type"],
             "score": row["score"], "threshold": row["threshold"], "action": row["action"]}
            for row in result.get("drift", [])
        ],
        "drift_action": result.get("drift_action"),
    }
    path.write_text(json.dumps(payload, allow_nan=False), encoding="utf-8")
