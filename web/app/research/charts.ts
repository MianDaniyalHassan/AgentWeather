// Chart geometry for the "six facts" story, computed from training/results/eda_stats.json.
// Pure functions: they turn numbers into SVG coordinates and sentences.

export type Reading = "aqi" | "temp" | "humidity" | "uv" | "wind";
export type EdaStats = {
  generated_at: string; rows: number; start: string; end: string;
  hourly: Record<Reading, (number | null)[]>;
  monthly: Record<Reading, (number | null)[]>;
  bands: string[];
  bands_by_month: ((number | null)[] | null)[];
  rain_by_month: (number | null)[];
  wind_sectors: string[];
  wind_share: (number | null)[];
  scatter: [number | null, number | null][];
  weekly: { week: string; aqi: number | null; temp: number | null; humidity: number | null }[];
  facts: {
    worst_aqi_hour: number | null; worst_aqi_hour_value: number | null;
    coolest_hour: number | null; coolest_hour_temp: number | null;
    warmest_hour: number | null; warmest_hour_temp: number | null;
    worst_aqi_month: number | null; worst_aqi_month_value: number | null;
    best_aqi_month: number | null; best_aqi_month_value: number | null;
    share_above_150: number | null; median_aqi: number | null; rain_share: number | null;
    wettest_month: number | null; wettest_month_share: number | null;
    driest_month: number | null; driest_month_share: number | null;
    top_wind_sectors: string[]; top_wind_shares: (number | null)[];
    median_wind: number | null; aqi_pm25_correlation: number | null;
  };
};

export const readingLabel: Record<Reading, string> = {
  aqi: "Air quality", temp: "Temperature", humidity: "Humidity", uv: "UV", wind: "Wind speed",
};
const readingUnit: Record<Reading, string> = { aqi: " AQI", temp: " °C", humidity: "%", uv: "", wind: " km/h" };
export const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLetters = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
export const bandStyle = [
  ["Good", "#4fa86a"], ["Moderate", "#dcb72c"], ["Sensitive groups", "#ee9236"],
  ["Unhealthy", "#d4473a"], ["Very unhealthy", "#8a46b0"], ["Hazardous", "#6a1b2c"],
] as const;
const sectorWords: Record<string, string> = {
  N: "north", NE: "north-east", E: "east", SE: "south-east", S: "south", SW: "south-west", W: "west", NW: "north-west",
};

