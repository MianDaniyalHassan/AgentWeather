import argparse
from pathlib import Path

from agents.graph import build
from agents.logs import CallLog
from agents.state import load_state, save_state
from ingestion.store import get_feature_store


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dashboard-forecast", type=Path)
    args = parser.parse_args()
    log = CallLog()
    try:
        fs = get_feature_store()
        previous = load_state(fs)
        out = build(log).invoke({"previous": previous})
    except BaseException as run_error:
        try:
            log.flush()
        except Exception as log_error:
            run_error.add_note(f"Agent call log flush also failed: {log_error}")
        raise
    else:
        calls = list(log.rows)
        log.flush()
        save_state(fs, out)
        if args.dashboard_forecast:
            from dashboard.publish_data import write_forecast
            write_forecast(args.dashboard_forecast, out, calls)
    print(out["forecast"])
    print(out.get("alerts"))
    print(out.get("alert_text"), out.get("alert_provider"))
    print(out.get("report"), out.get("report_provider"))
    checks = out.get("drift", [])
    print("drift:", out.get("drift_action"), f"({len(checks)} checks)")
    for r in checks:
        if r["action"] != "none":
            print("  ", r)


if __name__ == "__main__":
    main()
