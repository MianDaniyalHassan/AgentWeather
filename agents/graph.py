import json
from typing import TypedDict

import pandas as pd
from langgraph.graph import END, START, StateGraph

from agents import drift, logs, rules
from agents.llm import generate
from ingestion.store import get_alerts_group, get_feature_group, get_project, get_reports_group
from training import predict

REPORT_HOUR = 7
HISTORY_HOURS = 24 * 15
AUDIENCES = ("public", "sensitive", "workers")
LABELS = {
    "aqi": "air quality index",
    "temp": "temperature",
    "precip": "precipitation",
    "humidity": "humidity",
    "uv": "UV index",
    "wind_speed": "wind speed",
    "rain": "rain",
}


class State(TypedDict, total=False):
    previous: dict
    folders: dict
    forecast: dict
    history: object
    alerts: list
    alert_text: dict
    alert_provider: str
    new_alert: bool
    report: str
    report_provider: str
    drift: list
    drift_action: str


def compass(deg):
    names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
    return names[int((deg + 22.5) // 45) % 8]


COMPASS_WORDS = {
    "N": "north", "NE": "north-east", "E": "east", "SE": "south-east",
    "S": "south", "SW": "south-west", "W": "west", "NW": "north-west",
}
AQI_BANDS = [
    (50, "good"), (100, "moderate"), (150, "unhealthy for sensitive groups"),
    (200, "unhealthy"), (300, "very unhealthy"),
]
UNITS = {"temp": " °C", "precip": " mm", "humidity": "%", "wind_speed": " km/h"}


def aqi_band(aqi):
    for limit, name in AQI_BANDS:
        if round(aqi) <= limit:
            return name
    return "hazardous"


def friendly_time(t):
    hour = t.hour % 12 or 12
    return f"{t:%A} {t.day} {t:%B}, {hour} {'am' if t.hour < 12 else 'pm'}"


def format_value(metric, value):
    if metric == "aqi":
        return f"{value:.0f}"
    if metric == "rain":
        return f"{value * 100:.0f}% chance"
    if metric == "humidity":
        return f"{value:.0f}%"
    return f"{value:.1f}{UNITS.get(metric, '')}"


def readable(result):
    f = result["forecast"]
    t = result["target_time"]
    return "\n".join(
        [
            f"Valid for: {t:%A %d %B %Y, %H:%M} (Lahore local time)",
            f"Temperature: {f['target_temp']:.1f} degrees Celsius",
            f"Humidity: {f['target_humidity']:.0f} percent",
            f"Wind: {f['target_wind_speed']:.1f} km/h from the {compass(f['target_wind_dir'])}",
            f"UV index: {f['target_uv']:.1f}",
            f"Air quality index (AQI): {f['target_aqi']:.0f} ({aqi_band(f['target_aqi'])})",
            f"Precipitation: {f['target_precip']:.1f} mm",
            f"Chance of rain: {f['target_rain'] * 100:.0f} percent",
        ]
    )


def readable_alerts(alerts):
    return [
        {**a, "metric": LABELS.get(a["metric"], a["metric"]),
         "forecast_value": round(a["forecast_value"]) if a["metric"] == "aqi" else round(a["forecast_value"], 1)}
        for a in alerts
    ]


def alert_prompt(result, alerts):
    return (
        "You write weather and air quality alerts for Lahore, Pakistan. "
        f"The forecast is valid for {result['target_time']:%A %d %B %Y, %H:%M}. "
        f"Triggered hazards: {json.dumps(readable_alerts(alerts))}. "
        "Reply with only a JSON object with the keys public, sensitive and workers. "
        "public is advice for the general public. "
        "sensitive is advice for children, the elderly and people with heart or lung conditions. "
        "workers is advice for outdoor workers. "
        "Each value is 1 to 2 plain sentences and uses only the numbers given."
    )


def alert_template(alerts):
    s = "; ".join(
        f"{LABELS.get(a['metric'], a['metric'])} {format_value(a['metric'], a['forecast_value'])} ({a['level']})"
        for a in alerts
    )
    return {
        "public": f"Warning for the next 24 hours: {s}. Spend less time outdoors where you can.",
        "sensitive": f"Warning for the next 24 hours: {s}. Children, older people and anyone with heart or lung conditions should stay indoors and keep their medicine close.",
        "workers": f"Warning for the next 24 hours: {s}. Outdoor workers should take shorter shifts, rest often and wear protective gear.",
    }


def report_prompt(result, alerts):
    return (
        "Write a short news-style weather report for Lahore, Pakistan, 100 to 130 words, "
        "plain text, no headings, no bullet points. This is a forecast, not a measurement.\n"
        f"{readable(result)}\n"
        f"Rain expected: {'yes' if result['rain_expected'] else 'no'}.\n"
        f"Active alerts: {json.dumps(readable_alerts(alerts))}.\n"
        "Use only the facts above, rounded as written, in natural language. "
        "Do not add advice, locations, times or events that are not listed. "
        "Do not describe cloud cover or sky conditions. "
        "Mention each fact once and do not repeat any. "
        "Do not comment on how conditions feel or what they mean for people. "
        "Use the weekday exactly as given."
    )


def report_template(result, alerts):
    """Plain-language report used when both LLM providers fail."""
    f = result["forecast"]
    wind = f["target_wind_speed"]
    strength = "light" if wind < 12 else "moderate" if wind < 29 else "strong" if wind < 50 else "very strong"
    rain = (f"Rain is expected, about {f['target_precip']:.1f} mm ({f['target_rain'] * 100:.0f}% chance)"
            if result["rain_expected"] else f"No rain is expected ({f['target_rain'] * 100:.0f}% chance)")
    text = (
        f"Lahore forecast for {friendly_time(result['target_time'])}. "
        f"Expect {f['target_temp']:.1f} °C with {f['target_humidity']:.0f}% humidity and a {strength} wind of "
        f"{wind:.1f} km/h from the {COMPASS_WORDS[compass(f['target_wind_dir'])]}. "
        f"Air quality is forecast at AQI {f['target_aqi']:.0f}, which is {aqi_band(f['target_aqi'])}. "
        f"{rain}, and the UV index will be {f['target_uv']:.1f}."
    )
    if alerts:
        text += " Warnings: " + "; ".join(f"{LABELS.get(a['metric'], a['metric'])} ({a['level']})" for a in alerts) + "."
    return text


def previous_alerts(origin, previous):
    last_origin = previous.get("forecast", {}).get("origin_time")
    if last_origin in (origin, origin - pd.Timedelta(hours=1)):
        return {(a["metric"], a["level"]) for a in previous["alerts"]}
    try:
        fs = get_project().get_feature_store()
        df = get_alerts_group(fs).read()
    except Exception:
        return set()
    if df.empty:
        return set()
    df["time"] = pd.to_datetime(df["time"]).dt.tz_localize(None)
    last = df[df["time"] == origin - pd.Timedelta(hours=1)]
    return set(zip(last["metric"], last["level"]))


def report_missing(origin):
    if origin.hour < REPORT_HOUR:
        return False
    try:
        df = get_reports_group(get_project().get_feature_store()).read()
    except Exception:
        return False
    if df.empty:
        return True
    t = pd.to_datetime(df["time"]).dt.tz_localize(None)
    return not (t.dt.date == origin.date()).any()


def forecast_node(state):
    project = get_project()
    fs = project.get_feature_store()
    df = get_feature_group(fs).read()
    df["time"] = pd.to_datetime(df["time"]).dt.tz_localize(None)
    df = df.sort_values("time")
    history = df.tail(HISTORY_HOURS).reset_index(drop=True)
    df = df.tail(48)
    folders, versions = predict.load_registry_models(project)
    result = predict.forecast(folders, df)
    last_origin = state.get("previous", {}).get("forecast", {}).get("origin_time")
    if last_origin is not None and result["origin_time"] < last_origin:
        raise ValueError("Latest features are older than the last completed agent run")
    logs.write_ledger(result, folders, versions)
    return {"forecast": result, "folders": folders, "history": history}


def make_alert_node(log):
    def node(state):
        result = state["forecast"]
        thr = predict.manifest(state["folders"]["target_rain"])["rain_threshold"]
        alerts = rules.evaluate(result, thr)
        if not alerts:
            return {"alerts": [], "new_alert": False}
        prev = previous_alerts(result["origin_time"], state.get("previous", {}))
        new = any((a["metric"], a["level"]) not in prev for a in alerts)
        text, provider = generate(
            log, "alert", alert_prompt(result, alerts), alert_template(alerts), keys=AUDIENCES
        )
        logs.write_alerts(result["origin_time"], alerts, text, provider)
        return {"alerts": alerts, "alert_text": text, "alert_provider": provider, "new_alert": new}

    return node


def make_report_node(log):
    def node(state):
        result, alerts = state["forecast"], state["alerts"]
        text, provider = generate(
            log, "report", report_prompt(result, alerts), report_template(result, alerts)
        )
        logs.write_report(result["origin_time"], text, provider)
        return {"report": text, "report_provider": provider}

    return node


def drift_node(state):
    try:
        rows, action = drift.run(state["history"], get_project())
    except Exception as e:
        print(f"drift agent failed: {e}")
        return {"drift": [], "drift_action": "error"}
    logs.write_drift(rows)
    return {"drift": rows, "drift_action": action}


def route(state):
    origin = state["forecast"]["origin_time"]
    if state.get("new_alert"):
        return "report"
    last_report = state.get("previous", {}).get("last_report")
    report_origin = last_report["origin_time"] if last_report else None
    if origin.hour == REPORT_HOUR:
        return "drift" if report_origin == origin else "report"
    if origin.hour > REPORT_HOUR:
        if report_origin is not None:
            return "report" if report_origin.date() < origin.date() else "drift"
        if report_missing(origin):
            return "report"
    return "drift"


def build(log):
    g = StateGraph(State)
    g.add_node("forecast", forecast_node)
    g.add_node("alert", make_alert_node(log))
    g.add_node("report", make_report_node(log))
    g.add_node("drift", drift_node)
    g.add_edge(START, "forecast")
    g.add_edge("forecast", "alert")
    g.add_conditional_edges("alert", route, {"report": "report", "drift": "drift"})
    g.add_edge("report", "drift")
    g.add_edge("drift", END)
    return g.compile()