export function hourName(h: number | null) {
  return h === null ? "—" : `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
}
export function value(v: number | null | undefined, r: Reading) {
  if (v == null) return "—";
  const digits = r === "aqi" || r === "humidity" ? 0 : 1;
  return v.toFixed(digits) + readingUnit[r];
}
export function sector(s: string) {
  return sectorWords[s] ?? s;
}
/** Top of a 4-step axis starting at lo, with round step sizes (1, 2, 2.5, 3, 4, 5, 6 or 8 × 10ⁿ). */
function axisTop(lo: number, max: number) {
  const span = Math.max((max - lo) * 1.08, 1e-6) / 4;
  const p = 10 ** Math.floor(Math.log10(span));
  return lo + 4 * ([1, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * p >= span) ?? 10) * p;
}

export type Grid = { y: number; label: string }[];
function grid(lo: number, hi: number, top: number, bottom: number): Grid {
  return [0, 1, 2, 3, 4].map((i) => ({ y: bottom - ((bottom - top) * i) / 4, label: String(+(lo + ((hi - lo) * i) / 4).toFixed(1)) }));
}

/** A line over evenly spaced points; null values break the line. */
export function lineChart(values: (number | null)[], r: Reading, width: number, tips: string[]) {
  const left = 42, right = width - 8, top = 18, bottom = 200;
  const known = values.filter((v): v is number => v !== null);
  const lo = r === "temp" ? Math.floor(Math.min(...known) / 5) * 5 : 0;
  const hi = axisTop(lo, Math.max(...known));
  const x = (i: number) => left + ((right - left) * i) / Math.max(1, values.length - 1);
  const y = (v: number) => bottom - ((bottom - top) * (v - lo)) / (hi - lo || 1);
  let path = "", pen = false;
  values.forEach((v, i) => {
    if (v === null) { pen = false; return; }
    path += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
    pen = true;
  });
  const peak = values.indexOf(Math.max(...known));
  return {
    grid: grid(lo, hi, top, bottom), path: path.trim(), left, right, bottom,
    dots: values.flatMap((v, i) => (v === null ? [] : [{ x: x(i), y: y(v), tip: `${tips[i]}: ${value(v, r)}` }])),
    peak: { x: x(peak), y: y(values[peak]!), label: "Highest: " + value(values[peak], r) },
    x,
  };
}

/** Vertical bars, the largest one highlighted. */
export function barChart(values: (number | null)[], tips: (v: number, i: number) => string, width: number) {
  const left = 42, right = width - 8, top = 14, bottom = 200;
  const known = values.filter((v): v is number => v !== null);
  const hi = axisTop(0, Math.max(...known, 0));
  const slot = (right - left) / values.length, w = slot * 0.66, maxIndex = values.indexOf(Math.max(...known));
  return {
    grid: grid(0, hi, top, bottom), left, right,
    bars: values.map((v, i) => {
      const h = v === null ? 0 : ((bottom - top) * v) / hi;
      return { x: left + slot * i + (slot - w) / 2, cx: left + slot * i + slot / 2, y: bottom - h, w, h, label: monthLetters[i], top: i === maxIndex, tip: v === null ? `${monthNames[i]}: no data` : tips(v, i) };
    }),
  };
}

/** Stacked 100% columns of AQI bands per month. */
export function bandColumns(shares: ((number | null)[] | null)[], width: number) {
  const left = 42, right = width - 8, top = 14, bottom = 200, slot = (right - left) / 12;
  return shares.map((month, i) => {
    let y = bottom;
    const segs = (month ?? []).flatMap((p, b) => {
      if (!p) return [];
      const h = ((bottom - top) * p) / 100;
      y -= h;
      return [{ y, h, fill: bandStyle[b][1], tip: `${monthNames[i]} · ${bandStyle[b][0]}: ${p.toFixed(1)}% of hours` }];
    });
    return { x: left + slot * i + slot * 0.12, w: slot * 0.76, cx: left + slot * i + slot / 2, label: monthLetters[i], segs };
  });
}

/** Wind rose: one wedge per compass sector, length by share of hours. */
export function windRose(sectors: string[], shares: (number | null)[], cx: number, cy: number, radius: number) {
  const max = Math.max(...shares.map((s) => s ?? 0), 1);
  const top2 = [...shares.keys()].sort((a, b) => (shares[b] ?? 0) - (shares[a] ?? 0)).slice(0, 2);
  const step = 360 / sectors.length;
  return {
    rings: [0.25, 0.5, 0.75, 1].map((f) => radius * f),
    wedges: sectors.map((name, i) => {
      const r = (radius * (shares[i] ?? 0)) / max;
      const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
      const a0 = rad(i * step - step * 0.44), a1 = rad(i * step + step * 0.44), am = rad(i * step);
      const d = `M${cx} ${cy} L${(cx + r * Math.cos(a0)).toFixed(1)} ${(cy + r * Math.sin(a0)).toFixed(1)} A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${(cx + r * Math.cos(a1)).toFixed(1)} ${(cy + r * Math.sin(a1)).toFixed(1)} Z`;
      return { d, top: top2.includes(i), label: name, lx: cx + (radius + 16) * Math.cos(am), ly: cy + 4 + (radius + 16) * Math.sin(am), tip: `From the ${sector(name)}: ${(shares[i] ?? 0).toFixed(1)}% of hours` };
    }),
  };
}

export function scatterChart(points: [number | null, number | null][], width: number) {
  const left = 42, right = width - 8, top = 14, bottom = 200;
  const pts = points.filter((p): p is [number, number] => p[0] !== null && p[1] !== null);
  const xMax = axisTop(0, Math.max(...pts.map((p) => p[0]), 1)), yMax = axisTop(0, Math.max(...pts.map((p) => p[1]), 1));
  return {
    grid: grid(0, yMax, top, bottom), left, right,
    pts: pts.map(([pm, aqi]) => ({ x: left + ((right - left) * pm) / xMax, y: bottom - ((bottom - top) * aqi) / yMax })),
    xticks: [0, 0.25, 0.5, 0.75, 1].map((f) => ({ x: left + (right - left) * f, label: String(+(xMax * f).toFixed(0)) })),
  };
}

/** "about half", "less than a third"… for comparing two amounts. */
export function ratioWords(part: number, whole: number) {
  const r = part / whole;
  if (r < 0.3) return "less than a third of that";
  if (r < 0.42) return "about a third of that";
  if (r < 0.58) return "about half of that";
  if (r < 0.75) return "about two-thirds of that";
  return `${Math.round(100 * r)}% of that`;
}

export function joinMonths(indices: number[]) {
  const names = [...indices].sort((a, b) => a - b).map((i) => monthNames[i]);
  return names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0] ?? "";
}

/** Merge consecutive x positions into shaded spans. */
export function spans(xs: number[], step: number) {
  const out: { x: number; w: number }[] = [];
  for (const x of xs) {
    const last = out.at(-1);
    if (last && x - (last.x + last.w) <= step * 1.5) last.w = x - last.x + step / 2;
    else out.push({ x: x - step / 2, w: step });
  }
  return out;
}

/** Keep the first and last tick labels inside the chart. */
export function anchor(i: number, count: number): "start" | "middle" | "end" {
  return i === 0 ? "start" : i === count - 1 ? "end" : "middle";
}
