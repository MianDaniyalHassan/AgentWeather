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

async function mockFeeds(page: Page, inputPayload?: unknown, forecastPayload?: unknown) {
  await page.clock.setFixedTime(new Date(now));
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
  await expect(page.getByRole("heading", { name: "Lahore" })).toBeVisible();
  await expect(page.getByText(/API inputs through .*11 Dec 2026.*17:00 PKT/)).toBeVisible();
  await expect(page.getByRole("strong").filter({ hasText: "146 US AQI" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Archived model forecast" })).toBeVisible();
  await expect(page.getByText(/Valid 17 Nov 2026/)).toBeVisible();
  await page.getByLabel("Metric").selectOption("temp");
  await expect(page.getByLabel("Temperature chart")).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);
});

test("fresh forecast and actual activity render independently of inputs", async ({ page }) => {
  await mockFeeds(page, inputs, forecast);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Latest model forecast" })).toBeVisible();
  await expect(page.locator(".forecast-metrics dd")).toHaveCount(8);
  await expect(page.getByText("24-hour model prediction")).toBeVisible();
  await expect(page.locator(".recharts-reference-dot-dot")).toBeVisible();
  await page.getByRole("link", { name: "View guidance" }).click();
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await page.getByText("General public", { exact: true }).click();
  await expect(page.getByText("Sample public guidance.")).toBeVisible();
  await expect(page.getByText("Sample failure")).toBeVisible();
  await expect(page.getByText("0.200")).toBeVisible();
});

test("malformed hourly data does not prevent a valid forecast", async ({ page }) => {
  await mockFeeds(page, { history: [] }, forecast);
  await page.goto("/");
  await expect(page.getByText("Hourly inputs unavailable")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Latest model forecast" })).toBeVisible();
});

test("visible dashboard refreshes the individual feeds", async ({ page }) => {
  let nextInput = inputs;
  await page.clock.install({ time: new Date(now) });
  await page.route("https://raw.githubusercontent.com/**/dashboard-forecast/latest.json", (route) =>
    route.fulfill({ json: { forecast: "incomplete" }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await page.route("https://raw.githubusercontent.com/**/dashboard-inputs/latest.json", (route) =>
    route.fulfill({ json: nextInput, headers: { "Access-Control-Allow-Origin": "*" } }));
  await page.goto("/");
  await expect(page.getByRole("strong").filter({ hasText: "146 US AQI" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Archived model forecast" })).toBeVisible();
  nextInput = { ...inputs, history: [...history.slice(0, 1), { ...history[1], aqi: 157 }] };
  await page.clock.fastForward(300_001);
  await expect(page.getByRole("strong").filter({ hasText: "157 US AQI" })).toBeVisible();
});

test("stale input, stale forecast and research remain readable", async ({ page }) => {
  const staleHistory = history.map((row) => ({ ...row, time: row.time.replace("12-11", "12-10") }));
  await mockFeeds(page, { ...inputs, history: staleHistory }, {
    ...forecast, origin_time: "2026-12-10T17:00:00", target_time: origin,
  });
  await page.goto("/");
  await expect(page.getByText(/Last available API inputs .*10 Dec 2026/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Archived model forecast" })).toBeVisible();
  await page.getByRole("link", { name: "Research" }).click();
  await expect(page.getByRole("heading", { name: "24-hour persistence baseline" })).toBeVisible();
  const figure = page.getByRole("img", { name: "Average by hour chart for Lahore" });
  await expect.poll(() => figure.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByText("Air quality · Standardized Ridge coefficients").click();
  await expect(page.getByText("us_aqi", { exact: true })).toBeVisible();
});
