"""AgentWeather dashboard for public hourly inputs and model forecasts."""

from html import escape
import json
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

import altair as alt
import pandas as pd
import streamlit as st

ROOT = Path(__file__).resolve().parents[1]
FIGURES = ROOT / "notebooks" / "figures"
EXPLANATIONS = FIGURES / "explainability"
SNAPSHOT = Path(__file__).with_name("offline_snapshot.json")
PUBLIC_DATA = "https://raw.githubusercontent.com/MianDaniyalHassan/AgentWeather"
METRICS = {
    "temp": ("Temperature", "°C"), "aqi": ("Air quality", "US AQI"),
    "rain": ("Rain chance", "%"), "uv": ("UV index", ""),
    "humidity": ("Humidity", "%"), "precip": ("Precipitation", "mm"),
    "wind_speed": ("Wind speed", "km/h"), "wind_dir": ("Wind direction", "°"),
}
PAGES = ("Forecast", "Agent activity", "Drift", "EDA", "Model explanations")
TEAL, NAVY, AMBER = "#087F79", "#315C97", "#B65037"

STYLES = """
<style>
.stMainBlockContainer { max-width: 1240px; padding-top: 4rem; }
.aw-brand { color: #087F79; font-weight: 750; letter-spacing: .075em; font-size: .78rem; }
.aw-hero { position: relative; overflow: hidden; isolation: isolate; border-radius: 20px;
    background: linear-gradient(110deg, #132B49 4%, #16475E 54%, #146861 100%);
    padding: clamp(1.3rem, 4vw, 2.45rem); color: #FFF; margin-bottom: .7rem; }
.aw-hero::after { content:''; position: absolute; width: 22rem; height: 22rem; top: -10rem; right: 1rem;
    border-radius: 50%; border: 1px solid #fff4; box-shadow: 0 0 0 32px #fff1, 0 0 0 68px #fff1;
    pointer-events: none; z-index: -1; }
.aw-hero h1 { color: white; font-size: clamp(2rem, 4.7vw, 3.4rem); line-height: 1.1;
    margin: .45rem 0; padding: 0; letter-spacing: -.045em; }
.aw-hero p { color: #DFEFF2; margin: .45rem 0 0; font-size: 1rem; }
.aw-hero .aw-badge { display: inline-block; border-radius: 99px; border: 1px solid #bce9ed65;
    padding: .3rem .7rem; color: #DCF6F5; background: #ffffff16; font-size: .77rem; font-weight: 680; }
[data-testid="stMetric"] { border-color: #DCE5EF; background: #FFFFFF; border-radius: 13px; }
[data-testid="stMetricValue"] { font-weight: 700; letter-spacing: -.035em; font-size: clamp(1.25rem, 2.8vw, 2rem); }
[data-testid="stSidebar"] { border-right: 1px solid #DCE5EF; }
@media (max-width: 760px) {
    .st-key-forecast_metrics [data-testid="stHorizontalBlock"] {
        display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem;
    }
    .st-key-forecast_metrics [data-testid="stColumn"] { width: 100%; min-width: 0; }
}
</style>
"""


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


@st.cache_data(ttl=300, show_spinner=False)
def public_data(branch):
    try:
        with urlopen(f"{PUBLIC_DATA}/{branch}/latest.json", timeout=5) as response:
            return json.load(response)
    except (URLError, TimeoutError, ValueError):
        return None


def is_recent(value):
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        timestamp = timestamp.tz_localize("Asia/Karachi")
    return pd.Timedelta(0) <= pd.Timestamp.now(tz="UTC") - timestamp <= pd.Timedelta(hours=3)


def local_time(value):
    return pd.Timestamp(value).strftime("%d %b %Y, %H:%M") + " PKT"


def format_metric(key, value):
    if key == "rain":
        return f"{value:.0%}"
    if key == "wind_dir":
        compass = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
        return f"{compass[int((value + 22.5) // 45) % 8]} · {round(value) % 360}°"
    if key == "humidity":
        return f"{value:.0f}%"
    if key == "aqi":
        return f"{value:.0f} AQI"
    if key == "precip":
        return f"{value:.2f} mm"
    return f"{value:.1f} {METRICS[key][1]}".strip()


