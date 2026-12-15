import fs from "node:fs";
import path from "node:path";

const bundlePath = path.resolve(".cloudflare/output/v1/workers/default/bundle/index.js");
if (!fs.existsSync(bundlePath)) {
  console.error("Build bundle missing; run `npm run build` first.");
  process.exit(1);
}

const bundleSize = fs.statSync(bundlePath).size;
const summary = {
  bundleBytes: bundleSize,
  bundleKiB: Math.round((bundleSize / 1024) * 100) / 100,
  cloudflareFreeWorkerLimitBytes: 64 * 1024 * 1024,
  withinLimit: bundleSize < 64 * 1024 * 1024,
};

console.log(JSON.stringify(summary, null, 2));
