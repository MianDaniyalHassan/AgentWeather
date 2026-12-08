"""Persist the state a completed hourly graph passes to the next run."""

import json

import pandas as pd

from config import CITY
from ingestion.store import AGENT_STATE_GROUP, get_agent_state_group, insert_retry

RUN_FIELDS = ("alerts", "alert_text", "alert_provider", "new_alert", "drift", "drift_action")


def load_state(fs):
    group = fs.get_feature_group(AGENT_STATE_GROUP, version=1)
    if group is None:
        return {}
    rows = group.read()
    if rows.empty:
        return {}
    city_rows = rows[rows["city"] == CITY]
    if city_rows.empty:
        return {}

    row = city_rows.sort_values(["ingested_at", "time"], kind="stable").iloc[-1]
    state = json.loads(row["snapshot"])
    forecast = state["forecast"]
    for field in ("origin_time", "target_time"):
        forecast[field] = pd.Timestamp(forecast[field])
    if "last_report" in state:
        state["last_report"]["origin_time"] = pd.Timestamp(state["last_report"]["origin_time"])
    return state


def save_state(fs, result):
    forecast = result["forecast"]
    origin = forecast["origin_time"]
    snapshot = {field: result[field] for field in RUN_FIELDS if field in result}
    snapshot["forecast"] = {
        **forecast,
        "origin_time": origin.isoformat(),
        "target_time": forecast["target_time"].isoformat(),
    }

    last_report = result.get("previous", {}).get("last_report")
    if "report" in result:
        last_report = {"origin_time": origin, "text": result["report"], "provider": result["report_provider"]}
    if last_report:
        snapshot["last_report"] = {**last_report, "origin_time": last_report["origin_time"].isoformat()}

    row = pd.DataFrame([{"city": CITY, "time": origin, "snapshot": json.dumps(snapshot, allow_nan=False)}])
    insert_retry(get_agent_state_group(fs), row)
