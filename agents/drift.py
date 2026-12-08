"""Drift Agent (brief section 6): runs hourly after the Forecast and Alert agents.

Data drift   PSI of the last 14 days of each monitored feature against the
             training split, using the calendar months the live window falls in.
             Precipitation is excluded: most hours are dry, so its quantile bins
             collapse and PSI cannot move. Rain is covered by model drift.
Model drift  recent forecast error (ledger vs actuals) normalized by the
             validation error of the version that made each forecast.

Drift is confirmed when a model metric crosses its threshold, or when at least
PSI_MIN_GROUPS groups of related features cross the PSI threshold (AQI, PM10 and
PM2.5 move together, so they count once). Then the agent alerts the team and
dispatches the training workflow, at most once per COOLDOWN_H.
Every check is one row in drift_log.

    python -m agents.drift --backtest   # false-positive rate on history
    python -m agents.drift --control    # does an injected shift actually fire?
"""
import argparse
import json
import os
from pathlib import Path

import numpy as np
import pandas as pd
import requests

from config import TIMEZONE
from ingestion.features import BASE
from training import metrics, reference

DATA_WINDOW_H = 24 * 14
MODEL_WINDOW_H = 24 * 7
MIN_ORIGINS = 48
PSI_THRESHOLD = 0.75
PSI_MIN_GROUPS = 3
GROUP = {
    "us_aqi": "air", "pm10": "air", "pm2_5": "air",
    "temperature_2m": "thermal", "relative_humidity_2m": "thermal", "uv_index": "thermal",
    "wind_speed_10m": "wind", "wind_direction_10m": "wind",
}
DATA_FEATURES = [c for c in BASE if c in GROUP]
CONTROL_FEATURES = ("temperature_2m", "us_aqi", "wind_speed_10m")
RATIO = {"default": 1.5, "precip": 2.0, "rain": 3.0}
COOLDOWN_H = 24
COOLDOWN_MARKERS = {"retrain_pending", "retrain_triggered"}
METRICS = ["aqi", "temp", "precip", "humidity", "uv", "wind_speed", "wind_dir", "rain"]
WORKFLOW = "train.yml"


def check(metric, drift_type, score, threshold):
    return {
        "metric": metric,
        "drift_type": drift_type,
        "score": float(score),
        "threshold": float(threshold),
        "action": "none",
    }


def latest(df, keys):
    for col in ("ingested_at", "time"):
        if col in df.columns:
            df = df.sort_values(col)
            break
    return df.drop_duplicates(keys, keep="last")


def data_drift(history, ref):
    ref = latest(ref, ["feature", "month"])
    live = history.tail(DATA_WINDOW_H)
    share = live["time"].dt.month.value_counts(normalize=True)
    rows = []
    for col in DATA_FEATURES:
        r = ref[ref["feature"] == col].set_index("month")
        months = [m for m in share.index if m in r.index]
        if not months:
            continue
        w = np.array([share[m] for m in months])
        w = w / w.sum()
        edges = np.array(json.loads(r.loc[months[0], "edges"]))
        ref_p = sum(wi * np.array(json.loads(r.loc[m, "props"])) for wi, m in zip(w, months))
        live_p = reference.proportions(live[col].dropna(), edges)
        rows.append(check(col, "data", reference.psi(ref_p, live_p), PSI_THRESHOLD))
    return rows


def model_drift(history, ledger, val_err):
    if "model_version" not in ledger:
        print("model drift skipped: the ledger has no model versions")
        return []
    ledger = latest(ledger, ["time", "metric"])
    history = latest(history, ["time"])
    since = history["time"].max() - pd.Timedelta(hours=MODEL_WINDOW_H)
    led = ledger[ledger["time"] > since]
    rows, short = [], []
    for m, forecasts in led.groupby("metric"):
        col = f"target_{m}"
        if m not in METRICS or col not in history:
            continue
        d = forecasts.merge(history[["time", col]], on="time")
        versions = pd.to_numeric(d["model_version"], errors="coerce")
        baseline = versions.map(val_err.get(m, {})).to_numpy(dtype=float, na_value=np.nan)
        y = pd.to_numeric(d[col], errors="coerce").to_numpy(dtype=float, na_value=np.nan)
        p = pd.to_numeric(d["forecast"], errors="coerce").to_numpy(dtype=float, na_value=np.nan)
        valid = np.isfinite(y) & np.isfinite(p) & np.isfinite(baseline) & (baseline >= 0)
        if m == "rain":
            valid &= np.isin(y, [0, 1]) & (p >= 0) & (p <= 1)
        count = int(valid.sum())
        if count < MIN_ORIGINS:
            short.append(f"{m}:{count}")
            continue
        y, p, baseline = y[valid], p[valid], np.maximum(baseline[valid], 1e-9)
        error = metrics.ang_diff(p, y) if m == "wind_dir" else p - y
        if m == "rain":
            ratio = np.mean(np.square(error) / baseline)
        else:
            ratio = np.sqrt(np.mean(np.square(error / baseline)))
        rows.append(check(m, "model", ratio, RATIO.get(m, RATIO["default"])))
    if short:
        print(f"model drift needs {MIN_ORIGINS} forecasts with actuals and version baselines ({', '.join(short)})")
    return rows


