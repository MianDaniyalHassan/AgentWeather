import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("..");
const figures = resolve(root, "notebooks/figures");
const output = resolve("public/project");
const assets = [
  "hourly_profile.png", "monthly_profile.png", "aqi_bands_by_month.png", "aqi_vs_pm.png",
  "rain_by_month.png", "wind_rose.png", "distributions.png", "correlation.png",
  "daily_trend.png", "missingness.png",
];

await mkdir(output, { recursive: true });
await Promise.all(assets.map((file) => copyFile(resolve(figures, file), resolve(output, file))));
// The archive keeps the saved forecast, its alerts and guidance. Its sample
// failed calls and drift rows stay out, so they are never shown as real activity.
const { city, timezone, origin_time, target_time, forecast, report, history, alerts, alert_guidance } =
  JSON.parse(await readFile(resolve(root, "dashboard/offline_snapshot.json"), "utf8"));
await writeFile(resolve(output, "archive.json"), JSON.stringify({
  city, timezone, origin_time, target_time, forecast, report, history, alerts, alert_guidance,
}));
