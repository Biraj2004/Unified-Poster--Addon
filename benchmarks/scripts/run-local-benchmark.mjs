import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repoDir = process.cwd();
const devVarsPath = path.join(repoDir, ".dev.vars");
const hadDevVars = fs.existsSync(devVarsPath);
const prevDevVars = hadDevVars ? fs.readFileSync(devVarsPath, "utf8") : null;
const resultsPath = path.join(repoDir, "benchmarks/results/local-workerd-benchmark.json");
fs.mkdirSync(path.dirname(resultsPath), { recursive: true });

fs.writeFileSync(devVarsPath, "ADMIN_TOKEN=bench-local-token-999\n");

const child = spawn("cmd.exe", ["/c", "npm", "run", "dev"], {
  cwd: repoDir,
  stdio: ["ignore", "pipe", "pipe"],
});

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function waitForReady() {
  for (let i = 0; i < 45; i++) {
    try {
      const r = await fetch("http://127.0.0.1:8788/api/health");
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Local workerd failed to start for benchmark");
}

async function measureOne(pathStr) {
  const start = performance.now();
  const res = await fetch("http://127.0.0.1:8788" + pathStr, {
    headers: { authorization: "Bearer bench-local-token-999" },
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  const elapsedMs = Math.round((performance.now() - start) * 100) / 100;
  return {
    ok: res.ok,
    status: res.status,
    bytes: buf.byteLength,
    elapsedMs,
    dims: res.headers.get("x-unifiedposter-dimensions"),
    transforms: Number(res.headers.get("x-unifiedposter-transforms") ?? "0"),
  };
}

try {
  await waitForReady();

  const shapes = [
    ["portrait_compact_webp", "/poc/render?shape=poster&preset=compact&fmt=webp"],
    ["portrait_standard_webp", "/poc/render?shape=poster&preset=standard&fmt=webp"],
    ["landscape_compact_webp", "/poc/render?shape=landscape&preset=compact&fmt=webp"],
    ["landscape_standard_webp", "/poc/render?shape=landscape&preset=standard&fmt=webp"],
    ["logo_png", "/poc/render?shape=logo&fmt=png"],
    ["logo_webp", "/poc/render?shape=logo&fmt=webp"],
  ];

  const singlePass = {};
  for (const [name, route] of shapes) {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      samples.push(await measureOne(route));
    }
    const times = samples.map((s) => s.elapsedMs).sort((a, b) => a - b);
    singlePass[name] = {
      runs: samples.length,
      successRate: samples.filter((s) => s.ok).length / samples.length,
      bytes: samples[0].bytes,
      dims: samples[0].dims,
      transformsPerColdRender: samples[0].transforms,
      p50Ms: percentile(times, 50),
      p95Ms: percentile(times, 95),
      maxMs: times[times.length - 1],
    };
  }

  const concurrencyBatches = {};
  for (const batchSize of [1, 6, 12, 24]) {
    const t0 = performance.now();
    const res = await Promise.all(
      Array.from({ length: batchSize }, () =>
        measureOne("/poc/render?shape=poster&preset=compact&fmt=webp"),
      ),
    );
    const totalMs = Math.round((performance.now() - t0) * 100) / 100;
    const times = res.map((r) => r.elapsedMs).sort((a, b) => a - b);
    concurrencyBatches[`batch_${batchSize}`] = {
      batchSize,
      successCount: res.filter((r) => r.ok).length,
      wallMs: totalMs,
      p50Ms: percentile(times, 50),
      p95Ms: percentile(times, 95),
      maxMs: times[times.length - 1],
    };
  }

  const report = {
    environment: "local-workerd-127.0.0.1",
    measuredAt: new Date().toISOString(),
    note: "Measures local cf dev (workerd) Images binding execution without external CDN/WAN latency.",
    singlePass,
    concurrencyBatches,
  };

  fs.writeFileSync(resultsPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  if (hadDevVars && prevDevVars !== null) fs.writeFileSync(devVarsPath, prevDevVars);
  else if (fs.existsSync(devVarsPath)) fs.unlinkSync(devVarsPath);
}