def forecast_page(snapshot, forecast_status, hourly_inputs):
    city = escape(snapshot["city"])
    valid = escape(local_time(snapshot["target_time"]))
    origin = escape(local_time(snapshot["origin_time"]))
    st.html(f"""
        <div class="aw-hero">
          <span class="aw-badge">{escape(forecast_status)} · 24-hour lead</span>
          <h1>{city} forecast</h1>
          <p>Valid {valid} · Forecast origin {origin}</p>
        </div>
    """)
    if forecast_status != "Latest model forecast":
        st.warning("Waiting for a fresh model forecast from the GitHub Actions agents workflow.")
    with st.container(key="forecast_metrics"):
        readings = list(METRICS.items())
        for start in (0, 4):
            for col, (key, (label, _)) in zip(st.columns(4), readings[start : start + 4]):
                col.metric(label, format_metric(key, snapshot["forecast"][key]), border=True)

    history_panel, report_panel = st.columns((1.55, 1), gap="large")
    with history_panel, st.container(border=True):
        st.subheader("Hourly Open-Meteo inputs" if hourly_inputs else "Model input history")
        keys = ["aqi", "temp", "humidity", "precip", "uv", "wind_speed"]
        selected = st.selectbox("History metric", keys, format_func=lambda m: METRICS[m][0], key="history_metric")
        history = pd.DataFrame(hourly_inputs or snapshot["history"])[["time", selected]].rename(columns={selected: "value"})
        history["time"] = pd.to_datetime(history["time"])
        label, unit = METRICS[selected]
        chart = alt.Chart(history).encode(
            x=alt.X("time:T", title="Lahore local time", axis=alt.Axis(format="%d %b %H:%M", tickCount=4)),
            y=alt.Y("value:Q", title=f"{label} ({unit})" if unit else label, scale=alt.Scale(zero=False)),
            tooltip=[alt.Tooltip("time:T", title="Local time", format="%d %b %H:%M"),
                     alt.Tooltip("value:Q", title=label, format=".2f")],
        )
        area = chart.mark_area(color=alt.Gradient(gradient="linear", stops=[
            alt.GradientStop(color="#ffffff", offset=0), alt.GradientStop(color="#B5E8E2", offset=1),
        ], x1=0, x2=0, y1=1, y2=0), opacity=.72)
        line = chart.mark_line(color=TEAL, strokeWidth=2.6)
        st.altair_chart((area + line).properties(height=225), width="stretch")
        if hourly_inputs:
            latest = hourly_inputs[-1]["time"]
            status = "Latest API inputs" if is_recent(latest) else "Last available API inputs"
            st.caption(f"{status} through {local_time(latest)} · Published by hourly-ingestion. AQI is modeled by Open-Meteo.")
        else:
            st.caption("Inputs recorded with this forecast. AQI is modeled by Open-Meteo.")
    with report_panel, st.container(border=True):
        st.subheader("Weather report")
        provider = snapshot.get("report_provider", "template")
        st.caption("Built-in template" if provider == "template" else f"Generated by {provider}")
        st.write(snapshot["report"])
        hazards = len(snapshot["alerts"])
        if hazards:
            st.warning(f"{hazards} forecast alert{'s' if hazards != 1 else ''} · See Agent activity for guidance.")
        else:
            st.success("No alert thresholds crossed in this forecast.")


