import { expect, test, type Page } from "@playwright/test";

const now = "2026-12-11T12:30:00Z";
const origin = "2026-12-11T17:00:00";
const history = [
  { time: "2026-12-11T16:00:00", aqi: 142, temp: 18, precip: 0, humidity: 78, uv: 0, wind_speed: 6, wind_dir: 280 },
  { time: origin, aqi: 146, temp: 16, precip: 0, humidity: 85, uv: 0, wind_speed: 4, wind_dir: 298 },
];
const inputs = { city: "Lahore", timezone: "Asia/Karachi", history };
const forecast = {
  ...inputs,
  origin_time: origin,
  target_time: "2026-12-12T17:00:00",
  forecast: { aqi: 148, temp: 15.7, rain: 0.014, humidity: 85, precip: 0.01, uv: 0, wind_speed: 4.4, wind_dir: 298 },
  report: "A sample published model run.",
  report_provider: "template",
  alerts: [{ metric: "aqi", level: "advisory", forecast_value: 148, threshold: 101, direction: "above" }],
  alert_guidance: { public: "Sample public guidance." },
  drift_events: [{ time: origin, metric: "aqi", kind: "data", score: 0.2, threshold: 0.5, action: "none" }],
  failed_llm_calls: [{ time: origin, agent: "report", provider: "sample", latency_ms: 100, failure: "Sample failure", fallback: "template" }],
};

type Conclusion = "success" | "failure" | "skipped";
const ghRuns = (conclusion: Conclusion, count = 3) => ({
  workflow_runs: Array.from({ length: count }, (_, i) => ({
    id: 100 + i, run_number: 50 - i, status: "completed", conclusion,
    created_at: new Date(Date.parse(now) - (i + 1) * 3_600_000).toISOString(),
    updated_at: new Date(Date.parse(now) - (i + 1) * 3_600_000 + 300_000).toISOString(),
    html_url: "https://github.com/example/run/" + (100 + i),
  })),
});
const healthyActions = { hourly: "success", agents: "success", train: "success", ingestStep: "success" } as const;

async function mockActions(page: Page, actions: { hourly: Conclusion; agents: Conclusion; train: Conclusion; ingestStep: Conclusion } = healthyActions) {
  await page.route("https://api.github.com/**", (route) => {
    const url = route.request().url();
    const body = url.includes("/jobs")
      ? { jobs: [{ steps: [
        { name: 'Run python -m ingestion.hourly --dashboard-inputs "$RUNNER_TEMP/dashboard-inputs.json"', status: "completed", conclusion: actions.ingestStep },
        { name: "Publish hourly Open-Meteo inputs", status: "completed", conclusion: "success" },
      ] }] }
      : ghRuns(url.includes("hourly.yml") ? actions.hourly : url.includes("agents.yml") ? actions.agents : actions.train);
    return route.fulfill({ json: body, headers: { "Access-Control-Allow-Origin": "*" } });
  });
}

async function mockFeeds(page: Page, inputPayload?: unknown, forecastPayload?: unknown) {
  await page.clock.setFixedTime(new Date(now));
  await mockActions(page);
  for (const [branch, body] of [["dashboard-inputs", inputPayload], ["dashboard-forecast", forecastPayload]] as const) {
    await page.route(`https://raw.githubusercontent.com/**/${branch}/latest.json`, (route) =>
      body === undefined
        ? route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*" } })
        : route.fulfill({ json: body, headers: { "Access-Control-Allow-Origin": "*" } }),
    );
  }
}

test("fresh API inputs remain visible while the forecast is archived", async ({ page }) => {
  await mockFeeds(page, inputs);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Right now in Lahore" })).toBeVisible();
  await expect(page.getByText("Measured at 5 pm")).toBeVisible();
  await expect(page.getByRole("strong").filter({ hasText: "146 AQI" })).toBeVisible();
  await expect(page.getByText("Unhealthy for sensitive groups").first()).toBeVisible();
  await expect(page.getByText(/Waiting for a new forecast/)).toBeVisible();
  await expect(page.getByText(/from our saved copy/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Forecast for Tue 17 Nov/ })).toBeVisible();
  await expect(page.getByText(/Old forecast · made \d+ days ago/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Heads up/ })).toHaveCount(0);
  await page.getByLabel("Show").selectOption("temp");
  await expect(page.getByLabel("Temperature chart")).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);
});

