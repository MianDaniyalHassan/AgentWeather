"""Explain the saved local models offline with ``python -m training.explain``."""

import hashlib
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import joblib
import numpy as np
import pandas as pd

from config import TIMEZONE
from training import data, metrics, predict

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "training" / "models" / "best"
OUT = ROOT / "notebooks" / "figures" / "explainability"
SEED = 42
REPEATS = 3
MODEL_LABELS = {"ridge": "Ridge", "random_forest": "Random Forest", "lstm": "LSTM"}
LABELS = {
    "target_aqi": ("Air quality", "AQI points"), "target_temp": ("Temperature", "°C"),
    "target_precip": ("Precipitation", "mm"), "target_humidity": ("Humidity", "percentage points"),
    "target_uv": ("UV index", "UV index units"), "target_wind_speed": ("Wind speed", "km/h"),
    "target_wind_dir": ("Wind direction", "degrees"), "target_rain": ("Rain probability", "probability (0–1)"),
}


def sha256(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def explain_tree(folder, features):
    import shap

    model = joblib.load(folder / "model.joblib")
    explain = shap.TreeExplainer(model, feature_perturbation="tree_path_dependent")
    values = explain.shap_values(features)
    reconstructed = explain.expected_value + values.sum(axis=1)
    expected = model.predict(features)
    np.testing.assert_allclose(reconstructed, expected, atol=1e-5)
    return np.abs(values).mean(axis=0), float(np.max(np.abs(reconstructed - expected)))


def explain_ridge(folder, features):
    model = joblib.load(folder / "model.joblib")
    scaler = model.named_steps["standardscaler"]
    ridge = model.named_steps["ridge"]
    coef = ridge.coef_
    reconstructed = scaler.transform(features) @ coef + ridge.intercept_
    expected = model.predict(features)
    np.testing.assert_allclose(reconstructed, expected, atol=1e-8)
    return coef, float(np.max(np.abs(reconstructed - expected)))


def explain_lstm(folder, frame, test, size, target, rng):
    net, meta = predict.load_lstm(folder)
    windows, ends = predict.lstm_windows(frame, meta)
    times = frame["time"].iloc[ends]
    eligible = np.flatnonzero(times.isin(test["time"]).to_numpy())
    if len(eligible) < 2:
        raise ValueError(f"{target} needs at least two complete test windows")

    sample = rng.choice(eligible, min(size, len(eligible)), replace=False)
    values = windows[sample]
    baseline = predict.lstm_predictions(net, values, meta, target)
    permutations = [rng.permutation(len(values)) for _ in range(REPEATS)]
    importance = []
    for i in range(values.shape[2]):
        changed = values.copy()
        effects = []
        for order in permutations:
            changed[:, :, i] = values[order, :, i]
            perturbed = predict.lstm_predictions(net, changed, meta, target)
            delta = metrics.ang_diff(perturbed, baseline) if target == "target_wind_dir" else perturbed - baseline
            effects.append(np.abs(delta).mean())
        importance.append(np.mean(effects))
    return meta["features"], np.array(importance), len(sample)


def plot_explanations(rows, path):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, axes = plt.subplots(4, 2, figsize=(13, 16), constrained_layout=True)
    for target, ax in zip(predict.TARGETS, axes.flat):
        top = rows[rows["target"] == target].nlargest(7, "importance").iloc[::-1]
        method = top["method"].iloc[0]
        title, unit = LABELS[target]
        if method == "ridge_standardized_coefficient":
            effects = top["signed_effect"]
            colors = ["#a83845" if value < 0 else "#226c70" for value in effects]
            ax.set_xlabel(f"Signed change per training SD ({unit})")
        else:
            effects = top["importance"]
            colors = "#315f9d" if method == "tree_shap" else "#655498"
            ax.set_xlabel(f"Mean |SHAP| ({unit})" if method == "tree_shap" else f"Mean absolute change ({unit})")
        ax.barh(top["feature"], effects, color=colors)
        ax.axvline(0, color="#8a9198", lw=0.8)
        ax.set_title(f"{title} · {MODEL_LABELS[top['model'].iloc[0]]}", loc="left")
        ax.tick_params(axis="y", labelsize=8)
        ax.spines[["top", "right"]].set_visible(False)
    fig.suptitle("AgentWeather saved local model explanations", fontsize=19, fontweight="bold")
    fig.savefig(path, dpi=160, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def generate(output=OUT, samples=256):
    import torch

    if not data.CACHE.is_file():
        raise FileNotFoundError(f"Offline feature cache required: {data.CACHE}")
    torch.set_num_threads(1)
    frame = pd.read_parquet(data.CACHE)
    _, _, test = data.split(frame)
    rng = np.random.default_rng(SEED)
    sampled = test.sample(n=min(samples, len(test)), random_state=SEED)
    rows, provenance = [], []

    for target in predict.TARGETS:
        folder = MODELS / target
        meta = predict.manifest(folder)
        features, model = meta["features"], meta["model"]
        signed = residual = None
        n = len(sampled)
        if model == "ridge":
            method = "ridge_standardized_coefficient"
            signed, residual = explain_ridge(folder, sampled[features])
            importance = np.abs(signed)
            files = ("manifest.json", "model.joblib")
        elif model == "random_forest" and target == "target_uv":
            method = "tree_shap"
            importance, residual = explain_tree(folder, sampled[features])
            files = ("manifest.json", "model.joblib")
        elif meta["kind"] == "lstm":
            method = "lstm_window_permutation"
            features, importance, n = explain_lstm(folder, frame, test, samples, target, rng)
            files = ("manifest.json", "lstm.pt", "lstm_meta.json")
        else:
            raise ValueError(f"No explanation defined for saved model {model} on {target}")

        if len(features) != len(importance) or not np.isfinite(importance).all():
            raise ValueError(f"Invalid feature attribution for {target}")
        rows.append(pd.DataFrame({
            "target": target, "model": model, "method": method, "feature": features,
            "importance": importance, "signed_effect": np.nan if signed is None else signed,
            "output_unit": LABELS[target][1],
        }))
        provenance.append({
            "target": target, "model": model, "method": method,
            "local_packaged_at": datetime.fromtimestamp(meta["trained_at"], ZoneInfo(TIMEZONE)).isoformat(),
            "hopsworks_registry_version": meta.get("model_version"),
            "artifact_folder": folder.relative_to(ROOT).as_posix(),
            "artifact_sha256": {name: sha256(folder / name) for name in files},
            "sampled_test_origins": n, "max_reconstruction_error": residual,
        })
        print(f"Explained {target}: {model}, {method}", flush=True)

    output.mkdir(parents=True, exist_ok=True)
    explanations = pd.concat(rows, ignore_index=True).sort_values(["target", "importance"], ascending=[True, False])
    explanations.to_csv(output / "feature_importance.csv", index=False)
    metadata = {
        "feature_cache": data.CACHE.relative_to(ROOT).as_posix(), "feature_cache_sha256": sha256(data.CACHE),
        "cached_rows": len(frame), "test_rows": len(test),
        "test_start_lahore": test["time"].min().isoformat(), "test_end_lahore": test["time"].max().isoformat(),
        "seed": SEED, "permutation_repeats": REPEATS, "models": provenance,
    }
    (output / "model_provenance.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    plot_explanations(explanations, output / "feature_importance.png")
    print(f"Wrote explanations and model provenance to {output}")


if __name__ == "__main__":
    generate()
