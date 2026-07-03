#!/usr/bin/env node
import assert from "node:assert/strict";
import { emptyBrandAuditRow } from "../../../src/lib/evalLocal/brandAuditRow.js";
import {
  computeExtractionDiagnosticsSummary,
  diagnosticReasonsForRow,
  formatActiveDiagnosticFilterLine,
  rowMatchesDiagnosticFilter,
} from "../../../src/lib/evalLocal/evalDiagnostics.js";

function row(
  overrides: Partial<ReturnType<typeof emptyBrandAuditRow>>,
): ReturnType<typeof emptyBrandAuditRow> {
  return { ...emptyBrandAuditRow(), ...overrides };
}

function testInferBlockedFromErrorMessage(): void {
  const reasons = diagnosticReasonsForRow(
    row({ status: "fetch_error", error_message: "http_403" }),
  );
  assert.ok(reasons.includes("blocked"));
}

function testInferShallowSuccess(): void {
  const reasons = diagnosticReasonsForRow(
    row({ status: "success", pages_inspected: "1" }),
  );
  assert.ok(reasons.includes("scrape_depth_low"));
  assert.equal(rowMatchesDiagnosticFilter(row({ status: "success", pages_inspected: "1" }), "shallow"), true);
}

function testMetadataDiagnosticsPreferred(): void {
  const reasons = diagnosticReasonsForRow(
    row({
      status: "success",
      pages_inspected: "3",
      scrape_depth_diagnostics: '["no_contact_pages_found"]',
      website_fetch_status: "success",
    }),
  );
  assert.ok(reasons.includes("no_contact_pages_found"));
  assert.equal(reasons.includes("scrape_depth_low"), false);
}

function testPartialFromFetchStatus(): void {
  assert.equal(
    rowMatchesDiagnosticFilter(
      row({
        status: "success",
        website_fetch_status: "partial",
        website_fetch_reason: "body_truncated",
      }),
      "partial",
    ),
    true,
  );
}

function testSummaryCounts(): void {
  const summary = computeExtractionDiagnosticsSummary([
    row({ status: "fetch_error", error_message: "http_403" }),
    row({ status: "success", pages_inspected: "1" }),
    row({
      status: "success",
      pages_inspected: "4",
      website_fetch_status: "partial",
      website_fetch_reason: "body_truncated",
    }),
  ]);
  assert.equal(summary.failedRows, 1);
  assert.equal(summary.shallowSuccessRows, 1);
  assert.equal(summary.partialExtractionRows, 1);
  assert.ok(summary.reasonCounts.some((entry) => entry.reason === "blocked"));
}

function testFetchErrorFilter(): void {
  assert.equal(
    rowMatchesDiagnosticFilter(
      row({ status: "fetch_error", error_message: "website fetch failed" }),
      "fetch_error",
    ),
    true,
  );
}

function testUnknownFilter(): void {
  assert.equal(
    rowMatchesDiagnosticFilter(
      row({ status: "fetch_error", error_message: "" }),
      "unknown",
    ),
    true,
  );
}

function testActiveDiagnosticFilterLine(): void {
  const line = formatActiveDiagnosticFilterLine("fetch_error", 132);
  assert.ok(line.includes("Fetch error"));
  assert.ok(line.includes("132"));
}

function main(): void {
  testInferBlockedFromErrorMessage();
  testInferShallowSuccess();
  testMetadataDiagnosticsPreferred();
  testPartialFromFetchStatus();
  testSummaryCounts();
  testFetchErrorFilter();
  testUnknownFilter();
  testActiveDiagnosticFilterLine();
  console.log("evalDiagnostics.test.ts: all checks passed");
}

main();
