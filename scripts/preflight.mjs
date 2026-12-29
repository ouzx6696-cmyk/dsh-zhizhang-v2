import { existsSync, readFileSync } from "node:fs";

const MIN_NODE_24 = [24, 22, 3];
const MIN_NODE_26 = [26, 13, 1];

function parseVersion(raw) {
  return raw.replace(/^v/, "").split(".").slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
}

function meetsMinVersion(actual, min) {
  for (let i = 0; i < 3; i += 1) {
    if (actual[i] > min[i]) return true;
    if (actual[i] < min[i]) return false;
  }
  return true;
}

function meetsSupportedNode(actual) {
  if (actual[0] === 24) return meetsMinVersion(actual, MIN_NODE_24);
  if (actual[0] >= 26) return meetsMinVersion(actual, MIN_NODE_26);
  return false;
}

const failures = [];
const nodeVersion = parseVersion(process.versions.node);
if (!meetsSupportedNode(nodeVersion)) {
  failures.push(`Node.js ^24.22.3 || >=26.13.1 required, found ${process.versions.node}`);
}

try {
  const sqlite = await import("node:sqlite");
  if (typeof sqlite.DatabaseSync !== "function" || typeof sqlite.backup !== "function") {
    failures.push("node:sqlite DatabaseSync or backup export missing");
  }
} catch (error) {
  failures.push(`node:sqlite failed to load: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const deps = pkg.dependencies ? Object.keys(pkg.dependencies) : [];
  if (deps.length > 0) {
    failures.push(`Zero runtime dependencies required, found: ${deps.join(", ")}`);
  }
  if (!pkg.engines?.dsh || typeof pkg.engines.dsh !== "string") {
    failures.push("package.json missing engines.dsh range");
  }
  for (const localeFile of ["../src/bundle/locale/zh.json", "../src/bundle/locale/en.json"]) {
    const loc = JSON.parse(readFileSync(new URL(localeFile, import.meta.url), "utf8"));
    if (loc.meta?.detail && !existsSync(new URL(`../${loc.meta.detail}`, import.meta.url))) {
      failures.push(`Locale detail file missing: ${loc.meta.detail}`);
    }
  }
} catch (error) {
  failures.push(`Failed to read package.json or locale metadata: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length > 0) {
  for (const issue of failures) console.error(`[preflight] FAIL: ${issue}`);
  process.exit(1);
}

console.log(`[preflight] OK (Node ${process.versions.node}, node:sqlite ready, zero runtime dependencies)`);