def validation_errors(project):
    """Read the validation errors by target and registered version."""
    mr = project.get_model_registry()
    out = {}
    for m in METRICS:
        try:
            models = mr.get_models(f"best_{m}")
            if not isinstance(models, list):
                raise TypeError("Expected a list of model versions from the registry")
        except Exception as e:
            print(f"model drift could not read {m} version baselines ({type(e).__name__})")
            continue
        key = "val_brier" if m == "rain" else "val_rmse"
        baselines = {}
        for model in models:
            try:
                version = int(model.version)
                error = float(model.training_metrics[key])
            except (AttributeError, KeyError, TypeError, ValueError):
                continue
            if np.isfinite(error) and error >= 0:
                baselines[version] = error
        out[m] = baselines
    return out


def cooldown_status(fs, now):
    from ingestion.store import get_drift_group

    try:
        df = get_drift_group(fs).read()
        markers = df.loc[df["action"].isin(COOLDOWN_MARKERS), "time"]
        times = pd.to_datetime(markers).dt.tz_localize(None)
        if times.isna().any():
            raise ValueError("Retraining history has a missing timestamp")
    except Exception as e:
        print(f"retrain cooldown history unavailable ({type(e).__name__})")
        return "cooldown_unavailable"
    if times.gt(now - pd.Timedelta(hours=COOLDOWN_H)).any():
        return "cooldown"
    return None


def notify(text):
    print(f"DRIFT ALERT: {text}")
    url = os.getenv("ALERT_WEBHOOK_URL")
    if url:
        try:
            requests.post(url, json={"text": text, "content": text}, timeout=15)
        except Exception as e:
            print(f"webhook failed: {e}")


def dispatch(token):
    repo = os.getenv("GITHUB_REPOSITORY", "MianDaniyalHassan/AgentWeather")
    try:
        r = requests.post(
            f"https://api.github.com/repos/{repo}/actions/workflows/{WORKFLOW}/dispatches",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            json={"ref": os.getenv("GITHUB_REF_NAME", "main")},
            timeout=30,
        )
        r.raise_for_status()
        return "retrain_triggered"
    except Exception as e:
        print(f"dispatch failed: {e}")
        return "dispatch_failed"


def request_retraining(fs, now):
    from ingestion.store import get_drift_group, insert_retry

    token = os.getenv("GH_TOKEN")
    if not token:
        return "alert_only"

    marker = {**check("retraining", "control", 0, 0), "time": now, "action": "retrain_pending"}
    try:
        insert_retry(get_drift_group(fs), pd.DataFrame([marker]))
    except Exception as e:
        print(f"retrain cooldown marker could not be written ({type(e).__name__})")
        return "cooldown_unavailable"
    return dispatch(token)


def apply_actions(rows, fs, now):
    over = [r for r in rows if r["score"] >= r["threshold"]]
    data_over = [r for r in over if r["drift_type"] == "data"]
    confirmed = [r for r in over if r["drift_type"] == "model"]
    if len({GROUP[r["metric"]] for r in data_over}) >= PSI_MIN_GROUPS:
        confirmed += data_over
    else:
        for r in data_over:
            r["action"] = "watch"
    if not confirmed:
        return "none"
    action = cooldown_status(fs, now)
    if action is None:
        action = request_retraining(fs, now)
    if action in {"retrain_triggered", "dispatch_failed", "alert_only"}:
        notify("; ".join(
            f"{r['drift_type']} drift on {r['metric']}: {r['score']:.2f} (threshold {r['threshold']})"
            for r in confirmed
        ) + f". Action: {action}.")
    for r in confirmed:
        r["action"] = action
    return action


