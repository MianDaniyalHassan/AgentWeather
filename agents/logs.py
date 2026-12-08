import time
import uuid
from pathlib import Path

import pandas as pd

from ingestion.aqicn import local_hour
from ingestion.store import (
    get_agent_calls_group,
    get_alerts_group,
    get_drift_group,
    get_feature_store,
    get_ledger_group,
    get_reports_group,
    insert_retry,
)
from training import predict

PENDING_CALLS = Path(__file__).resolve().parents[1] / "training" / "results" / "pending_agent_calls"


def ledger_frame(result, folders, versions):
    rows = []
    for tgt, value in result["forecast"].items():
        folder = folders[tgt]
        rows.append(
            {
                "time": result["origin_time"],
                "target_time": result["target_time"],
                "metric": tgt.removeprefix("target_"),
                "forecast": float(value),
                "model": predict.manifest(folder)["model"],
                "model_version": versions[tgt],
            }
        )
    return pd.DataFrame(rows)


def write_ledger(result, folders, versions):
    df = ledger_frame(result, folders, versions)
    insert_retry(get_ledger_group(get_feature_store()), df)
    return df


def write_drift(rows):
    if not rows:
        return
    df = pd.DataFrame(rows)
    df["time"] = pd.Timestamp(local_hour())
    insert_retry(get_drift_group(get_feature_store()), df)


def write_alerts(origin, alerts, text, provider):
    df = pd.DataFrame(alerts).assign(
        time=origin,
        public=text["public"],
        sensitive=text["sensitive"],
        workers=text["workers"],
        provider=provider,
    )
    insert_retry(get_alerts_group(get_feature_store()), df)


def write_report(origin, text, provider):
    df = pd.DataFrame([{"time": origin, "report": text, "provider": provider}])
    insert_retry(get_reports_group(get_feature_store()), df)


class CallLog:
    def __init__(self):
        self.rows = []

    def call(self, agent, provider, prompt, fn, *, validate=None):
        t0 = time.perf_counter()
        raw, response, status, error = None, None, "ok", ""
        try:
            raw = fn()
            response = raw if validate is None else validate(raw)
        except Exception as e:
            status, error = "failed", str(e)
        self.rows.append(
            {
                "call_id": uuid.uuid4().hex,
                "time": pd.Timestamp(local_hour()),
                "agent": agent,
                "provider": provider,
                "prompt": prompt,
                "response": "" if raw is None else str(raw),
                "latency_ms": int((time.perf_counter() - t0) * 1000),
                "status": status,
                "error": error,
            }
        )
        return response

    def flush(self):
        """Keep call IDs on disk until Hopsworks confirms the batch."""
        if self.rows:
            PENDING_CALLS.mkdir(parents=True, exist_ok=True)
            batch = PENDING_CALLS / f"{uuid.uuid4().hex}.parquet"
            temp = batch.with_suffix(".tmp")
            pd.DataFrame(self.rows).to_parquet(temp, index=False)
            temp.replace(batch)
            self.rows.clear()

        pending = sorted(PENDING_CALLS.glob("*.parquet"))
        if not pending:
            return
        df = pd.concat([pd.read_parquet(path) for path in pending], ignore_index=True)
        insert_retry(get_agent_calls_group(get_feature_store()), df)
        for path in pending:
            path.unlink(missing_ok=True)
