import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const round = (value) => Math.round(value * 100) / 100;

/** Linear-interpolated percentile over an already sorted numeric array. */
export function percentile(sortedValues, fraction) {
  if (sortedValues.length === 0) return 0;

  const index = (sortedValues.length - 1) * Math.min(
    Math.max(fraction, 0),
    1,
  );
  const lower = Math.floor(index);
  const upper = Math.ceil(index);

  if (lower === upper) return round(sortedValues[lower]);

  const weight = index - lower;
  return round(
    sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * weight,
  );
}

export class Metrics {
  constructor({ startedAt = Date.now(), now = () => Date.now() } = {}) {
    this.startedAt = startedAt;
    this.now = now;
    this.counters = new Map();
    this.latencies = new Map();
    this.events = [];
  }

  increment(name, amount = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + amount);
  }

  recordLatency(name, milliseconds) {
    const values = this.latencies.get(name) ?? [];
    values.push(milliseconds);
    this.latencies.set(name, values);
  }

  event(name, detail = {}) {
    this.events.push({
      at: new Date(this.now()).toISOString(),
      name,
      detail,
    });

    if (this.events.length > 10_000) {
      this.events.shift();
    }
  }

  summary() {
    const durationSeconds = Math.max(
      (this.now() - this.startedAt) / 1000,
      0.001,
    );

    const counters = Object.fromEntries(
      [...this.counters.entries()].sort(([a], [b]) => a.localeCompare(b)),
    );

    const rates = Object.fromEntries(
      [...this.counters.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, value]) => [name, round(value / durationSeconds)]),
    );

    const latencies = Object.fromEntries(
      [...this.latencies.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, samples]) => {
          const sorted = [...samples].sort((a, b) => a - b);
          const total = sorted.reduce((sum, value) => sum + value, 0);

          return [
            name,
            {
              count: sorted.length,
              avg: round(total / sorted.length),
              p50: percentile(sorted, 0.5),
              p95: percentile(sorted, 0.95),
              p99: percentile(sorted, 0.99),
              max: round(sorted[sorted.length - 1] ?? 0),
            },
          ];
        }),
    );

    return {
      durationSeconds: round(durationSeconds),
      counters,
      rates,
      latencies,
      eventCount: this.events.length,
    };
  }

  async save(resultsDir, prefix = "loadtest") {
    await mkdir(resultsDir, { recursive: true });

    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, "-");
    const jsonPath = path.join(resultsDir, `${prefix}-${stamp}.json`);
    const mdPath = path.join(resultsDir, `${prefix}-${stamp}.md`);

    const summary = this.summary();
    await writeFile(
      jsonPath,
      JSON.stringify({ summary, events: this.events }, null, 2),
      "utf8",
    );
    await writeFile(mdPath, renderMarkdown(summary), "utf8");

    return { jsonPath, mdPath, summary };
  }
}

function renderMarkdown(summary) {
  const lines = [
    "# Load test report",
    "",
    `- Duration: ${summary.durationSeconds}s`,
    `- Events recorded: ${summary.eventCount}`,
    "",
    "## Counters",
    "",
    "| Metric | Count | Rate/s |",
    "| --- | ---: | ---: |",
  ];

  for (const [name, count] of Object.entries(summary.counters)) {
    lines.push(`| ${name} | ${count} | ${summary.rates[name]} |`);
  }

  lines.push("", "## Latencies (ms)", "", "| Metric | Count | Avg | p50 | p95 | p99 | Max |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");

  for (const [name, stat] of Object.entries(summary.latencies)) {
    lines.push(
      `| ${name} | ${stat.count} | ${stat.avg} | ${stat.p50} | ${stat.p95} | ${stat.p99} | ${stat.max} |`,
    );
  }

  return `${lines.join("\n")}\n`;
}
