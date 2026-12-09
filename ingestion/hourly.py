import argparse
from pathlib import Path

import pandas as pd

from ingestion.aqicn import fetch_current, local_hour
from ingestion.features import build_features, feature_columns
from ingestion.openmeteo import RECENT_LOOKBACK_DAYS, fetch_recent
from ingestion.store import (
    get_aqicn_group,
    get_feature_group,
    get_feature_store,
    get_raw_group,
    insert_retry,
)


def build_recent(past_days):
    raw = fetch_recent(past_days)
    raw = raw[raw["time"] <= pd.Timestamp(local_hour())]
    raw = raw.drop_duplicates(subset="time", keep="last").sort_values("time")
    df = build_features(raw)
    df = df.dropna(subset=feature_columns(df)).reset_index(drop=True)
    return raw.reset_index(drop=True), df


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--past-days", type=int, default=RECENT_LOOKBACK_DAYS)
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--dashboard-inputs", type=Path)
    a = p.parse_args()

    raw, df = build_recent(a.past_days)
    if a.dashboard_inputs:
        from dashboard.publish_data import write_inputs
        write_inputs(a.dashboard_inputs, raw)

    aq = None
    try:
        aq = fetch_current()
    except Exception as e:
        print(f"aqicn failed: {e}")

    print(f"raw rows: {len(raw)} ({raw['time'].min()} -> {raw['time'].max()})")
    print(f"feature rows: {len(df)} ({df['time'].min()} -> {df['time'].max()})")
    print(f"rows without target: {df['target_aqi'].isna().sum()}")
    print(f"max n_imputed: {df['n_imputed'].max()}")
    if aq is not None:
        print(aq.T)

    if a.dry_run:
        return

    fs = get_feature_store()
    insert_retry(get_feature_group(fs), df, tries=4)
    insert_retry(get_raw_group(fs), raw)
    if aq is not None:
        try:
            insert_retry(get_aqicn_group(fs), aq)
        except Exception as e:
            print(f"::warning::AQICN side-feed write failed ({type(e).__name__})")
    print("Weather features and raw observations materialized")


if __name__ == "__main__":
    main()
