#!/usr/bin/env node
/**
 * Address coverage diagnostics across combined CSV, published JSON, and snapshot logic.
 *
 *   npm run eval:address-stats
 *   npm run eval:address-stats -- data/eval/results/review_queue_combined_<id>.csv
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasAddress } from "../../src/lib/evalLocal/fieldCoverageHelpers.js";
import {
  hasLegacyAddressForCoverage,
  legacyAddressesForRow,
  parseJsonStringList,
  syncAddressLocationFromExtracted,
} from "../../src/lib/evalLocal/contactExtractionParse.js";
import type { BrandAuditRow } from "../../src/lib/evalLocal/brandAuditRow.js";
import { normalizeBrandAuditRow } from "../../src/lib/evalLocal/brandAuditRow.js";
import { firstPositionalArg, hasFlag, printHelp } from "./lib/cliArgs.js";
import {
  findLatestCombinedReviewQueuePath,
  readCombinedReviewQueueCsv,
} from "./lib/combineReviewQueues.js";

const ROOT = join(import.meta.dirname, "../..");
const PUBLISHED_JSON = join(ROOT, "data/eval/public/internal-eval-review.json");
const BASELINE_COMBINED =
  "data/eval/results/review_queue_combined_20260629210501246.csv";

function successRows(rows: BrandAuditRow[]): BrandAuditRow[] {
  return rows.filter((row) => row.status?.trim() === "success");
}

function countNonempty(rows: BrandAuditRow[], col: keyof BrandAuditRow): number {
  return successRows(rows).filter((row) => String(row[col] ?? "").trim()).length;
}

function loadCombinedCsv(relativePath: string): BrandAuditRow[] {
  const abs = join(ROOT, relativePath);
  return readCombinedReviewQueueCsv(abs) as BrandAuditRow[];
}

function loadPublishedJson(): BrandAuditRow[] {
  const parsed = JSON.parse(readFileSync(PUBLISHED_JSON, "utf8")) as {
    rows?: unknown[];
  };
  return (parsed.rows ?? [])
    .map((row) => normalizeBrandAuditRow(row))
    .filter((row): row is BrandAuditRow => row !== null);
}

function droppedNoiseCount(rows: BrandAuditRow[]): number {
  let dropped = 0;
  for (const row of successRows(rows)) {
    const raw = parseJsonStringList(row.extracted_addresses ?? "");
    const legacy = legacyAddressesForRow(row);
    if (raw.length > 0 && legacy.length === 0) dropped += 1;
  }
  return dropped;
}

function metadataWithoutLocation(rows: BrandAuditRow[]): number {
  return successRows(rows).filter((row) => {
    const hasMeta =
      Boolean(row.address_source?.trim()) ||
      Boolean(row.address_confidence?.trim()) ||
      Boolean(row.address_missing_reason?.trim());
    return hasMeta && !row.address_location?.trim() && !hasLegacyAddressForCoverage(row);
  }).length;
}

function compareAddressLoss(
  baseline: BrandAuditRow[],
  latest: BrandAuditRow[],
): { lost: BrandAuditRow[]; examples: string[] } {
  const latestByUrl = new Map<string, BrandAuditRow>();
  for (const row of latest) {
    const key =
      row.canonical_domain?.trim() ||
      row.domain?.trim() ||
      row.normalized_url?.trim();
    if (key) latestByUrl.set(key.toLowerCase(), row);
  }

  const lost: BrandAuditRow[] = [];
  for (const before of baseline) {
    if (before.status?.trim() !== "success") continue;
    if (!hasLegacyAddressForCoverage(before)) continue;
    const key =
      before.canonical_domain?.trim() ||
      before.domain?.trim() ||
      before.normalized_url?.trim();
    if (!key) continue;
    const after = latestByUrl.get(key.toLowerCase());
    if (!after) continue;
    if (after.status?.trim() !== "success") continue;
    if (!hasLegacyAddressForCoverage(after)) lost.push(before);
  }

  const examples = lost.slice(0, 8).map((row) => {
    const url = row.normalized_url?.trim() || row.domain?.trim() || row.canonical_domain;
    const addr = legacyAddressesForRow(row)[0] || row.address_location || row.extracted_addresses;
    return `${url} — ${addr}`;
  });
  return { lost, examples };
}

function printFileReport(label: string, rows: BrandAuditRow[]): void {
  const success = successRows(rows);
  const total = success.length;
  const pct = (n: number) => (total ? Math.round((100 * n) / total) : 0);

  console.log(`\n${label}`);
  console.log(`  successful rows: ${total}`);
  console.log(
    `  extracted_addresses (raw nonempty): ${countNonempty(rows, "extracted_addresses")} (${pct(countNonempty(rows, "extracted_addresses"))}%)`,
  );
  console.log(
    `  address_location (raw nonempty): ${countNonempty(rows, "address_location")} (${pct(countNonempty(rows, "address_location"))}%)`,
  );
  console.log(
    `  legacy countable addresses: ${success.filter((r) => legacyAddressesForRow(r).length > 0).length} (${pct(success.filter((r) => legacyAddressesForRow(r).length > 0).length)}%)`,
  );
  console.log(
    `  hasAddress() / snapshot count: ${success.filter((r) => hasAddress(r)).length} (${pct(success.filter((r) => hasAddress(r)).length)}%)`,
  );
  console.log(
    `  address_source nonempty: ${countNonempty(rows, "address_source")}`,
  );
  console.log(
    `  address_confidence nonempty: ${countNonempty(rows, "address_confidence")}`,
  );
  console.log(
    `  dropped_noise_address rows: ${droppedNoiseCount(rows)}`,
  );
  console.log(
    `  metadata without address_location: ${metadataWithoutLocation(rows)}`,
  );
}

function main(): void {
  const argv = process.argv;
  if (hasFlag("--help", argv) || hasFlag("-h", argv)) {
    printHelp("Usage: npm run eval:address-stats [-- <combined.csv>]", [
      "Reports address column coverage for combined CSV vs published JSON vs snapshot logic.",
    ]);
    process.exit(0);
  }

  const argPath = firstPositionalArg(argv);
  const latestPath = argPath ?? findLatestCombinedReviewQueuePath().replace(`${ROOT}/`, "");

  const baseline = loadCombinedCsv(BASELINE_COMBINED);
  const latest = loadCombinedCsv(latestPath);
  let published: BrandAuditRow[] = [];
  try {
    published = loadPublishedJson();
  } catch {
    /* optional */
  }

  console.log("Address coverage diagnostics");
  console.log(`  baseline combined: ${BASELINE_COMBINED}`);
  console.log(`  latest combined: ${latestPath}`);

  printFileReport("Baseline combined", baseline);
  printFileReport("Latest combined", latest);
  if (published.length > 0) {
    printFileReport("Published JSON", published);
  }

  const { lost, examples } = compareAddressLoss(baseline, latest);
  console.log("\nRows that lost legacy-countable address in latest combined:");
  console.log(`  count: ${lost.length}`);
  for (const example of examples) {
    console.log(`    - ${example}`);
  }

  // Demonstrate backfill effect on latest combined
  const backfillProbe = latest.map((row) => {
    const copy = { ...row };
    syncAddressLocationFromExtracted(copy);
    return copy;
  });
  const afterBackfill = successRows(backfillProbe).filter((r) =>
    Boolean(r.address_location?.trim()),
  ).length;
  console.log("\nAfter syncAddressLocationFromExtracted on latest combined:");
  console.log(
    `  address_location would be: ${afterBackfill}/${successRows(latest).length} (${successRows(latest).length ? Math.round((100 * afterBackfill) / successRows(latest).length) : 0}%)`,
  );
}

main();