def agent_page(snapshot, published):
    st.title("Agent activity")
    alerts_tab, failures_tab = st.tabs(["Alerts", "Failed LLM calls"])
    with alerts_tab:
        st.subheader("Forecast alerts")
        provider = snapshot.get("alert_provider", "template")
        guidance_source = "Built-in template" if provider == "template" else provider
        st.caption(f"Rule checks for {local_time(snapshot['target_time'])} · Guidance source {guidance_source}.")
        severity = st.selectbox("Alert severity", ["All severities", "Advisory", "Warning", "Severe"], key="alert_severity")
        alerts = [alert for alert in snapshot["alerts"] if severity == "All severities" or alert["level"] == severity.lower()]
        if alerts:
            for alert in alerts:
                metric = alert["metric"]
                title = METRICS[metric][0]
                comparison = "≤" if alert["direction"] == "below" else "≥"
                with st.container(border=True):
                    st.markdown(f"**{title}** · {alert['level'].title()}")
                    st.write(f"Forecast {format_metric(metric, alert['forecast_value'])} · "
                             f"Alert threshold {comparison} {format_metric(metric, alert['threshold'])}")
            guidance = snapshot["alert_guidance"]
            with st.expander("Guidance by audience"):
                for key, label in (("public", "General public"), ("sensitive", "Sensitive groups"), ("workers", "Outdoor workers")):
                    st.markdown(f"**{label}**")
                    st.write(guidance[key])
        else:
            st.info("No forecast alerts match this severity.")

    with failures_tab:
        st.subheader("Failed LLM calls")
        if not published:
            st.info("Waiting for the first published agent run.")
            return
        if not snapshot["failed_llm_calls"]:
            st.info("The latest published agent run recorded no failed LLM calls.")
            return
        st.caption("Failures from the latest published agent run.")
        calls = pd.DataFrame(snapshot["failed_llm_calls"]).sort_values("time", ascending=False)
        agent = st.selectbox("Filter by agent", ["All agents", *sorted(calls["agent"].unique())], key="failure_agent")
        if agent != "All agents":
            calls = calls[calls["agent"] == agent]
        calls = calls.assign(time=calls["time"].map(local_time))
        st.dataframe(calls.rename(columns={"time": "Time", "agent": "Agent", "provider": "Provider",
                                         "latency_ms": "Latency (ms)", "failure": "Failure", "fallback": "Fallback"}),
                     hide_index=True, width="stretch")


def drift_page(snapshot, published):
    st.title("Drift monitoring")
    if not published:
        st.info("Waiting for the first published agent run.")
        return
    if not snapshot["drift_events"]:
        st.info("No drift scores were published for the latest run.")
        return
    st.caption("Model and data checks from the latest published agent run.")
    events = pd.DataFrame(snapshot["drift_events"])
    events["series"] = events["metric"] + " · " + events["kind"].str.lower()
    series = st.selectbox("Drift series", list(events["series"].unique()), key="drift_series")
    selected = events[events["series"] == series].copy()
    selected["time"] = pd.to_datetime(selected["time"])
    selected = selected.sort_values("time")
    newest = selected.iloc[-1]
    left, center, right = st.columns(3)
    left.metric("Latest score", f"{newest.score:.2f}", border=True)
    center.metric("Threshold", f"{newest.threshold:.2f}", border=True)
    right.metric("Checks above threshold", int((selected["score"] >= selected["threshold"]).sum()), border=True)
    with st.container(border=True):
        st.subheader("Score history")
        base = alt.Chart(selected).encode(
            x=alt.X("time:T", title="Lahore local time", axis=alt.Axis(format="%d %b %H:%M", tickCount=6)),
        )
        score = base.mark_line(color=TEAL, point=True, strokeWidth=2.5).encode(
            y=alt.Y("score:Q", title=newest.kind, scale=alt.Scale(zero=True)),
            tooltip=[alt.Tooltip("time:T", title="Local time", format="%d %b %H:%M"),
                     alt.Tooltip("score:Q", title="Score", format=".2f"), "action:N"],
        )
        threshold = base.mark_line(color=AMBER, strokeDash=[6, 4]).encode(y="threshold:Q")
        st.altair_chart((score + threshold).properties(height=285), width="stretch")
        st.caption("The dashed line marks the retraining or watch threshold.")
    st.subheader("Check log")
    table = selected.sort_values("time", ascending=False).loc[:, ["time", "score", "threshold", "action"]]
    table["time"] = table["time"].map(local_time)
    st.dataframe(table.rename(columns=str.title), hide_index=True, width="stretch")


def eda_page():
    st.title("Exploratory data analysis")
    st.caption("Archived Lahore feature-store snapshot · January 2024 to November 2026 · 25,194 hourly rows.")
    groups = {
        "Seasonality": (("hourly_profile.png", "Average by hour"), ("monthly_profile.png", "Average by month")),
        "Air quality": (("aqi_bands_by_month.png", "AQI bands by month"), ("aqi_vs_pm.png", "AQI and particulate matter")),
        "Precipitation & wind": (("rain_by_month.png", "Rain hours by month"), ("wind_rose.png", "Wind direction")),
        "Distributions & relationships": (("distributions.png", "Metric distributions"), ("correlation.png", "Correlation matrix")),
        "Trend & missingness": (("daily_trend.png", "Daily averages"), ("missingness.png", "Rows marked imputed")),
    }
    selected = st.selectbox("EDA topic", list(groups), key="eda_topic")
    for col, (filename, label) in zip(st.columns(2), groups[selected]):
        with col, st.container(border=True):
            st.markdown(f"**{label}**")
            st.image(str(FIGURES / filename), width="stretch")
    st.subheader("24-hour persistence baseline")
    st.caption("Held-out forecast origins. Wind direction errors use circular distance.")
    st.dataframe(pd.read_csv(FIGURES / "naive_baseline.csv").round(3), hide_index=True, width="stretch")