def run(history, project):
    from ingestion.store import get_ledger_group, get_reference_group

    fs = project.get_feature_store()
    rows = []
    try:
        rows += data_drift(history, get_reference_group(fs).read())
    except Exception as e:
        print(f"data drift skipped (run `python -m training.reference` first?): {e}")
    try:
        ledger = get_ledger_group(fs).read()
        ledger["time"] = pd.to_datetime(ledger["time"]).dt.tz_localize(None)
        rows += model_drift(history, ledger, validation_errors(project))
    except Exception as e:
        print(f"model drift skipped: {e}")
    now = pd.Timestamp.now(tz=TIMEZONE).tz_localize(None)
    return rows, apply_actions(rows, fs, now)


def windows(df, ref, step=24):
    out = []
    for end in range(DATA_WINDOW_H, len(df) + 1, step):
        win = df.iloc[end - DATA_WINDOW_H : end]
        out.append({"end": win["time"].iloc[-1], **{r["metric"]: r["score"] for r in data_drift(win, ref)}})
    return pd.DataFrame(out).set_index("end")


def groups_over(bt, thr):
    return sum((bt[[c for c in bt if GROUP[c] == g]] >= thr).any(axis=1) for g in set(GROUP.values()))


def fire_rate(bt, thr=None, groups=None):
    thr = PSI_THRESHOLD if thr is None else thr
    groups = PSI_MIN_GROUPS if groups is None else groups
    return float((groups_over(bt, thr) >= groups).mean())


def report(bt, label):
    thrs = [0.25, 0.5, 0.75, 1.0]
    print(f"\n=== {label}: {len(bt)} windows ===")
    print(f"share of windows over PSI {PSI_THRESHOLD}, per feature:")
    print((bt >= PSI_THRESHOLD).mean().round(3).to_string())
    table = {
        f"PSI >= {t}": {f">= {k} groups": f"{fire_rate(bt, t, k):.1%}" for k in (2, 3)}
        for t in thrs
    }
    print("\nshare of windows where drift would fire:")
    print(pd.DataFrame(table).to_string())


def backtest():
    from training import data

    train, val, test = data.split(data.load())
    live = windows(pd.concat([val, test]).reset_index(drop=True), reference.build(train))
    report(live, "validation + test windows vs training reference")
    year = train["time"].dt.year
    if (year == 2025).any():
        null = windows(train[year == 2025].reset_index(drop=True), reference.build(train[year == 2024]))
        report(null, "null test: 2025 windows vs 2024 reference")
    path = Path(__file__).resolve().parent.parent / "training" / "results" / "drift_backtest.csv"
    path.parent.mkdir(exist_ok=True)
    live.round(4).to_csv(path)
    print(f"\nwrote {path}")


def control(shifts=(0.0, 1.0, 1.5, 2.0), step=24):
    from training import data

    train, val, test = data.split(data.load())
    ref = reference.build(train)
    later = pd.concat([val, test]).reset_index(drop=True)
    sd = train[list(CONTROL_FEATURES)].std()
    rows = []
    for k in shifts:
        df = later.copy()
        for col in CONTROL_FEATURES:
            df[col] = df[col] + k * sd[col]
        bt = windows(df, ref, step)
        rows.append(
            {
                "shift_sd": k,
                "windows": len(bt),
                **{f"fires@{t}": f"{fire_rate(bt, t):.1%}" for t in (0.5, 0.75)},
                **{f"{c}>=0.75": f"{(bt[c] >= PSI_THRESHOLD).mean():.1%}" for c in CONTROL_FEATURES},
            }
        )
    pd.set_option("display.width", 220)
    print(f"shifted {', '.join(CONTROL_FEATURES)} by k training std; rule needs {PSI_MIN_GROUPS} groups")
    print(pd.DataFrame(rows).to_string(index=False))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--backtest", action="store_true")
    ap.add_argument("--control", action="store_true")
    a = ap.parse_args()
    if a.backtest:
        backtest()
    elif a.control:
        control()
    else:
        ap.print_help()
