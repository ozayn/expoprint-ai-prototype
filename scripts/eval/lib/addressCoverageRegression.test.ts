#!/usr/bin/env node
import assert from "node:assert/strict";
import { emptyBrandAuditRow } from "../../../src/lib/evalLocal/brandAuditRow.js";
import { computeExtractionCoverage } from "../../../src/lib/evalLocal/extractionCoverage.js";
import { hasAddress } from "../../../src/lib/evalLocal/fieldCoverageHelpers.js";
import {
  hasLegacyAddressForCoverage,
  syncAddressLocationFromExtracted,
} from "../../../src/lib/evalLocal/contactExtractionParse.js";
import { mergeBrandAuditRows } from "../../../src/lib/evalLocal/evalCanonicalDedup.js";
import { sanitizeReviewQueueRecord } from "../../../src/lib/evalInternal/sanitizePublishedReview.js";

function reviewRow(
  overrides: Partial<ReturnType<typeof emptyBrandAuditRow>>,
): ReturnType<typeof emptyBrandAuditRow> {
  return { ...emptyBrandAuditRow(), ...overrides };
}

function testSnapshotCountsLegacyExtractedAddresses(): void {
  const row = reviewRow({
    status: "success",
    extracted_addresses: JSON.stringify(["742 Evergreen Terrace, Springfield, IL 62704"]),
  });
  const coverage = computeExtractionCoverage([row]);
  const addressField = coverage.fields.find((f) => f.id === "address");
  assert.equal(addressField?.count, 1);
  assert.equal(hasAddress(row), true);
}

function testPublishPreservesAddressLocationBackfill(): void {
  const published = sanitizeReviewQueueRecord(
    {
      status: "success",
      extracted_addresses: JSON.stringify(["100 Main St, Denver, CO 80202"]),
      domain: "example.com",
      canonical_domain: "example.com",
      normalized_url: "https://example.com/",
    },
    0,
    { includeDomains: true, includeLogoUrls: false },
  );
  assert.equal(published.address_location, "100 Main St, Denver, CO 80202");
  assert.equal(hasLegacyAddressForCoverage(published), true);
}

function testMergePreservesOlderAddressWhenNewerEmpty(): void {
  const older = reviewRow({
    status: "success",
    normalized_url: "https://example.com/",
    domain: "example.com",
    canonical_domain: "example.com",
    extracted_addresses: JSON.stringify(["100 Main St, Denver, CO 80202"]),
    processed_at: "2026-06-01T00:00:00.000Z",
    extraction_run_id: "20260601000000000",
  });
  const newer = reviewRow({
    status: "success",
    normalized_url: "https://example.com/",
    domain: "example.com",
    canonical_domain: "example.com",
    extracted_addresses: "",
    address_source: "json_ld",
    address_confidence: "high",
    address_missing_reason: "No usable address visible",
    processed_at: "2026-07-03T00:00:00.000Z",
    extraction_run_id: "20260703185706440",
  });

  const merged = mergeBrandAuditRows(newer, older);
  assert.ok(hasLegacyAddressForCoverage(merged));
  assert.ok(merged.address_location.includes("Denver"));
}

function testMetadataDoesNotEraseLegacyAddress(): void {
  const row = reviewRow({
    status: "success",
    extracted_addresses: JSON.stringify(["500 Terry A Francois Blvd, San Francisco, CA 94158"]),
    address_source: "",
    address_confidence: "",
  });
  syncAddressLocationFromExtracted(row);
  assert.equal(
    row.address_location,
    "500 Terry A Francois Blvd, San Francisco, CA 94158",
  );
}

function testPublishedFileBuildKeepsAddressLocation(): void {
  const published = sanitizeReviewQueueRecord(
    {
      status: "success",
      extracted_addresses: JSON.stringify(["1 Main St, Boston, MA 02108"]),
      domain: "example.com",
      canonical_domain: "example.com",
      normalized_url: "https://example.com/",
    },
    0,
    { includeDomains: true, includeLogoUrls: false },
  );
  assert.equal(published.address_location, "1 Main St, Boston, MA 02108");
}

function main(): void {
  testSnapshotCountsLegacyExtractedAddresses();
  testPublishPreservesAddressLocationBackfill();
  testMergePreservesOlderAddressWhenNewerEmpty();
  testMetadataDoesNotEraseLegacyAddress();
  testPublishedFileBuildKeepsAddressLocation();
  console.log("addressCoverageRegression.test.ts: all checks passed");
}

main();
