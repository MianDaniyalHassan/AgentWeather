"""Save, load and run trained models. Shared by train.py and the Forecast Agent.

A saved model is a folder with manifest.json plus its artifacts:
    naive    manifest only (forecast = current value)
    sklearn  manifest + model.joblib
    lstm     manifest + lstm.pt + lstm_meta.json

predict(folder, df) takes the feature table sorted by time and
returns a Series indexed by `time`. Rain returns a probability, wind direction
returns degrees. LSTM rows without a full 24h window are simply absent.
"""
import json
import shutil
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ingestion.features import TARGET_SRC
from training import data

TARGETS = [
    "target_aqi", "target_temp", "target_precip", "target_humidity",
    "target_uv", "target_wind_speed", "target_wind_dir", "target_rain",
]

CLIP = {
    "target_precip": (0, None),
    "target_humidity": (0, 100),
    "target_uv": (0, None),
    "target_wind_speed": (0, None),
    "target_rain": (0, 1),
}


def save(folder, manifest, estimator=None):
    d = Path(folder)
    d.mkdir(parents=True, exist_ok=True)
    if estimator is not None:
        joblib.dump(estimator, d / "model.joblib")
    (d / "manifest.json").write_text(json.dumps(manifest, indent=2))


def manifest(folder):
    return json.loads((Path(folder) / "manifest.json").read_text())


def load_lstm(folder):
    import torch

    from training.lstm import Net

    folder = Path(folder)
    meta = json.loads((folder / "lstm_meta.json").read_text())
    net = Net(len(meta["features"]))
    net.load_state_dict(torch.load(folder / "lstm.pt", map_location="cpu"))
    return net.eval(), meta


def lstm_windows(df, meta):
    features = meta["features"]
    mu = pd.Series(meta["x_mean"], index=features)
    sd = pd.Series(meta["x_std"], index=features)
    values = ((df[features] - mu) / sd).to_numpy(dtype=np.float32, na_value=np.nan)
    return data.hourly_windows(values, df["time"], meta["seq"])


def lstm_predictions(net, windows, meta, target):
    import torch

    with torch.no_grad():
        out = torch.cat(
            [net(torch.from_numpy(np.ascontiguousarray(windows[i : i + 2048])))
             for i in range(0, len(windows), 2048)]
        ).numpy()
    if target == "target_rain":
        return 1 / (1 + np.exp(-out[:, -1]))
    raw = out[:, :-1] * np.array(meta["y_std"]) + np.array(meta["y_mean"])
    reg = meta["reg_targets"]
    if target == "target_wind_dir":
        return data.xy_to_wind_dir(raw[:, len(reg) : len(reg) + 2])
    return raw[:, reg.index(target)]


def predict(folder, df):
    d = Path(folder)
    m = manifest(d)
    tgt, kind = m["target"], m["kind"]
    t = df["time"]

    if kind == "naive":
        return pd.Series(df[TARGET_SRC[tgt]].values, index=t)

    if kind == "sklearn":
        est = joblib.load(d / "model.joblib")
        X = df[m["features"]]
        if tgt == "target_rain":
            out = est.predict_proba(X)[:, 1]
        elif tgt == "target_wind_dir":
            out = data.xy_to_wind_dir(est.predict(X))
        else:
            out = est.predict(X)
        return pd.Series(out, index=t)

    if kind == "lstm":
        net, meta = load_lstm(d)
        W, ends = lstm_windows(df, meta)
        if not len(ends):
            return pd.Series(dtype=float, index=t.iloc[ends])
        return pd.Series(lstm_predictions(net, W, meta, tgt), index=t.iloc[ends])

    raise ValueError(f"unknown model kind: {kind}")


def check_folder(folder):
    d = Path(folder)
    kind = manifest(d)["kind"]
    if kind == "sklearn":
        joblib.load(d / "model.joblib")
    elif kind == "lstm":
        import torch

        torch.load(d / "lstm.pt")
        json.loads((d / "lstm_meta.json").read_text())


def load_registry_models(project, tries=3):
    mr = project.get_model_registry()
    folders = {}
    versions = {}
    for tgt in TARGETS:
        name = "best_" + tgt.removeprefix("target_")
        model = max(mr.get_models(name), key=lambda m: m.version)
        for attempt in range(1, tries + 1):
            folder = model.download()
            try:
                check_folder(folder)
                break
            except Exception as e:
                print(f"{name} v{model.version} download unusable ({type(e).__name__}), attempt {attempt}/{tries}")
                parent = Path(folder).parent
                shutil.rmtree(parent if parent.name == str(model.version) else folder, ignore_errors=True)
                if attempt == tries:
                    raise
        folders[tgt] = folder
        versions[tgt] = int(model.version)
    return folders, versions


def forecast(folders, df):
    df = df.sort_values("time").reset_index(drop=True)
    if df.empty:
        raise ValueError("No feature rows available for forecasting")
    last = df["time"].iloc[-1]
    out = {}
    for tgt, folder in folders.items():
        values = predict(folder, df)
        if last not in values.index:
            raise ValueError(f"No {tgt} forecast for {last}: incomplete hourly input window")
        v = float(values.loc[last])
        lo, hi = CLIP.get(tgt, (None, None))
        if lo is not None:
            v = max(v, lo)
        if hi is not None:
            v = min(v, hi)
        out[tgt] = v
    thr = manifest(folders["target_rain"])["rain_threshold"]
    return {
        "origin_time": last,
        "target_time": last + pd.Timedelta(hours=24),
        "forecast": out,
        "rain_expected": out["target_rain"] >= thr,
    }
