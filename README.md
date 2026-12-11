# AgentWeather

AgentWeather is a 24-hour forecast for Lahore, Pakistan. It predicts air quality, temperature, rainfall and rain chance, humidity, UV, wind speed, and wind direction. It also checks for hazards, turns the forecast into a short weather report, and tracks when model performance starts to slip.

[Open the Vercel dashboard](https://agentweather-lahore.vercel.app/) · [Streamlit fallback](https://miandaniyalhassan-agentweather-dashboardapp-lknkso.streamlit.app/) · [Project status](#project-status) · [Architecture](#system-architecture) · [Models and results](#models--results) · [Configuration](#configuration)

## From Streamlit to Vercel

I built the Streamlit dashboard first so I could demo a saved forecast, alerts, drift checks and model explanations while Hopsworks was unavailable. That version still works as an offline demo. I moved the public dashboard to Vercel so visitors can open it without waiting for a Python app to wake up, and so the weather readings and model forecasts can update on their own schedules.

The public site is a static Next.js app. GitHub Actions publishes the hourly Open-Meteo readings and completed model forecasts as two public JSON feeds. The browser refreshes those feeds every five minutes while the page is open, so hourly updates can appear without a site redeploy. The readings can still update when a Hopsworks write fails. In that case, the site labels the saved forecast with its age and explains why the next run is waiting.

| Page | What you'll find |
| --- | --- |
| [Overview](https://agentweather-lahore.vercel.app/) | Latest readings, a two-day chart, the 24-hour forecast and report, and a comparison with actual readings once forecast history is available. |
| [How it works](https://agentweather-lahore.vercel.app/pipeline/) | Status for each pipeline step based on public GitHub Actions runs, with recent ingestion and agent activity. |
| [Models](https://agentweather-lahore.vercel.app/models/) | Model scores against the persistence baseline, with separate validation, test and rain results. |
| [Research](https://agentweather-lahore.vercel.app/research/) | Six findings from the Lahore data, EDA charts and explanations for the saved models. |

## Quick Start

### Run the Streamlit fallback locally

If you already have the project dependencies installed, run this from the repository root:

```bash
python -m streamlit run dashboard/app.py
```

For a fresh clone, install `dashboard/requirements.txt` first, then run the command above. The bundled forecast, EDA and saved-model explanations are available when the public data feeds are unavailable.

With a local feature cache and saved models, you can generate a new snapshot by running `python -m dashboard.export_snapshot`.

### Run the full pipeline

Follow these steps to run ingestion, training and forecasting against your Hopsworks project.

### Step 1 — Clone and install

```bash
git clone https://github.com/MianDaniyalHassan/AgentWeather.git
cd AgentWeather
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### Step 2 — Add your keys

Create a `.env` file in the repo root (it is git-ignored):

```env
HOPSWORKS_API_KEY=your_key
HOPSWORKS_PROJECT=your_project_name
AQICN_TOKEN=your_waqi_token
AQICN_STATION=12345            # optional: station uid, see find_station.py
GROQ_API_KEY=your_groq_key
```

Not sure which AQICN station is closest to your city? Run `python find_station.py` and it prints nearby stations sorted by distance.

### Step 3 — Backfill history (builds your training data)

```bash
python -m ingestion.backfill --dry-run                    # preview, writes nothing
python -m ingestion.backfill --start 2024-01-01           # fetch, engineer features, write to Hopsworks
```

### Step 4 — Run one ingestion cycle

```bash
python -m ingestion.hourly --dry-run
python -m ingestion.hourly
```

### Step 5 — Train, compare, and register models

```bash
python -m training.train --refresh          # re-read Hopsworks, train everything, promote winners
python -m training.train --no-registry      # train from the local feature cache if present
```

The `--no-registry` flag skips registry operations. Training still reads from Hopsworks if the feature cache is missing.

### Step 6 — Run the agent graph

```bash
python -m agents.run
```

You will see the 24-hour forecast, any triggered alerts with their per-audience text, the weather report (when one is due), and a summary of every drift check.

For scheduled runs on a fork, add the [GitHub Actions secrets](#github-actions-secrets) and enable the three workflows.

## Project Status

The public dashboard is deployed. I checked all four public pages on December 11, 2026. The later dashboard screenshots show hourly readings through 11 pm PKT, while the Overview still shows the archived forecast valid November 17 at 5 pm. The Pipeline screenshot shows 27 consecutive failures at the Hopsworks save step, with the forecast agents waiting. A December 11 local run produced all eight forecasts using fresh inputs and saved models. Publishing a fresh forecast still requires a successful Hopsworks write and agent run.

### What passed offline

- **Data and writes.** Simulated Hopsworks writes covered successful retries and exhausted retries. Local checks covered the backfill-to-hourly handoff, the six-hour carry-forward limit, look-ahead leakage, and LSTM windows with missing hours.
- **Model evaluation and promotion.** All-dry windows still receive a Brier score. A better candidate replaces the incumbent only after a comparison on the same validation hours. Lookup, download and scoring failures keep the incumbent.
- **Agents and drift.** Empty and invalid LLM replies were logged as failures, and the template fallback still produced a report. A fresh graph run restored shared state in the offline test. A simulated ledger confirmed that forecast errors are compared with the validation error of the model version that made the forecast. An unavailable drift log blocked retraining.
- **EDA and dashboard.** The EDA notebook and saved-model explanations ran offline. All five dashboard views were checked with outbound requests blocked.

### What still needs live verification

1. Run the full Next.js build and Playwright suite against the latest dashboard changes.
2. Confirm Hopsworks access and read back a completed test write. Watch three consecutive ingestion and agent cycles for advancing feature timestamps, eight versioned forecasts per origin and restored agent state.
3. Confirm the first agent run publishes the forecast feed and the Overview switches off the archive without a redeploy. Check that forecast history accumulates and that forecast-versus-actual comparisons appear after each forecast reaches its 24-hour valid time.
4. Run training and read back fresh `registry_log` and `drift_reference` rows. Match the Hopsworks materialization jobs and row timestamps to the training run. Then confirm the results commit reaches `main` and Vercel rebuilds Models and Research with the updated scores and EDA summary.
5. Once the ledger has enough scored forecasts, verify model-version-aware drift and the retraining cooldown. Rebuild the feature history with the current rules and refresh the benchmark and saved-model explanations.

The final Canva report draws on the [project brief](<AgentWeather_Project_Brief 4.pdf>), the benchmark, the EDA notebook, the model explanations and both dashboards. The PDF lives with the local project materials. For the December 11 checks, see the [hourly ingestion run](https://github.com/MianDaniyalHassan/AgentWeather/actions/runs/48834509078), [chained agent run](https://github.com/MianDaniyalHassan/AgentWeather/actions/runs/48835074705) and [training run](https://github.com/MianDaniyalHassan/AgentWeather/actions/runs/48770403224).

## Introduction

### Why AgentWeather exists

An AQI number means different things to someone with asthma and someone working outdoors all day. I built AgentWeather to give both readers a forecast and practical guidance. In the cached Lahore data, the median modeled US AQI was 152, and the 95th percentile was 238 across 25,194 hourly records from January 2024 to November 2026.

The alert thresholds live in Python, and the language model writes guidance for the general public, sensitive groups and outdoor workers. Forecasts carry model versions so the drift check can compare each forecast with the right validation baseline.

### Project objectives

| # | Objective | Status |
|---|-----------|--------|
| F1 | Hourly ingestion, fusion and imputation of weather and AQI data | ✅ Implemented |
| F2 | Historical backfill with 24-hour-ahead targets | ✅ Implemented |
| F3 | EDA on all metrics with a naive baseline | ✅ Implemented |
| F4 | Train 3+ model families with a time-based split | ✅ Naive, Ridge, Random Forest, Logistic, LSTM, SARIMAX |
| F5 | Model Registry with validation-gated promotion | ✅ Implemented |
| F6 | LangGraph agents: Forecast, Alert, Weather Report, Drift | ✅ Implemented |
| F7 | Forecast Ledger, Agent Call Log, Drift Log | ✅ Implemented |
| F8 | GitHub Actions: hourly ingestion, chained agents, daily training | ✅ Implemented |
| F9 | Public dashboard and offline demo | Vercel deployed. Streamlit serves the offline snapshot. Fresh model publication is pending. |
| F10 | Model explanations | ✅ Standardized Ridge coefficients, Tree SHAP and LSTM permutation sensitivity |

### Scope

The project forecasts one city at a time. The current settings are Lahore and `Asia/Karachi` in [`config.py`](config.py). GitHub Actions runs the pipeline as scheduled Python jobs, and Hopsworks stores the live data, model versions and state. The public dashboard lives in [`web/`](web/README.md). Streamlit provides the offline demo.

---

## Solution Overview

AgentWeather is four stages wired together by three GitHub Actions workflows:

```
Open-Meteo + AQICN → Feature Pipeline → Hopsworks Feature Store
                                            ↓
                                      Training Pipeline → Model Registry
                                            ↓
        Forecast → Alert → (Report) → Drift   ← one LangGraph graph
                                            ↓
                    Forecast Ledger · Alerts · Reports · Drift Log
```

A few choices shape how the pipeline runs.

- **A strict leakage-safe setup.** Time-based train/val/test split with a **24-hour gap** at each boundary so a target can never overlap the next split, and all scalers fitted on training data only.
- **Validation-gated promotion.** A freshly trained model replaces the registered one only if it scores better on **today's** validation window (the window moves every day, so old scores are not comparable).
- **LLM output that can fail safely.** The graph tries two Groq models in order and uses a deterministic template if both fail.
- **Drift detection that was backtested.** The thresholds were calibrated by replaying history (`--backtest`) and by injecting synthetic shifts (`--control`), not guessed.
- **Retry-wrapped I/O.** Hopsworks login, feature-group inserts and model downloads all retry with backoff, and downloaded model folders are integrity-checked before use.

---

## Key Features

### 1. Multi-Source Hourly Ingestion

**What it does:** Every hour, fetches the previous eight Lahore calendar days and today's hours through the current hour. The lookback overlaps the archive cutoff and provides a full day of context for the 24-hour features. The workflow aligns weather and air quality by timestamp, builds the features, and writes them and the raw data to Hopsworks.

**How it works internally:**
- [`ingestion/openmeteo.py`](ingestion/openmeteo.py) pulls five weather variables (temperature, humidity, precipitation, wind speed, wind direction) and four air-quality variables (US AQI, PM10, PM2.5, UV index) from the **Open-Meteo** archive, forecast and air-quality APIs, time-aligned to the configured timezone.
- [`ingestion/aqicn.py`](ingestion/aqicn.py) fetches the current reading from the nearest **AQICN / WAQI** station and stores it separately as `aqi_aqicn`, for validation and as a fallback. A failed AQICN call is logged and skipped; it never blocks ingestion.
- Rows after the current local hour are dropped, so the pipeline never ingests a future "observation".

**Benefits:** Two independent AQI sources, one clean hourly table, and an ingestion job light enough to run on a free CI runner (it has its own slim `requirements-ingest.txt` with no PyTorch).

### 2. Imputation and Feature Engineering

**What it does:** Turns raw observations into a model-ready table with 24-hour-ahead targets.

**How it works internally** ([`ingestion/features.py`](ingestion/features.py)):

| Step | What happens |
|------|--------------|
| **Reindex** | Sort, de-duplicate on `time`, reindex to a strict hourly grid |
| **Impute** | Carry the last observed input forward for **at most 6 hours**. Leading gaps and hours beyond that limit remain empty. `n_imputed` counts values filled per row |
| **Time features** | `hour`, `day`, `month`, `dayofweek` |
| **Wind as a circle** | `wind_dir_sin`, `wind_dir_cos`, so the model never sees a 359° → 0° jump |
| **Rate of change** | 1-hour and 24-hour differences for AQI, temperature, humidity, wind speed, precipitation |
| **Rolling means** | 6-hour and 24-hour rolling averages for the same five variables |
| **Targets** | Use observed values **24 hours ahead** for the 7 regression targets and for `target_rain` (1 if recorded precipitation ≥ 0.1 mm). Missing observations leave the corresponding targets unlabeled |

The newest 24 hours have no target yet, so they are kept for forecasting only. The model input is **35 features**.

### 3. Backfill

**What it does:** Runs the same feature code over history to build the training set. [`ingestion/backfill.py`](ingestion/backfill.py) fetches in **90-day chunks**, de-duplicates, builds features, and inserts into both the raw and feature groups. Its default end date is *Lahore today − 7 days* because the archive lags real time. The default hourly lookback starts one day earlier to cover the handoff.

### 4. Comparing forecast models

**What it does:** Trains five model families on identical splits and compares every one to a naive baseline.

| Family | Models | Deployable? |
|--------|--------|-------------|
| Baseline | **Naive** (forecast = value 24 h ago) | ✅ (can win if nothing beats it) |
| Classical ML | **Ridge**, **Random Forest**, **Logistic Regression** (rain) | ✅ |
| Deep learning | **LSTM** (24-hour window, one multi-head network) | ✅ |
| Statistical | **SARIMAX** (1,0,1)(1,0,0,24), one per target | Evaluated and reported, **not deployed** |

See [Models & Results](#models--results) for the details and the numbers.

### 5. Validation-Gated Model Registry

**What it does:** For each of the 8 targets, the daily training run picks the best *deployable* model on validation and scores the candidate and latest registered model on the same available validation hours. It registers the candidate when it scores strictly better or the registry confirms there is no existing version. Lookup, download, and scoring failures are logged as `promotion_skipped` for that target. Decisions are written to `training/results/registry_log.csv` and, for registry-enabled runs, to `registry_log` in the Feature Store.

### 6. Four LangGraph Agents

One graph, one shared state, four nodes: **Forecast → Alert → (Report) → Drift**. See [The Agents](#the-agents).

### 7. Drift checks and retraining

PSI-based data drift with **month-matched** reference distributions (so normal seasonal change is not drift), error-ratio-based model drift, a multi-group confirmation rule, and a 24-hour cooldown. See [Drift Agent](#drift-agent).

### 8. Forecast and agent logs

Hopsworks feature groups store forecasts, alerts, reports, LLM calls, drift checks, registry decisions, drift references and shared agent state. See [Data Model](#data-model-feature-groups).

---

## System Architecture

```mermaid
flowchart TB
    subgraph SRC["🌐 Data Sources"]
        OM["Open-Meteo<br/>weather + air quality"]
        AQ["AQICN / WAQI<br/>station AQI"]
    end

    subgraph ING["📥 Ingestion · hourly.yml"]
        FE["Fuse, impute,<br/>engineer features"]
    end

    subgraph HW["🗄️ Hopsworks"]
        FG[("Feature groups<br/>weather_features<br/>weather_raw<br/>aqicn_live")]
        LOGS[("Log groups<br/>forecast_ledger · alerts<br/>weather_reports · agent_calls<br/>drift_log · registry_log<br/>drift_reference")]
        MR[("Model Registry<br/>best_aqi ... best_rain")]
    end

    subgraph TRN["🏋️ Training · train.yml"]
        T["Naive · Ridge · RF · Logistic<br/>LSTM · SARIMAX"]
        G{"Challenger beats<br/>incumbent on<br/>today's validation?"}
    end

    subgraph AGT["🤖 Agent Graph · agents.yml"]
        F["🔮 Forecast"] --> A["🚨 Alert"]
        A -->|"report due?"| R["📰 Report"]
        A --> D["📉 Drift"]
        R --> D
    end

    OM --> FE
    AQ --> FE
    FE --> FG
    FG --> T
    T --> G
    G -->|"yes"| MR
    MR --> F
    FG --> F
    F --> LOGS
    A --> LOGS
    R --> LOGS
    D --> LOGS
    D -. "drift confirmed:<br/>workflow_dispatch" .-> T
```

### Why serverless?

Each pipeline job runs on demand or on a schedule. GitHub Actions provides the runners and keeps the run history. Hopsworks stores the data and model registry.

---

## One Hour in the Life of the System

```mermaid
sequenceDiagram
    autonumber
    participant GH as GitHub Actions
    participant ING as ingestion.hourly
    participant HW as Hopsworks
    participant AG as agents.run (LangGraph)
    participant LLM as Groq LLM
    participant TR as train.yml

    GH->>ING: cron at minute 17
    ING->>ING: fetch 8 days, align, impute, build features
    ING->>HW: insert weather_features, weather_raw, aqicn_live
    GH->>AG: workflow_run (on ingestion success)
    AG->>HW: read latest 48 feature rows and best_* models
    AG->>AG: Forecast node: 24 h ahead for 8 targets
    AG->>HW: write forecast_ledger
    AG->>AG: Alert node: rules check 6 metrics
    alt hazard triggered
        AG->>LLM: prompt (gpt-oss-120b, then gpt-oss-20b)
        LLM-->>AG: JSON for public / sensitive / workers
        Note over AG,LLM: both fail, so use deterministic template
        AG->>HW: write alerts + agent_calls
    end
    opt 07:00 local, new alert, or report missing today
        AG->>LLM: news-style report prompt
        AG->>HW: write weather_reports
    end
    AG->>HW: read drift_reference, forecast_ledger, registry metrics
    AG->>AG: Drift node: PSI + error ratios
    opt drift confirmed and not in cooldown
        AG->>TR: dispatch train.yml via GitHub API
        AG-->>GH: POST ALERT_WEBHOOK_URL
    end
    AG->>HW: write drift_log
```

---

## The Agents

All four agents are nodes of **one** [LangGraph](https://www.langchain.com/langgraph) `StateGraph` ([`agents/graph.py`](agents/graph.py)). On startup, the graph restores the last completed state from `agent_state`, a companion to the Forecast Ledger linked by forecast origin. It uses the restored alerts and last report to route the new run. It rebuilds feature history and model paths each run and saves the new snapshot after the graph and call-log flush succeed.

```mermaid
flowchart LR
    S(["START"]) --> F["🔮 forecast"]
    F --> A["🚨 alert"]
    A --> RT{"route"}
    RT -->|"origin hour = 07<br/>or new alert<br/>or no report yet today"| R["📰 report"]
    RT -->|"otherwise"| D["📉 drift"]
    R --> D
    D --> E(["END"])
```

| Agent | When it runs | What it does |
|-------|--------------|--------------|
| **🔮 Forecast** | Hourly, right after ingestion | Reads the last 48 feature rows, downloads the **latest registered version** of each `best_*` model (with integrity checks and retries), produces the 24-hour-ahead forecast for all 8 targets, clips physically impossible values, and writes the **Forecast Ledger**. |
| **🚨 Alert** | Hourly, after Forecast | Evaluates fixed hazard rules on the forecast. If any trigger, an LLM writes advice for three audiences. It also decides whether the alert is *new* compared with the previous hour. |
| **📰 Weather Report** | Daily at 07:00 local, after any **new** alert, or if no report exists yet today | Writes one 100-130 word news-style report from the forecast and active alerts. |
| **📉 Drift** | Hourly, last in the graph | Runs data drift and model drift checks, logs every check, and on confirmed drift alerts the team and dispatches retraining. A crash inside this node is caught and logged as `drift_action = "error"`; it never takes down the forecast. |

### Alert Agent

Hazard detection is **deliberately not done by the LLM**. [`agents/rules.py`](agents/rules.py) holds the thresholds, so alerts are deterministic and auditable. The LLM only writes the wording.

| Metric | Advisory | Warning | Severe |
|--------|----------|---------|--------|
| **AQI** | ≥ 101 | ≥ 151 | ≥ 201 |
| **Temperature (high)** | ≥ 35 °C | ≥ 40 °C | ≥ 45 °C |
| **Temperature (low)** | ≤ 5 °C | ≤ 0 °C | n/a |
| **Precipitation** | ≥ 2.5 mm | ≥ 7.6 mm | n/a |
| **Humidity** | ≥ 95 % or ≤ 15 % | n/a | n/a |
| **UV index** | ≥ 6 | ≥ 8 | ≥ 11 |
| **Wind speed** | ≥ 30 km/h | ≥ 40 km/h | ≥ 60 km/h |
| **Rain probability** | Above the model's tuned rain threshold (advisory, only if no precipitation alert already fired) | n/a | n/a |

**The three-audience output.** The prompt asks for a JSON object with exactly three keys, and the response is rejected unless all three are non-empty strings:

```json
{
  "public":    "advice for the general public",
  "sensitive": "advice for children, the elderly and people with heart or lung conditions",
  "workers":   "advice for outdoor workers"
}
```

The prompt tells the model to use **only the numbers it is given**, so it cannot invent figures.

### Weather Report Agent

The report prompt is written to stop the usual LLM failure modes: it must stay at 100-130 words, plain text, no headings or bullets, use the weekday exactly as given, and **must not add advice, locations, events, cloud cover or sky conditions** that are not in the data. The prompt also says explicitly that this is a *forecast*, not a measurement.

### LLM Fallback Chain

```mermaid
flowchart LR
    P["Prompt"] --> M1["Groq<br/>openai/gpt-oss-120b"]
    M1 -->|"ok"| OK["✅ Use response"]
    M1 -->|"error / invalid reply"| M2["Groq<br/>openai/gpt-oss-20b"]
    M2 -->|"ok"| OK
    M2 -->|"error / invalid reply"| TPL["📋 Deterministic template"]
    TPL --> OK
```

Each attempt is timed and logged in the **Agent Call Log** (prompt, provider reply, latency in ms, `ok` / `failed`, error text). Empty or invalid replies are logged as failures, with the original reply retained when available. The provider that finally answered (a model name or `template`) is stored with every alert and report.

### Drift Agent

Implemented in [`agents/drift.py`](agents/drift.py). It runs every hour and has two independent detectors.

**Data drift** compares the last **14 days** of live features with the training distribution:
- Metric: **Population Stability Index (PSI)** over 5 quantile bins fixed on the training split.
- The reference is stored **per calendar month**, and the live window is compared against the months it actually falls in. Normal seasonal change therefore does not count as drift.
- 8 features are monitored, split into three groups: **air** (AQI, PM10, PM2.5), **thermal** (temperature, humidity, UV) and **wind** (speed, direction). Precipitation is excluded because most hours are dry, so its quantile bins collapse and PSI cannot move; rain is covered by model drift instead.

**Model drift** compares recent forecast error with the error recorded when the model was registered:
- The Forecast Ledger supplies the model version for each origin. The last **7 days** need at least **48 forecasts per metric** with both actuals and a known validation baseline.
- For regression, take the root mean square of forecast errors normalized by the matching version's `val_rmse`. Wind direction uses angular error. For rain, take the mean squared probability error divided by the corresponding version's `val_brier` for each forecast.
- The resulting ratios trigger at **1.5×** (default), **2.0×** (precipitation) or **3.0×** (rain Brier).

**Confirmation and action:**

```mermaid
flowchart TD
    C["Hourly checks:<br/>PSI per feature + error ratio per metric"] --> M{"Any model metric<br/>over threshold?"}
    M -->|"yes"| CONF["Drift confirmed"]
    M -->|"no"| P{"PSI over 0.75 in all<br/>3 feature groups?"}
    P -->|"yes"| CONF
    P -->|"no"| W["Mark over-threshold PSI rows as 'watch'<br/>no action"]
    CONF --> CD{"Cooldown history available<br/>and no recent dispatch attempt?"}
    CD -->|"unavailable"| BLOCK["action = cooldown_unavailable"]
    CD -->|"recent attempt"| COOL["action = cooldown"]
    CD -->|"clear"| TOKEN{"GH_TOKEN available?"}
    TOKEN -->|"no"| AO["alert_only"]
    TOKEN -->|"yes"| RESERVE{"Cooldown marker recorded?"}
    RESERVE -->|"no"| BLOCK
    RESERVE -->|"yes"| DISP["Dispatch train.yml<br/>+ webhook notification"]
    DISP --> OUT{"Result"}
    OUT -->|"token + success"| RT["retrain_triggered"]
    OUT -->|"API error"| DF["dispatch_failed"]
```

AQI, PM10 and PM2.5 move together, so they count as **one** group, and a single noisy feature never starts a retrain. Every check is written to the Drift Log with its score, threshold and action. The agent also records a separate `retrain_pending` marker before calling GitHub. The marker holds the 24-hour cooldown if the call outcome is uncertain or the final status cannot be logged.

**Don't trust, verify.** The agent ships two calibration tools:

```bash
python -m agents.drift --backtest   # false-alarm rate on historical windows, plus a 2025-vs-2024 null test
python -m agents.drift --control    # inject +1.0 / +1.5 / +2.0 std shifts and check the rule actually fires
```

---

## Models & Results

### Data and split

These benchmark scores come from the saved feature snapshot and predate the latest causal imputation and observed-target changes. A fresh evaluation with the current feature rules is pending.

| | |
|---|---|
| **Rows** | 25,194 hourly records (2024-01-02 → 2026-11-16 at EDA time), 46 columns, **no gaps and no duplicates** |
| **Inputs** | 35 features |
| **Targets** | 8: AQI, temperature, precipitation, humidity, UV, wind speed, wind direction, rain (yes/no) |
| **Split** | Chronological: **70 % train / 10 % validation / 20 % test**, with a **24 h gap** at each boundary |
| **Selection rule** | Best **validation** RMSE (Brier score for rain) among deployable models. Test is reported, never used to choose |
| **Wind direction** | Modelled as `(sin, cos)` and converted back to degrees; scored with **angular** RMSE/MAE |
| **Rain** | Probability model; decision threshold tuned on validation F1 over a 0.05-0.55 grid |

### The deep model

One [`LSTM`](training/lstm.py) serves several targets: a **24-hour window** of all 35 features feeds a 64-unit LSTM with dropout 0.2 and a single linear head producing 6 regression outputs, 2 outputs for wind direction (sin, cos), and 1 rain logit. Loss is MSE plus binary cross-entropy. Adam (lr 1e-3), batch 256, up to 40 epochs, early stopping with patience 6. Features and targets are standardised using training statistics only.

### Test results (RMSE, lower is better)

The model selected on validation is shown in **bold**. The naive baseline repeats the value from 24 hours earlier.

| Target | Naive | Ridge | Random Forest | LSTM | SARIMAX |
|--------|------:|------:|--------------:|-----:|--------:|
| **AQI** | 31.03 | **25.28** | 24.72 | 24.52 | 30.07 |
| **Temperature (°C)** | 2.21 | **2.14** | 2.09 | 2.45 | 2.20 |
| **Precipitation (mm)** | 0.92 | 0.68 | 0.73 | **0.68** | 0.71 |
| **Humidity (%)** | 9.66 | **9.16** | 9.05 | 9.24 | 9.50 |
| **UV index** | 0.58 | 0.58 | **0.59** | 0.80 | 0.58 |
| **Wind speed (km/h)** | 4.02 | **3.20** | 3.33 | 3.19 | 3.32 |
| **Wind direction (°)** | 77.34 | 72.73 | 75.15 | **73.48** | 80.04 |

### Models selected in the saved benchmark

| Target | Selected model | Val RMSE | Test RMSE | Naive test RMSE | Gain vs naive |
|--------|----------------|---------:|----------:|----------------:|--------------:|
| AQI | Ridge | 23.89 | 25.27 | 31.03 | **+18.6 %** |
| Temperature | Ridge | 2.19 | 2.14 | 2.21 | +3.2 % |
| Precipitation | LSTM | 0.44 | 0.68 | 0.92 | **+26.5 %** |
| Humidity | Ridge | 12.11 | 9.16 | 9.66 | +5.2 % |
| UV index | Random Forest | 0.52 | 0.59 | 0.58 | −1.1 % |
| Wind speed | Ridge | 3.36 | 3.20 | 4.02 | **+20.5 %** |
| Wind direction | LSTM | 79.81 | 73.48 | 77.34 | +5.0 % |

**Rain (probability model, LSTM):** validation Brier **0.041**, test Brier **0.091**, test ROC-AUC **0.77**, and at the tuned 0.05 threshold a test recall of **0.70** (precision 0.25, F1 0.37). The model is deliberately tuned to *catch* rain rather than to be precise about it, which suits an advisory use case.

### What the results show

- **The big wins are where persistence is weak:** AQI, wind speed and precipitation, where the value 24 hours ago is a poor guide to tomorrow.
- **Temperature, humidity and UV are strongly daily-cyclic**, so "same hour yesterday" is already hard to beat. The models help a little for temperature and humidity.
- **UV does not beat the naive baseline on the test split** (−1.1 %). That is reported as is. A strong daily cycle makes persistence near-optimal, and the selection rule simply chose the best model *on validation*.
- **Validation picks, test judges.** For example, Random Forest has the lowest *test* error for temperature, but Ridge was chosen because it won on validation. That is the intended behaviour: it keeps test scores an honest estimate.
- **SARIMAX is reported but not deployed** (the code excludes it from the deployable set). It is a per-target statistical baseline, and it did not win validation on any target in the current results.
- The full per-model numbers are in [`training/results/`](training/results/) (`leaderboard.csv`, `classical_regression.csv`, `lstm_regression.csv`, `statistical_regression.csv`, `*_rain.csv`).

### Exploratory data analysis

The [EDA notebook](notebooks/01_eda.ipynb) runs offline from the saved feature cache. It documents missingness, distributions, seasonality, outliers and persistence performance for the six metric groups.

Run `python -m training.explain` to reproduce the [saved-model explanations](notebooks/figures/explainability/feature_importance.png) from `training/models/best/`. They cover standardized Ridge coefficients, Tree SHAP for the UV Random Forest, and LSTM window permutation sensitivity. The [model provenance](notebooks/figures/explainability/model_provenance.json) records the local packaging timestamps and artifact hashes. These explanations cover the eight local packages dated December 3, 2026. Their corresponding Hopsworks registry version IDs are still unverified.

<table>
<tr>
<td width="50%"><img src="notebooks/figures/aqi_bands_by_month.png" alt="AQI category share by month"/><br/><sub><b>AQI category share by month.</b> Winter months are dominated by "Very unhealthy" and "Hazardous" hours.</sub></td>
<td width="50%"><img src="notebooks/figures/wind_rose.png" alt="Wind rose"/><br/><sub><b>Wind rose.</b> Direction and speed distribution for Lahore.</sub></td>
</tr>
<tr>
<td width="50%"><img src="notebooks/figures/hourly_profile.png" alt="Hourly profile"/><br/><sub><b>Hourly profile.</b> The daily cycle that makes persistence hard to beat for UV and temperature.</sub></td>
<td width="50%"><img src="notebooks/figures/correlation.png" alt="Correlation matrix"/><br/><sub><b>Correlations</b> across weather and pollution variables.</sub></td>
</tr>
</table>

---

## Data Model (Feature Groups)

Everything lives in Hopsworks feature groups with `time` as the event time and an `ingested_at` timestamp as the Hudi precombine key, so re-runs update rows instead of duplicating them.

| Feature group | Version | Key | Contents |
|---------------|:-------:|-----|----------|
| `weather_features` | 3 | `time` | Hourly fused features plus 24 h-ahead targets |
| `weather_raw` | 3 | `time` | Raw hourly observations |
| `aqicn_live` | 1 | `time` | Hourly AQICN station reading, for validation and fallback |
| `forecast_ledger` | 1 | `time`, `metric` | **Every forecast:** origin time, target time, metric, value, model, model version |
| `agent_state` | 1 | `city` | Last completed graph state and report, linked to the Forecast Ledger by forecast origin |
| `agent_calls` | 1 | `call_id` | **Every LLM call:** prompt, response, latency, status, error |
| `drift_log` | 1 | `time`, `metric`, `drift_type` | **Every drift check:** score, threshold, action taken |
| `alerts` | 1 | `time`, `metric` | Triggered hazards with text for public, sensitive groups and workers |
| `weather_reports` | 1 | `time` | News-style reports and which provider wrote them |
| `registry_log` | 1 | `time`, `target` | Candidate vs incumbent scores and the promotion decision |
| `drift_reference` | 1 | `feature`, `month` | Training-set bin edges and proportions per calendar month |

To see what is currently stored:

```bash
python check_logs.py        # row counts and latest timestamp for every log group
python check_data.py        # feature/raw ranges, duplicate timestamps, rows without targets
python check_hopsworks.py   # verify credentials and project connection
```

---

## Pipelines & CI/CD

Three GitHub Actions workflows run the whole system:

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| [`hourly.yml`](.github/workflows/hourly.yml) | Cron `17 * * * *` (every hour at :17), manual | Installs the slim ingest requirements and runs `python -m ingestion.hourly` |
| [`agents.yml`](.github/workflows/agents.yml) | **Chained:** runs when `hourly-ingestion` completes successfully, or manually | Installs CPU PyTorch and requirements, runs `python -m agents.run` |
| [`train.yml`](.github/workflows/train.yml) | Cron `43 21 * * *` (daily, 02:43 Pakistan time), manual, **or dispatched by the Drift Agent** | Runs `python -m training.train --refresh` |

```mermaid
flowchart LR
    CRON1["⏰ :17 every hour"] --> H["hourly-ingestion"]
    H -->|"workflow_run<br/>on success"| AG["agents"]
    CRON2["⏰ daily 21:43 UTC"] --> TR["train"]
    AG -. "drift confirmed:<br/>workflow_dispatch" .-> TR
    TR -->|"promote if better"| MR[("Model Registry")]
    MR --> AG
```

Details worth knowing:

- **Chaining, not clock-guessing.** The agent run starts *after* ingestion succeeds instead of being scheduled a few minutes later and hoping.
- **No overlapping runs.** Each workflow has a `concurrency` group with `cancel-in-progress: false`, so a slow run finishes before the next one starts.
- **Timeouts** protect your free minutes: 20 min for ingestion, 30 for agents, 90 for training.
- **Retraining is closed-loop.** The Drift Agent calls the GitHub API (`POST /actions/workflows/train.yml/dispatches`) with the workflow's `GITHUB_TOKEN`, which is why `agents.yml` has `actions: write` permission. At most once per 24 hours.

---

## 📁 Folder Structure

```
AgentWeather/
│
├── .github/workflows/
│   ├── hourly.yml                 # hourly ingestion (cron :17)
│   ├── agents.yml                 # agent graph, chained after ingestion
│   └── train.yml                  # daily training + drift-dispatched retraining
│
├── ingestion/                     # 📥 Stage 1: data + features
│   ├── openmeteo.py               #   Open-Meteo weather + air-quality clients
│   ├── aqicn.py                   #   AQICN / WAQI station client
│   ├── features.py                #   imputation, features, 24 h targets
│   ├── hourly.py                  #   hourly pipeline entry point
│   ├── backfill.py                #   historical backfill (90-day chunks)
│   └── store.py                   #   Hopsworks login, feature groups, insert retry
│
├── training/                      # 🏋️ Stage 2: models + registry
│   ├── data.py                    #   load, time-based split, wind direction helpers
│   ├── compare.py                 #   naive vs Ridge vs Random Forest / Logistic
│   ├── lstm.py                    #   multi-head LSTM
│   ├── statistical.py             #   SARIMAX (24 h season, Kalman-filtered forecasts)
│   ├── train.py                   #   orchestration + validation-gated registry push
│   ├── predict.py                 #   save/load/run any model folder; used by Forecast Agent
│   ├── reference.py               #   drift reference distributions (per calendar month)
│   ├── metrics.py                 #   RMSE/MAE/R², angular wind metrics, rain metrics
│   ├── leaderboard.py             #   merge all results, pick best per target
│   └── results/                   #   per-model score CSVs, leaderboard, registry log
│
├── agents/                        # 🤖 Stage 3: LangGraph layer
│   ├── graph.py                   #   the graph, prompts, templates, routing
│   ├── rules.py                   #   hazard thresholds
│   ├── drift.py                   #   data + model drift, actions, backtest/control
│   ├── llm.py                     #   Groq client + model fallback chain
│   ├── logs.py                    #   ledger / alerts / reports / drift / call log writers
│   └── run.py                     #   entry point used by CI
│
├── notebooks/
│   ├── 01_eda.ipynb               #   exploratory analysis
│   └── figures/                   #   exported plots + naive baseline scores
│
├── dashboard/                     # Streamlit dashboard and offline snapshot
├── config.py                      #   city, coordinates, timezone, env keys, LLM models
├── find_station.py                #   find the nearest AQICN station
├── check_data.py / check_logs.py / check_hopsworks.py   # diagnostics
├── requirements.txt               #   full stack (training + agents)
├── requirements-ingest.txt        #   slim stack for hourly ingestion
└── README.md
```

---

## Codebase Tour

*How to read this repo, in order:*

**Stop 1: [`config.py`](config.py) (2 min).** City, coordinates, timezone, environment keys and the ordered LLM model list. Everything else imports from here.

**Stop 2: [`ingestion/features.py`](ingestion/features.py) (10 min).** The heart of the data side. Read `impute()` then `build_features()`. This is where `TARGET_SRC` defines the 8 targets and where the 24-hour shift happens.

**Stop 3: [`ingestion/hourly.py`](ingestion/hourly.py) and [`store.py`](ingestion/store.py) (10 min).** How one hour of data becomes rows in three feature groups, and how the retry helpers keep a flaky connection from failing a run.

**Stop 4: [`training/data.py`](training/data.py) then [`train.py`](training/train.py) (20 min).** The split with its 24-hour gaps, then `pick_winners()` → `build()` → `score()` → registry decision. `score()` is where the rain threshold is tuned.

**Stop 5: [`training/predict.py`](training/predict.py) (10 min).** The model folder contract: `manifest.json` plus `model.joblib` or `lstm.pt` + `lstm_meta.json`. One `predict()` handles every model kind, and `forecast()` refuses to run if the feature rows have time gaps.

**Stop 6: [`agents/graph.py`](agents/graph.py) (20 min).** The graph, the prompts, the templates and the routing function. Then [`rules.py`](agents/rules.py) for thresholds and [`llm.py`](agents/llm.py) for the fallback chain.

**Stop 7: [`agents/drift.py`](agents/drift.py) (20 min).** Its docstring explains the full policy. Read `apply_actions()` for the confirmation, cooldown and dispatch logic.

---

## Installation

### Prerequisites

- **Python 3.12** (what CI uses)
- A free [Hopsworks](https://www.hopsworks.ai/) account and API key
- An [AQICN / WAQI](https://aqicn.org/data-platform/token/) token
- A [Groq](https://console.groq.com/) API key (free tier is enough)
- Optional: a GPU is **not** needed; CI uses CPU-only PyTorch

### Setup

```bash
git clone https://github.com/MianDaniyalHassan/AgentWeather.git
cd AgentWeather
python -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

For ingestion only (no PyTorch, no LangGraph):

```bash
pip install -r requirements-ingest.txt
```

---

## Configuration

### Environment variables

| Variable | Required | Used by | Purpose |
|----------|:--------:|---------|---------|
| `HOPSWORKS_API_KEY` | ✅ | everything | Feature Store and Model Registry access |
| `HOPSWORKS_PROJECT` | ✅ | everything | Hopsworks project name |
| `AQICN_TOKEN` | ✅ | ingestion | WAQI API token |
| `AQICN_STATION` | optional | ingestion | Station uid; if unset, the nearest station to `LAT`/`LON` is used |
| `GROQ_API_KEY` | ✅ | agents | LLM for alerts and reports (templates are used if it fails) |
| `ALERT_WEBHOOK_URL` | optional | drift agent | Slack / Discord-style webhook for drift notifications |
| `GH_TOKEN` | optional | drift agent | Lets the Drift Agent dispatch `train.yml`. Without it, drift is `alert_only` |
| `GITHUB_REPOSITORY` | optional | drift agent | Defaults to `MianDaniyalHassan/AgentWeather`. Set this on forks |

### GitHub Actions secrets

For a fork, add these under **Settings → Secrets and variables → Actions**:

`HOPSWORKS_API_KEY` · `HOPSWORKS_PROJECT` · `AQICN_TOKEN` · `GROQ_API_KEY` · `ALERT_WEBHOOK_URL` *(optional)*

`GITHUB_TOKEN` is provided automatically. Then enable the three workflows in the **Actions** tab and run **hourly-ingestion** once manually to start the chain.

### Tunable constants

| Constant | File | Default | What it controls |
|----------|------|---------|------------------|
| `CITY`, `LAT`, `LON`, `TIMEZONE` | `config.py` | Lahore | Which city is forecast |
| `LLM_MODELS` | `config.py` | `gpt-oss-120b`, `gpt-oss-20b` | LLM fallback order |
| `MAX_GAP_HOURS` | `ingestion/features.py` | `6` | Maximum hours to carry an observed input forward |
| `RAIN_THRESHOLD_MM` | `ingestion/features.py` | `0.1` | What counts as "rain" |
| `TEST_FRAC` / `VAL_FRAC` / `GAP` | `training/data.py` | `0.2` / `0.1` / `24` | Split sizes and boundary gap |
| `SEQ`, `HIDDEN`, `PATIENCE` | `training/lstm.py` | `24`, `64`, `6` | LSTM window, size, early stopping |
| `PSI_THRESHOLD`, `PSI_MIN_GROUPS` | `agents/drift.py` | `0.75`, `3` | Data drift trigger |
| `RATIO` | `agents/drift.py` | `1.5` / `2.0` / `3.0` | Model drift multipliers (default / precip / rain) |
| `COOLDOWN_H` | `agents/drift.py` | `24` | Minimum hours between retrain triggers |
| `REPORT_HOUR` | `agents/graph.py` | `7` | Local hour of the daily report |

---

## Technologies

| Technology | Why it was chosen | Tradeoffs |
|------------|-------------------|-----------|
| **Open-Meteo** | Free, keyless, with archive, forecast **and** air-quality endpoints at hourly resolution. One source gives a clean 2-year backfill | Modelled air quality rather than a sensor, hence the AQICN cross-check |
| **AQICN / WAQI** | Real station readings for validation and fallback | Needs a token; station coverage varies by city |
| **Hopsworks** | Feature store + model registry + Hudi time-travel in one free tier | Login and ingestion can be slow or flaky, hence the retry helpers |
| **LangGraph** | Explicit graph, typed shared state and conditional routing, which fits the "forecast → alert → maybe report → drift" flow | More structure than a plain function chain would need |
| **Groq** | Fast, free-tier LLM inference for short structured outputs | Rate limits and occasional failures, hence the three-level fallback |
| **scikit-learn** | Ridge, Random Forest and Logistic are strong, fast baselines on tabular features | Cannot model sequences natively |
| **PyTorch** | The multi-head LSTM sharing one network across targets | Heavy install; CI uses the CPU wheel |
| **statsmodels** | SARIMAX with a 24 h season as the statistical family | Slow to refit, so parameters are fitted once on the last 60 days of training data and then Kalman-filtered |
| **GitHub Actions** | Scheduler and compute in one place, free for public repos | Cron can drift by a few minutes, hence the chained workflow design |

---

## Engineering Decisions

**1. Rules decide, LLMs phrase.** Hazard detection lives in plain Python thresholds, never in a prompt. The LLM receives *already triggered* hazards and is told to use only the numbers provided. That keeps the hazard decision reproducible. The graph validates the reply format and has a fallback for invalid responses.

**2. Reports have a fallback.** The graph tries two models and validates the JSON. If both attempts fail, it uses a template and records the provider failures in the call log.

**3. Start with yesterday as the baseline.** Persistence is included in every comparison and can win a registry slot if it has the best validation score.

**4. Promotion is judged on today's validation window.** Because the split moves forward every day, a model's old validation score is not comparable to a new one. The pipeline therefore re-scores the incumbent on the *current* validation set before deciding.

**5. Seasonality is not drift.** The reference distribution is stored per calendar month. Without it, every autumn would look like a catastrophe compared with a training set dominated by other seasons.

**6. Require agreement before retraining.** Data drift only confirms when **all three** feature groups cross the PSI threshold, because AQI/PM10/PM2.5 are highly correlated and would otherwise count three times. A 24-hour cooldown stops repeated triggers.

**7. Wind direction gets circular treatment.** It is fed to models as `(sin, cos)`, predicted as `(sin, cos)` and converted back to degrees, and scored with angular error, so 359° vs 1° counts as 2° off, not 358°.

**8. Split the dependencies.** Ingestion runs 24 times a day, so it installs only `pandas`, `requests`, `hopsworks`, `pyarrow` and friends. Torch and LangGraph are installed only where they are needed.

---

## Known Limitations

- **The public forecast is stale while Hopsworks rejects writes.** Vercel still displays hourly inputs when GitHub Actions publishes them. The Streamlit demo uses a saved forecast and clearly labeled simulated failure and drift events.
- **UV forecasts do not beat the naive baseline** on the test split (see [results](#models--results)).
- **Wind direction is hard.** Errors of 70°+ are only a small improvement over persistence; a circular quantity this noisy at 24 h is intrinsically difficult.
- **Rain is an imbalanced problem.** Most hours are dry, so precision is low (0.25) even though recall is good (0.70).
- **One city per deployment.** The coordinates are configurable, but the LLM prompts and report text currently say "Lahore, Pakistan" explicitly (`agents/graph.py`), so a relocated fork should update those strings.
- **`OPENWEATHER_API_KEY` is read in `config.py` but not used.** The pipeline relies on Open-Meteo and AQICN.
- **Model drift needs history.** It waits for at least 48 scored forecasts in the 7-day window before it can judge a metric.

---

## FAQ

<details>
<summary><b>Why Open-Meteo instead of OpenWeather?</b></summary>
<br/>
Open-Meteo provides keyless hourly archive, forecast and air-quality endpoints from the same API family, which made a clean multi-year backfill possible. AQICN is added as an independent station-based AQI source.
</details>

<details>
<summary><b>Why does Ridge win so often over the LSTM?</b></summary>
<br/>
The features already contain 1-hour and 24-hour differences and 6-hour and 24-hour rolling means, which hand a linear model most of the temporal information. With ~2 years of hourly data, a regularised linear model is hard to beat for several targets, and the selection rule is purely validation-based, so whichever model wins gets deployed.
</details>

<details>
<summary><b>Why isn't SARIMAX deployed?</b></summary>
<br/>
It is trained and reported as the statistical family, but it is excluded from deployment (see <code>DEPLOYABLE</code> in <code>training/train.py</code>). It is one univariate model per target and does not use the engineered features, and in the current results it did not win validation on any target.
</details>

<details>
<summary><b>What happens if Groq is down?</b></summary>
<br/>
The graph tries <code>openai/gpt-oss-120b</code>, then <code>openai/gpt-oss-20b</code>, then a deterministic template. Alerts and reports are still produced and stored, with <code>provider = template</code>, and the failed attempts are in the Agent Call Log.
</details>

<details>
<summary><b>Can I use it for another city?</b></summary>
<br/>
Yes, mostly: change <code>CITY</code>, <code>LAT</code>, <code>LON</code>, <code>TIMEZONE</code> in <code>config.py</code>, set a nearby <code>AQICN_STATION</code>, re-run the backfill and training, and update the hard-coded "Lahore, Pakistan" strings in the prompts and templates in <code>agents/graph.py</code>. The alert thresholds in <code>agents/rules.py</code> may also need adjusting for your climate.
</details>

<details>
<summary><b>What if I have no <code>GH_TOKEN</code> or webhook?</b></summary>
<br/>
Drift is still detected and logged. Without <code>GH_TOKEN</code> the action is <code>alert_only</code> (no automatic retrain); without <code>ALERT_WEBHOOK_URL</code> the alert is just printed in the run log.
</details>

<details>
<summary><b>How do I check the drift thresholds are sensible?</b></summary>
<br/>
Run <code>python -m agents.drift --backtest</code> to see how often the rule would have fired on past windows, and <code>python -m agents.drift --control</code> to inject artificial shifts and confirm it fires when it should.
</details>

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `hopsworks login failed ... retry` | Transient Hopsworks or network issue | Wait; the client retries 5 times with doubling backoff |
| `aqicn failed` in ingestion logs | Bad token, no station data, or API hiccup | Harmless (ingestion continues). Check `AQICN_TOKEN`; run `find_station.py` to pick a better station |
| `data drift skipped (run python -m training.reference first?)` | `drift_reference` group is empty | Run a full `python -m training.train --refresh` (it writes the reference) |
| `model drift waiting for 48 scored forecasts` | Not enough forecast history yet | Normal on a fresh deployment; wait for the ledger to fill |
| `incomplete hourly input window` | The newest origin lacks a complete LSTM input window | Run the hourly workflow again, or backfill the gap |
| Drift action is `alert_only` | No `GH_TOKEN` available | Run via the Actions workflow (which passes `GITHUB_TOKEN`) or set `GH_TOKEN` |
| Drift action is `dispatch_failed` | Token lacks `actions: write`, or wrong repo/branch | Check the workflow permissions and `GITHUB_REPOSITORY` |
| Report says `template` provider | Both Groq models failed | Check `GROQ_API_KEY` and the Agent Call Log for the error text |
| Training says `local_only` in the registry log | Ran with `--no-registry` | Run without that flag to register models |

---

## Roadmap

**Phase 1: Serving layer**
- [x] Deploy the Vercel dashboard with public input and forecast feeds
- [x] Keep Streamlit as an offline demo with simulated drift and failed LLM calls
- [ ] Verify fresh forecast publication, history and forecast-versus-actual comparisons
- [ ] Verify that successful nightly training refreshes Models and Research on Vercel

**Phase 2: Explainability**
- [x] Standardized Ridge coefficients and Tree SHAP for the UV Random Forest
- [x] LSTM window permutation explanations for precipitation, rain and wind direction

**Phase 3: Better forecasts**
- [ ] Multi-horizon output (e.g. +6 h, +12 h, +24 h) instead of one 24 h point
- [ ] Prediction intervals alongside point forecasts
- [ ] Revisit UV and wind direction, where learned models barely beat (or lose to) persistence
- [ ] Feed forecast-model weather (e.g. Open-Meteo forecast fields) as inputs

**Phase 4: Platform**
- [ ] Parameterise the city and prompts fully (no hard-coded "Lahore")
- [ ] `.env.example` and a one-command bootstrap script
- [ ] Unit tests and a CI check on pull requests

---

## Contributing

1. Fork, then branch (`feat/your-feature`).
2. Read the [Codebase Tour](#codebase-tour). It takes about 90 minutes to full context.
3. Keep detection rules in `agents/rules.py` and keep LLM calls going through `agents/llm.py`, so they stay logged and fall back safely.
4. If you change features, remember the hourly job, the backfill and the training pipeline all share `ingestion/features.py`.
5. **Never commit** API keys or your `.env`.
6. Open a PR describing what changed in the pipeline and why.

---

## License

MIT License. Free to use, modify and distribute with attribution. See [`LICENSE`](LICENSE).

---

## Author

**Mian Daniyal Hassan**

[github.com/MianDaniyalHassan](https://github.com/MianDaniyalHassan)

I built AgentWeather as part of the **10Pearls SHINE Internship, Cohort 10 (2026)**.
