import { z } from "zod";

export const source = "https://raw.githubusercontent.com/MianDaniyalHassan/AgentWeather";
export const metrics = {
  aqi: { label: "Air quality", unit: "US AQI" },
  temp: { label: "Temperature", unit: "°C" },
  rain: { label: "Rain chance", unit: "%" },
  humidity: { label: "Humidity", unit: "%" },
  precip: { label: "Precipitation", unit: "mm" },
  uv: { label: "UV index", unit: "" },
  wind_speed: { label: "Wind speed", unit: "km/h" },
  wind_dir: { label: "Wind direction", unit: "°" },
} as const;

export type Metric = keyof typeof metrics;
export const metricKeys = Object.keys(metrics) as Metric[];
export const inputMetrics = metricKeys.filter((key) => key !== "rain");

export function timeValue(value: string) {
  const offset = /(?:z|[+-]\d{2}:?\d{2})$/i.test(value) ? "" : "+05:00";
  return Date.parse(value + offset);
}

const timestamp = z.iso.datetime({ local: true, offset: true }).refine((value) => Number.isFinite(timeValue(value)));
const nullableMetric = z.number().nullable();
const reading = z.object({
  time: timestamp,
  aqi: nullableMetric,
  temp: nullableMetric,
  humidity: nullableMetric,
  precip: nullableMetric,
  uv: nullableMetric,
  wind_speed: nullableMetric,
  wind_dir: nullableMetric,
});

const inputSchema = z.object({
  city: z.literal("Lahore"),
  timezone: z.literal("Asia/Karachi"),
  history: z.array(reading).min(1),
});

const forecastValues = z.object({
  aqi: z.number(), temp: z.number(), rain: z.number(), humidity: z.number(),
  precip: z.number(), uv: z.number(), wind_speed: z.number(), wind_dir: z.number(),
});

const pastForecast = z.object({
  origin_time: timestamp,
  target_time: timestamp,
  forecast: forecastValues,
  alerts: z.array(z.object({ metric: z.string(), level: z.string() })).default([]),
});

const forecastSchema = inputSchema.extend({
  origin_time: timestamp,
  target_time: timestamp,
  forecast: forecastValues,
  report: z.string(),
  report_provider: z.string().optional(),
  alert_provider: z.string().optional(),
  alerts: z.array(z.object({
    metric: z.enum(metricKeys), level: z.string(), forecast_value: z.number(),
    threshold: z.number(), direction: z.enum(["above", "below"]),
  })).default([]),
  alert_guidance: z.object({
    public: z.string().optional(), sensitive: z.string().optional(), workers: z.string().optional(),
  }).default({}),
  failed_llm_calls: z.array(z.object({
    time: timestamp, agent: z.string(), provider: z.string(), latency_ms: z.number(),
    failure: z.string(), fallback: z.string(),
  })).default([]),
  drift_events: z.array(z.object({
    time: timestamp, metric: z.string(), kind: z.string(), score: z.number(),
    threshold: z.number(), action: z.string(),
  })).default([]),
  drift_action: z.string().nullish(),
  previous_forecasts: z.array(pastForecast).default([]),
}).refine((value) => timeValue(value.target_time) - timeValue(value.origin_time) === 86_400_000);

export type Inputs = z.infer<typeof inputSchema>;
export type Forecast = z.infer<typeof forecastSchema>;
export type Reading = z.infer<typeof reading>;
export type PastForecast = z.infer<typeof pastForecast>;

export const feedUrls = {
  inputs: source + "/dashboard-inputs/latest.json",
  forecast: source + "/dashboard-forecast/latest.json",
};

export async function fetchInputs(signal: AbortSignal) {
  const data = inputSchema.parse(await fetchJson(feedUrls.inputs, signal));
  return { ...data, history: data.history.sort((a, b) => timeValue(a.time) - timeValue(b.time)) };
}

export async function fetchForecast(signal: AbortSignal, archive = false) {
  const url = archive ? "/project/archive.json" : feedUrls.forecast;
  return forecastSchema.parse(await fetchJson(url, signal));
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
  if (!response.ok) throw new Error("Feed unavailable");
  return response.json();
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatTime(value: string) {
  return dateFormat.format(timeValue(value)) + " PKT";
}

export function recent(value: string, now: number) {
  const age = now - timeValue(value);
  return age >= 0 && age <= 3 * 60 * 60 * 1000;
}

export function formatMetric(key: Metric, value: number | null | undefined) {
  if (value == null) return "—";
  if (key === "rain") return (100 * value).toFixed(1) + "%";
  if (key === "humidity") return value.toFixed(0) + "%";
  if (key === "wind_dir") {
    const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    return directions[Math.round(value / 45) % 8] + " " + Math.round(value) % 360 + "°";
  }
  const decimals = key === "aqi" ? 0 : key === "precip" ? 2 : 1;
  return (value.toFixed(decimals) + " " + metrics[key].unit).trim();
}
