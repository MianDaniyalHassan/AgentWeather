"""Summary numbers for the dashboard's Research page ("Lahore's weather in six facts").

Reads the same hourly feature table as training and writes small summaries to
training/results/eda_stats.json. The website draws its charts and writes its
sentences from this file, so they stay correct when the data changes.

    python -m training.eda_stats              # from the local feature cache
    python -m training.eda_stats --refresh    # re-read the features from Hopsworks

The nightly training workflow runs it after training and commits the file.
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from ingestion.features import RAIN_THRESHOLD_MM
from training import data

OUT = Path(__file__).parent / "results" / "eda_stats.json"
READINGS = {
    "aqi": "us_aqi",
    "temp": "temperature_2m",
    "humidity": "relative_humidity_2m",
    "uv": "uv_index",
    "wind": "wind_speed_10m",
}
# US EPA AQI bands: upper limit of each band.
BANDS = [("good", 50), ("moderate", 100), ("sensitive", 150), ("unhealthy", 200), ("very_unhealthy", 300), ("hazardous", None)]
SECTORS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
SCATTER_POINTS = 400


def r(value, digits=2):
    """Round for JSON, turning NaN into null."""
    return None if value is None or pd.isna(value) else round(float(value), digits)


def profile(df, key, length, digits=2):
    """Mean of every reading for each hour (length 24) or month (length 12)."""
    out = {}
    for name, column in READINGS.items():
        means = df.groupby(key)[column].mean()
        out[name] = [r(means.get(i), digits) for i in range(length)]
    return out


def band_shares(aqi):
    rounded = aqi.round()
    shares, lower = [], -np.inf
    for _, upper in BANDS:
        inside = (rounded > lower) & (rounded <= upper) if upper is not None else rounded > lower
        shares.append(r(100 * inside.mean(), 1))
        lower = upper if upper is not None else lower
    return shares


def build(df):
    df = df.sort_values("time").drop_duplicates("time", keep="last").reset_index(drop=True)
    df = df.dropna(subset=["us_aqi", "temperature_2m"])
    hour = df["time"].dt.hour
    month = df["time"].dt.month - 1
    df = df.assign(hour=hour, month0=month)

    hourly = profile(df, "hour", 24)
    monthly = profile(df, "month0", 12)

    bands_by_month = [band_shares(df.loc[df["month0"] == m, "us_aqi"]) if (df["month0"] == m).any() else None
                      for m in range(12)]
    rainy = df["precipitation"] >= RAIN_THRESHOLD_MM
    rain_by_month = [r(100 * rainy[df["month0"] == m].mean(), 1) for m in range(12)]

    sector = (((df["wind_direction_10m"] % 360) + 22.5) // 45 % 8).astype("Int64")
    sector_share = [r(100 * (sector == i).mean(), 1) for i in range(8)]

    pair = df[["pm2_5", "us_aqi"]].dropna()
    sample = pair.sample(min(SCATTER_POINTS, len(pair)), random_state=0) if len(pair) else pair
    corr = pair["pm2_5"].corr(pair["us_aqi"]) if len(pair) > 2 else None

    weekly = (df.set_index("time")[["us_aqi", "temperature_2m", "relative_humidity_2m"]]
              .resample("W-MON", label="left", closed="left").mean().dropna(how="all"))

    def extreme(values, pick):
        known = [(v, i) for i, v in enumerate(values) if v is not None]
        return pick(known) if known else (None, None)

    worst_hour = extreme(hourly["aqi"], max)
    cool_hour = extreme(hourly["temp"], min)
    warm_hour = extreme(hourly["temp"], max)
    worst_month = extreme(monthly["aqi"], max)
    best_month = extreme(monthly["aqi"], min)
    wet_month = extreme(rain_by_month, max)
    dry_month = extreme(rain_by_month, min)
    top_sectors = sorted(range(8), key=lambda i: sector_share[i] or 0, reverse=True)[:2]

    return {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "rows": int(len(df)),
        "start": df["time"].min().isoformat(),
        "end": df["time"].max().isoformat(),
        "hourly": hourly,
        "monthly": monthly,
        "bands": [name for name, _ in BANDS],
        "bands_by_month": bands_by_month,
        "rain_by_month": rain_by_month,
        "wind_sectors": SECTORS,
        "wind_share": sector_share,
        "scatter": [[r(p, 1), r(a, 0)] for p, a in sample.itertuples(index=False)],
        "weekly": [{"week": t.strftime("%Y-%m-%d"), "aqi": r(row.us_aqi, 1), "temp": r(row.temperature_2m, 1),
                    "humidity": r(row.relative_humidity_2m, 1)} for t, row in weekly.iterrows()],
        "facts": {
            "worst_aqi_hour": worst_hour[1], "worst_aqi_hour_value": worst_hour[0],
            "coolest_hour": cool_hour[1], "coolest_hour_temp": cool_hour[0],
            "warmest_hour": warm_hour[1], "warmest_hour_temp": warm_hour[0],
            "worst_aqi_month": worst_month[1], "worst_aqi_month_value": worst_month[0],
            "best_aqi_month": best_month[1], "best_aqi_month_value": best_month[0],
            "share_above_150": r(100 * (df["us_aqi"].round() > 150).mean(), 1),
            "median_aqi": r(df["us_aqi"].median(), 0),
            "rain_share": r(100 * rainy.mean(), 1),
            "wettest_month": wet_month[1], "wettest_month_share": wet_month[0],
            "driest_month": dry_month[1], "driest_month_share": dry_month[0],
            "top_wind_sectors": [SECTORS[i] for i in top_sectors],
            "top_wind_shares": [sector_share[i] for i in top_sectors],
            "median_wind": r(df["wind_speed_10m"].median(), 1),
            "aqi_pm25_correlation": r(corr, 2),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh", action="store_true", help="re-read the features from Hopsworks")
    args = parser.parse_args()
    stats = build(data.load(refresh=args.refresh))
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(stats, allow_nan=False, separators=(",", ":")))
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB) from {stats['rows']} hours, {stats['start']} to {stats['end']}")


if __name__ == "__main__":
    main()
