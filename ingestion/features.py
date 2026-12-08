import numpy as np
import pandas as pd

BASE = [
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "wind_speed_10m",
    "wind_direction_10m",
    "us_aqi",
    "pm10",
    "pm2_5",
    "uv_index",
]

TARGET_SRC = {
    "target_aqi": "us_aqi",
    "target_temp": "temperature_2m",
    "target_precip": "precipitation",
    "target_humidity": "relative_humidity_2m",
    "target_uv": "uv_index",
    "target_wind_speed": "wind_speed_10m",
    "target_wind_dir": "wind_direction_10m",
}

ROLL_COLS = [
    "us_aqi",
    "temperature_2m",
    "relative_humidity_2m",
    "wind_speed_10m",
    "precipitation",
]

RAIN_THRESHOLD_MM = 0.1
MAX_GAP_HOURS = 6


def _hourly_grid(df):
    return df.drop_duplicates("time", keep="last").set_index("time").sort_index().asfreq("h")


def impute(df):
    """Fill feature inputs on an hourly grid from the last available observation."""
    return _fill_inputs(_hourly_grid(df)).reset_index()


def _fill_inputs(df):
    df = df.copy()
    missing = df[BASE].isna()
    df[BASE] = df[BASE].ffill(limit=MAX_GAP_HOURS)
    df["n_imputed"] = (missing & df[BASE].notna()).sum(axis=1)
    return df


def build_features(observations):
    observed = _hourly_grid(observations)
    df = _fill_inputs(observed).reset_index()
    t = df["time"]
    df["hour"] = t.dt.hour
    df["day"] = t.dt.day
    df["month"] = t.dt.month
    df["dayofweek"] = t.dt.dayofweek

    rad = np.deg2rad(df["wind_direction_10m"])
    df["wind_dir_sin"] = np.sin(rad)
    df["wind_dir_cos"] = np.cos(rad)

    for col in ROLL_COLS:
        df[f"{col}_diff_1h"] = df[col].diff(1)
        df[f"{col}_diff_24h"] = df[col].diff(24)
        df[f"{col}_roll_6h"] = df[col].rolling(6).mean()
        df[f"{col}_roll_24h"] = df[col].rolling(24).mean()

    for tgt, src in TARGET_SRC.items():
        df[tgt] = observed[src].shift(-24).to_numpy()

    df["target_rain"] = np.where(
        df["target_precip"].isna(),
        np.nan,
        (df["target_precip"] >= RAIN_THRESHOLD_MM).astype(float),
    )
    return df


def feature_columns(df):
    return [c for c in df.columns if not c.startswith("target_")]