test("fresh forecast and actual activity render independently of inputs", async ({ page }) => {
  await mockFeeds(page, inputs, forecast);
  await page.goto("/");
  await expect(page.getByText("New forecast")).toBeVisible();
  await expect(page.getByText(/Everything is up to date/)).toBeVisible();
  await expect(page.locator(".forecast-metrics > div")).toHaveCount(8);
  await expect(page.locator(".chart-legend").getByText("Forecast")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Heads up for Sat 12 Dec, 5 pm" })).toBeVisible();
  await expect(page.getByText("Sample public guidance.")).toBeVisible();
  await expect(page.getByText("A sample published model run.")).toBeVisible();
  await page.getByRole("link", { name: "See how it works" }).click();
  await expect(page.getByRole("heading", { name: "How AgentWeather works" })).toBeVisible();
  await expect(page.getByText(/Everything is working/)).toBeVisible();
  await expect(page.getByText("Sample failure")).toBeVisible();
  await expect(page.getByText("0.200")).toBeVisible();
});

test("malformed hourly data does not prevent a valid forecast", async ({ page }) => {
  await mockFeeds(page, { history: [] }, forecast);
  await page.goto("/");
  await expect(page.getByText("Readings are not available right now")).toBeVisible();
  await expect(page.getByText("New forecast")).toBeVisible();
});

test("visible dashboard refreshes the individual feeds", async ({ page }) => {
  let nextInput = inputs;
  await page.clock.install({ time: new Date(now) });
  await page.route("https://raw.githubusercontent.com/**/dashboard-forecast/latest.json", (route) =>
    route.fulfill({ json: { forecast: "incomplete" }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await page.route("https://raw.githubusercontent.com/**/dashboard-inputs/latest.json", (route) =>
    route.fulfill({ json: nextInput, headers: { "Access-Control-Allow-Origin": "*" } }));
  await page.goto("/");
  await expect(page.getByRole("strong").filter({ hasText: "146 AQI" })).toBeVisible();
  await expect(page.getByText(/Old forecast/)).toBeVisible();
  nextInput = { ...inputs, history: [...history.slice(0, 1), { ...history[1], aqi: 157 }] };
  await page.clock.fastForward(300_001);
  await expect(page.getByRole("strong").filter({ hasText: "157 AQI" })).toBeVisible();
});

test("stale input, stale forecast and research remain readable", async ({ page }) => {
  const staleHistory = history.map((row) => ({ ...row, time: row.time.replace("12-11", "12-10") }));
  await mockFeeds(page, { ...inputs, history: staleHistory }, {
    ...forecast, origin_time: "2026-12-10T17:00:00", target_time: origin,
  });
  await page.goto("/");
  await expect(page.getByText(/Last measured \d+ hours ago/)).toBeVisible();
  await expect(page.getByText(/Old forecast · made \d+ hours ago/)).toBeVisible();
  await expect(page.getByText(/New weather readings have also stopped/)).toBeVisible();
  await page.getByRole("link", { name: "Research" }).click();
  await expect(page.getByRole("heading", { name: "Which model forecasts best?" })).toBeVisible();
  await expect(page.locator(".chosen-list li")).toHaveCount(8);
  await expect(page.getByRole("heading", { name: "Lahore's weather in six facts" })).toBeVisible();
  await expect(page.locator(".chapter")).toHaveCount(6);
  await expect(page.locator("#fact-3")).toContainText("53%");
  await page.getByRole("group", { name: "Reading for the daily chart" }).getByRole("button", { name: "Temperature" }).click();
  await expect(page.getByRole("img", { name: "Temperature through an average day" })).toBeVisible();
  await page.getByText("Show the 10 charts from the EDA notebook").click();
  const figure = page.getByRole("img", { name: "A normal day chart for Lahore" });
  await figure.scrollIntoViewIfNeeded(); // charts load lazily, when they scroll into view
  await expect.poll(() => figure.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByText("Air quality · Ridge", { exact: true }).click();
  await expect(page.locator("details[open] .bar-name").filter({ hasText: "Air quality now" }).first()).toBeVisible();
});

test("a stale forecast keeps its history and compares it with what happened", async ({ page }) => {
  await mockFeeds(page, inputs, {
    ...forecast, origin_time: "2026-12-10T18:00:00", target_time: "2026-12-11T18:00:00",
    previous_forecasts: [{
      origin_time: "2026-12-10T16:00:00", target_time: "2026-12-11T16:00:00",
      forecast: { ...forecast.forecast, aqi: 139 }, alerts: [],
    }],
  });
  await page.goto("/");
  await expect(page.getByText(/Waiting for a new forecast/)).toBeVisible();
  await expect(page.getByText(/Fresh weather readings still arrive every hour/)).toBeVisible();
  await expect(page.getByRole("link", { name: "See what’s working" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Fri 11 Dec, 4 pm" });
  await expect(row).toContainText("139 US AQI");
  await expect(row).toContainText("142 US AQI");
  await expect(row).toContainText("3 US AQI");
});

test("pipeline page explains a Hopsworks outage in plain words", async ({ page }) => {
  await mockFeeds(page, inputs);
  await page.unroute("https://api.github.com/**");
  await mockActions(page, { hourly: "failure", agents: "skipped", train: "failure", ingestStep: "failure" });
  await page.goto("/status/");
  await expect(page.getByRole("heading", { name: "How AgentWeather works" })).toBeVisible();
  await expect(page.getByText(/Step 2, “Save it in Hopsworks”, is not working/)).toBeVisible();
  await expect(page.getByText(/Hopsworks is not accepting new data/)).toBeVisible();
  await expect(page.getByText(/failed at least 3 times in a row/)).toBeVisible();
  await expect(page.getByText(/forecast helpers only start after step 2/)).toBeVisible();
  await expect(page.getByText(/Showing the last forecast we have/)).toBeVisible();
  await expect(page.getByText(/last training run stopped with an error/)).toBeVisible();
  await expect(page.getByText(/Nothing to show yet/)).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);
});

test("models page compares every model and switches scores", async ({ page }) => {
  await mockFeeds(page, inputs);
  await page.goto("/");
  await page.getByRole("link", { name: "Models" }).click();
  await expect(page.getByRole("heading", { name: "Model comparison" })).toBeVisible();
  await expect(page.locator("#models-fact-1")).toContainText("6 of 7");
  await expect(page.locator("#models-fact-3")).toContainText("18.6%");
  await page.getByRole("group", { name: "Forecast to compare" }).getByRole("button", { name: "Wind speed" }).click();
  await expect(page.locator("#models-fact-3")).toContainText("20.5%");
  await expect(page.locator("#models-fact-4")).toContainText("70%");
  const aqi = page.locator(".score-table tbody tr").filter({ hasText: "Air quality" });
  await expect(aqi.locator("td.best")).toContainText("24.52 AQI");
  await expect(aqi.locator("td.chosen")).toContainText("25.27 AQI");
  await page.getByRole("button", { name: "How much it explains (R²)" }).click();
  await expect(aqi.locator("td.best")).toContainText("0.536");
  await page.getByRole("button", { name: "Validation data (used to choose)" }).click();
  await expect(aqi.locator("td.best")).toContainText("0.849");
  await expect(page.getByText(/retraining found no model that beat the saved ones/)).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);
});

test("theme follows the system setting and the toggle remembers a choice", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await mockFeeds(page, inputs);
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
});
