import { z } from "zod";

// Public GitHub Actions data for this repository. No token is needed for a
// public repository; GitHub allows about 60 unauthenticated requests an hour
// per visitor, and one pipeline check uses four.
export const repo = "MianDaniyalHassan/AgentWeather";
const api = "https://api.github.com/repos/" + repo + "/actions";

const run = z.object({
  id: z.number(),
  run_number: z.number(),
  status: z.string(),
  conclusion: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  html_url: z.string(),
});
const runs = z.object({ workflow_runs: z.array(run) });
const jobs = z.object({
  jobs: z.array(z.object({
    steps: z.array(z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable() })).default([]),
  })),
});

export type Run = z.infer<typeof run>;
export type Step = z.infer<typeof jobs>["jobs"][number]["steps"][number];

export class RateLimited extends Error {}

async function get(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    headers: { Accept: "application/vnd.github+json" },
  });
  if (response.status === 403 || response.status === 429) throw new RateLimited();
  if (!response.ok) throw new Error("GitHub unavailable");
  return response.json();
}

export async function workflowRuns(file: string, count: number, signal: AbortSignal) {
  const data = runs.parse(await get(`${api}/workflows/${file}/runs?per_page=${count}`, signal));
  return data.workflow_runs;
}

export async function runSteps(id: number, signal: AbortSignal) {
  const data = jobs.parse(await get(`${api}/runs/${id}/jobs`, signal));
  return data.jobs.flatMap((job) => job.steps);
}

/** Finished runs that failed in a row, newest first, and when that streak began. */
export function failureStreak(list: Run[]) {
  const done = list.filter((r) => r.status === "completed");
  let count = 0;
  while (count < done.length && done[count].conclusion === "failure") count++;
  return { count, since: count ? done[count - 1].created_at : null, all: count === done.length && count > 0 };
}
