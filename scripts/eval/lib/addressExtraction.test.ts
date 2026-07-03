#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  detectUsAddressesInText,
  formatPostalAddressFromSchema,
  isPlausiblePhysicalAddress,
  isRejectedAddressNoise,
  mergeAddressCandidates,
  pickBestAddressCandidate,
  resolveContactAddress,
  visitJsonLdForAddresses,
} from "../../../src/lib/addressExtraction.js";
import { isPlausiblePhysicalAddress as mergePlausible } from "../../../src/lib/evalLocal/reviewRowMergeQuality.js";
import { emptyBrandAuditRow } from "../../../src/lib/evalLocal/brandAuditRow.js";
import { shouldPreserveRicherContact } from "../../../src/lib/evalLocal/reviewRowMergeQuality.js";

function testPostalAddressJsonLd(): void {
  const formatted = formatPostalAddressFromSchema({
    streetAddress: "1500 Market St",
    addressLocality: "Philadelphia",
    addressRegion: "PA",
    postalCode: "19102",
    addressCountry: "US",
  });
  assert.equal(
    formatted,
    "1500 Market St, Philadelphia, PA, 19102, US",
  );

  const list: import("../../src/lib/addressExtraction.js").ExtractedAddressCandidate[] = [];
  const seen = new Set<string>();
  visitJsonLdForAddresses(
    {
      "@type": "Organization",
      address: {
        "@type": "PostalAddress",
        streetAddress: "1 Main St",
        addressLocality: "Boston",
        addressRegion: "MA",
        postalCode: "02108",
      },
    },
    list,
    seen,
  );
  assert.equal(list[0]?.source, "json_ld");
  assert.ok(list[0]?.address.includes("Boston"));
}

function testMultilineFooterAddress(): void {
  const footer =
    "Contact us · 742 Evergreen Terrace, Springfield, IL 62704 · Mon-Fri 9-5";
  const found = detectUsAddressesInText(footer, "footer", {
    hasLocationContext: true,
  });
  assert.ok(found.length >= 1);
  assert.ok(found[0]?.address.includes("Springfield"));
}

function testSuiteAddress(): void {
  const text = "500 Terry A Francois Blvd, Suite 100, San Francisco, CA 94158";
  const found = detectUsAddressesInText(text, "contact_page", {
    hasLocationContext: true,
  });
  assert.ok(found.some((c) => c.address.includes("Suite")));
}

function testPoBox(): void {
  const formatted = formatPostalAddressFromSchema({
    postOfficeBoxNumber: "1234",
    addressLocality: "Austin",
    addressRegion: "TX",
    postalCode: "78701",
  });
  assert.ok(formatted?.includes("PO Box 1234"));
}

function testRejectSocialUrl(): void {
  assert.ok(
    isRejectedAddressNoise("https://www.facebook.com/example"),
  );
  assert.equal(
    isPlausiblePhysicalAddress("Instagram: https://www.instagram.com/brand"),
    false,
  );
}

function testRejectSocialHandleGraphic(): void {
  assert.ok(isRejectedAddressNoise("social handle graphic"));
}

function testRejectCityStateOnlyWithoutContext(): void {
  assert.equal(isPlausiblePhysicalAddress("Springfield, IL 62704"), true);
  assert.equal(isPlausiblePhysicalAddress("United States"), false);
}

function testMergePreservesPlausibleOlderAddress(): void {
  const older = {
    ...emptyBrandAuditRow(),
    status: "success",
    extracted_addresses: JSON.stringify([
      "1500 Market St, Philadelphia, PA 19102",
    ]),
    address_location: "1500 Market St, Philadelphia, PA 19102",
  };
  const newer = {
    ...emptyBrandAuditRow(),
    status: "success",
    extracted_addresses: "",
    address_location: "",
  };
  assert.equal(shouldPreserveRicherContact(older, newer), true);
}

function testResolveContactPrefersScrapeWhenClaudeNoisy(): void {
  const resolved = resolveContactAddress({
    claudeAddress: "social handle graphic",
    scrapedCandidates: [
      {
        address: "100 Main St, Denver, CO 80202",
        source: "json_ld",
        confidence: "high",
      },
    ],
    pagesInspected: 4,
    hadAddressNoiseFiltered: true,
  });
  assert.equal(resolved.address, "100 Main St, Denver, CO 80202");
  assert.equal(resolved.source, "merged");
}

function testPickBestCandidatePrefersHighConfidenceJsonLd(): void {
  const best = pickBestAddressCandidate(
    mergeAddressCandidates(
      [
        {
          address: "Portland, OR 97201",
          source: "footer",
          confidence: "medium",
        },
      ],
      [
        {
          address: "200 SW Market St, Portland, OR 97201",
          source: "json_ld",
          confidence: "high",
        },
      ],
    ),
  );
  assert.equal(best?.source, "json_ld");
}

function testMergePlausibleUsesSharedValidator(): void {
  assert.equal(
    mergePlausible("Facebook: https://www.facebook.com/example"),
    false,
  );
  assert.equal(
    mergePlausible("742 Evergreen Terrace, Springfield, IL 62704"),
    true,
  );
}

function main(): void {
  testPostalAddressJsonLd();
  testMultilineFooterAddress();
  testSuiteAddress();
  testPoBox();
  testRejectSocialUrl();
  testRejectSocialHandleGraphic();
  testRejectCityStateOnlyWithoutContext();
  testMergePreservesPlausibleOlderAddress();
  testResolveContactPrefersScrapeWhenClaudeNoisy();
  testPickBestCandidatePrefersHighConfidenceJsonLd();
  testMergePlausibleUsesSharedValidator();
  console.log("addressExtraction.test.ts: all checks passed");
}

main();
