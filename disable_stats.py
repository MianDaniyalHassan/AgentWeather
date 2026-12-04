from ingestion.store import (
    get_agent_calls_group,
    get_alerts_group,
    get_aqicn_group,
    get_drift_group,
    get_feature_group,
    get_feature_store,
    get_ledger_group,
    get_raw_group,
    get_reference_group,
    get_registry_group,
    get_reports_group,
)

fs = get_feature_store()
for getter in (
    get_feature_group,
    get_raw_group,
    get_aqicn_group,
    get_ledger_group,
    get_agent_calls_group,
    get_drift_group,
    get_registry_group,
    get_alerts_group,
    get_reports_group,
    get_reference_group,
):
    fg = getter(fs)
    fg.statistics_config = False
    fg.update_statistics_config()
    print(fg.name, "statistics off")
