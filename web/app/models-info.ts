// Model names, families and units, shared by server pages and browser components.
import type { Metric } from "./data";

export const modelNames: Record<string, [name: string, family: string]> = {
  naive: ["Repeat yesterday", "baseline"],
  sarimax: ["SARIMAX", "statistical"],
  ridge: ["Ridge", "classical ML"],
  random_forest: ["Random Forest", "classical ML"],
  logistic: ["Logistic regression", "classical ML"],
  lstm: ["LSTM", "deep learning"],
};
export const modelOrder = ["naive", "sarimax", "ridge", "random_forest", "logistic", "lstm"];
export const regressionTargets = ["aqi", "temp", "precip", "humidity", "uv", "wind_speed", "wind_dir"] as const;
export const units: Partial<Record<Metric, string>> = {
  aqi: "AQI", temp: "°C", precip: "mm", humidity: "%", uv: "", wind_speed: "km/h", wind_dir: "°",
};

/** "25.27 AQI", "9.16%", "73.48°" */
export function withUnit(text: string, unit: string | undefined) {
  if (!unit) return text;
  return unit === "%" || unit === "°" ? text + unit : text + " " + unit;
}
