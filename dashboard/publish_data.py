"""Build the small public datasets consumed by the Streamlit app."""

import json
import os

import requests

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


REPO = os.getenv("GITHUB_REPOSITORY", "MianDaniyalHassan/AgentWeather")
PUBLISHED_FORECAST = f"https://raw.githubusercontent.com/{REPO}/dashboard-forecast/latest.json"
KEEP_FORECASTS = 72  # three days of hourly runs


def forecast_entry(payload):
    """The part of a published forecast that the dashboard keeps as history."""
    return {
        "origin_time": payload["origin_time"],
        "target_time": payload["target_time"],
        "forecast": payload["forecast"],
        "alerts": [{"metric": a["metric"], "level": a["level"]} for a in payload.get("alerts", [])],
    }


def previous_forecasts(origin):
    """Earlier runs, read back from the currently published file.

    The history travels inside latest.json, so the dashboard still has the last
    forecasts when new runs stop (for example while Hopsworks rejects writes).
    """
    try:
        response = requests.get(PUBLISHED_FORECAST, timeout=20)
        if response.status_code == 404:
            return []
        response.raise_for_status()
        published = response.json()
        entries = published.get("previous_forecasts", []) + [forecast_entry(published)]
    except Exception as e:
        print(f"previous forecasts unavailable ({type(e).__name__}); starting a new history")
        return []
    by_origin = {e["origin_time"]: e for e in entries if e["origin_time"] < origin}
    return [by_origin[k] for k in sorted(by_origin)][-KEEP_FORECASTS:]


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
        "previous_forecasts": previous_forecasts(origin.isoformat()),
    }
    path.write_text(json.dumps(payload, allow_nan=False), encoding="utf-8")