def explanation_page():
    st.title("Model explanations")
    st.caption("Attributions from the saved local artifacts. Registry version IDs are unverified.")
    provenance = read_json(EXPLANATIONS / "model_provenance.json")
    models = {entry["target"].removeprefix("target_"): entry for entry in provenance["models"]}
    methods = {"ridge_standardized_coefficient": "Standardized Ridge coefficients", "tree_shap": "Mean absolute Tree SHAP",
               "lstm_window_permutation": "LSTM window permutation sensitivity"}
    target = st.selectbox("Explained forecast metric", list(METRICS), format_func=lambda m: METRICS[m][0], key="explanation_target")
    model = models[target]
    method = model["method"]
    st.subheader(methods[method])
    st.caption(f"Local package · {local_time(model['local_packaged_at'])} · {model['sampled_test_origins']} cached test origins")
    rows = pd.read_csv(EXPLANATIONS / "feature_importance.csv")
    rows = rows[rows["target"] == "target_" + target]
    top = rows.nlargest(8, "importance").copy()
    signed = method == "ridge_standardized_coefficient"
    top["value"] = top["signed_effect"] if signed else top["importance"]
    color = alt.condition(alt.datum.value < 0, alt.value(AMBER), alt.value(TEAL)) if signed else alt.value(NAVY)
    axis = "Signed change per training standard deviation" if signed else "Mean absolute contribution" if method == "tree_shap" else "Mean absolute forecast change"
    chart = alt.Chart(top).mark_bar(cornerRadiusEnd=3).encode(
        x=alt.X("value:Q", title=f"{axis} ({top['output_unit'].iloc[0]})"),
        y=alt.Y("feature:N", sort=top["feature"].tolist(), title=None), color=color,
        tooltip=["feature:N", alt.Tooltip("value:Q", title="Attribution", format=".4f")],
    ).properties(height=315)
    with st.container(border=True):
        st.altair_chart(chart, width="stretch")
    with st.expander("Feature scores and artifact provenance"):
        st.dataframe(rows[["feature", "importance", "signed_effect", "output_unit"]], hide_index=True, width="stretch")
        st.caption(f"Saved model folder · {model['artifact_folder']}")
        for filename, digest in model["artifact_sha256"].items():
            st.code(f"{filename}  {digest}", language=None)
    st.caption("These explanations describe model behavior. Correlated inputs can share attribution.")


def main():
    st.set_page_config(page_title="AgentWeather · Lahore", page_icon="🌤️", layout="wide")
    st.html(STYLES)
    latest_forecast = public_data("dashboard-forecast")
    if latest_forecast is None and not SNAPSHOT.is_file():
        st.error("Offline snapshot is missing. Generate it with `python -m dashboard.export_snapshot` from the repository root.")
        st.stop()
    snapshot = latest_forecast if latest_forecast is not None else read_json(SNAPSHOT)
    published = latest_forecast is not None
    forecast_status = "Archived model forecast"
    if published:
        forecast_status = "Latest model forecast" if is_recent(snapshot["origin_time"]) else "Last completed model forecast"
    st.sidebar.html('<div class="aw-brand">AGENTWEATHER</div>')
    st.sidebar.header("Lahore")
    page = st.sidebar.radio("Dashboard view", PAGES, label_visibility="collapsed", key="dashboard_view")
    st.sidebar.divider()
    st.sidebar.caption(f"{forecast_status} · {local_time(snapshot['origin_time'])}")

    if page == "Forecast":
        inputs = public_data("dashboard-inputs")
        forecast_page(snapshot, forecast_status, inputs["history"] if inputs else None)
    elif page == "Agent activity":
        agent_page(snapshot, published)
    elif page == "Drift":
        drift_page(snapshot, published)
    elif page == "EDA":
        eda_page()
    else:
        explanation_page()


if __name__ == "__main__":
    main()
