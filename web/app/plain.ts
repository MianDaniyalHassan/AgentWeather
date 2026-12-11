// Everyday words for numbers, so the dashboard reads clearly without weather jargon.

export type Tone = "good" | "moderate" | "sensitive" | "unhealthy" | "very" | "hazardous";

// US EPA AQI categories.
const aqiBands: { max: number; label: string; tone: Tone; advice: string }[] = [
  { max: 50, label: "Good", tone: "good", advice: "The air is clean. A great time to be outside." },
  { max: 100, label: "Moderate", tone: "moderate", advice: "The air is okay. People who are very sensitive to smoke or dust should take it easy outside." },
  { max: 150, label: "Unhealthy for sensitive groups", tone: "sensitive", advice: "Children, older people and anyone with asthma should spend less time outside." },
  { max: 200, label: "Unhealthy", tone: "unhealthy", advice: "The air is bad for everyone. Wear a mask outside and keep windows closed." },
  { max: 300, label: "Very unhealthy", tone: "very", advice: "Stay indoors if you can, and wear a mask if you have to go out." },
  { max: Infinity, label: "Hazardous", tone: "hazardous", advice: "Stay indoors. The air is dangerous to breathe." },
];

export function aqiBand(aqi: number | null | undefined) {
  if (aqi == null) return null;
  return aqiBands.find((band) => Math.round(aqi) <= band.max)!;
}

function pick(value: number | null | undefined, steps: [number, string][], last: string) {
  if (value == null) return "";
  for (const [limit, word] of steps) if (value < limit) return word;
  return last;
}

export const words = {
  temp: (v?: number | null) => pick(v, [[5, "Very cold"], [12, "Cold"], [20, "Cool"], [28, "Warm"], [35, "Hot"]], "Very hot"),
  humidity: (v?: number | null) => pick(v, [[30, "Dry"], [60, "Comfortable"]], "Humid"),
  wind_speed: (v?: number | null) => pick(v, [[12, "Calm"], [29, "Breezy"], [50, "Windy"]], "Very windy"),
  uv: (v?: number | null) => pick(v, [[3, "Low"], [6, "Moderate"], [8, "High"], [11, "Very high"]], "Extreme"),
  precip: (v?: number | null) => pick(v, [[0.1, "Dry"], [2.5, "Light rain"], [7.6, "Rain"]], "Heavy rain"),
  rain: (v?: number | null) => pick(v, [[0.2, "Unlikely"], [0.5, "Possible"]], "Likely"),
  aqi: (v?: number | null) => aqiBand(v)?.label ?? "",
  wind_dir: (v?: number | null) => {
    if (v == null) return "";
    const names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
    return "From the " + names[Math.round(v / 45) % 8];
  },
};

const alertNames: Record<string, string> = {
  aqi: "Air quality", temp: "Temperature", precip: "Rain", humidity: "Humidity",
  uv: "Sunburn risk (UV)", wind_speed: "Wind", rain: "Rain",
};

export function alertSentence(metric: string, level: string, direction?: string) {
  const name = alertNames[metric] ?? metric;
  const strength = level === "severe" ? "dangerous" : level === "warning" ? "a serious concern" : "worth watching";
  if (metric === "temp") return `${direction === "below" ? "Cold" : "Heat"} is ${strength}.`;
  return `${name} is ${strength}.`;
}

const pkt = "Asia/Karachi";
const dayTime = new Intl.DateTimeFormat("en-GB", { timeZone: pkt, weekday: "short", day: "numeric", month: "short", hour: "numeric", hour12: true });
const timeOnly = new Intl.DateTimeFormat("en-GB", { timeZone: pkt, hour: "numeric", hour12: true });

/** "Sat 12 Dec, 5 pm" */
export function friendlyTime(ms: number) {
  return dayTime.format(ms).replace(" at ", ", ");
}

/** "5 pm" */
export function clockTime(ms: number) {
  return timeOnly.format(ms);
}

/** "12 minutes ago", "3 hours ago", "24 days ago" */
export function ago(ms: number, now: number) {
  if (!now) return "";
  const minutes = Math.max(0, Math.round((now - ms) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}
