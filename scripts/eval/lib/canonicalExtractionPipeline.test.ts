#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  brandColorsText,
  buildExtractedRowsFromIntegration,
  normalizeLogoCandidateList,
  patchExtractedRowsFromIntegration,
} from "../../../src/lib/canonicalExtractionIntake.js";
import { emptyExtracted } from "../../../src/lib/designIntakeState.js";
import { mapDesignIntakePipelineToAnalyzeWebsite } from "../../../src/lib/mapDesignIntakeToAnalyzeWebsite.js";
import type { DesignIntakeExtractSuccess } from "../../../src/lib/designIntakeApiSchema.js";

function integrationFixture(): DesignIntakeExtractSuccess {
  return {
    ok: true,
    business: {
      name: "Shopify",
      website: "https://shopify.com",
      domain: "shopify.com",
      canonicalUrl: "https://shopify.com",
    },
    brand: {
      colors: ["#95BF47", "#000000"],
      typography: {
        fontFamilies: ["Shopify Sans"],
        headingFontCandidates: ["Shopify Sans"],
        bodyFontCandidates: ["Shopify Sans"],
        googleFontFamilies: [],
        styleGuess: "modern_sans",
      },
      logoCandidates: [
        {
          url: "https://cdn.shopify.com/bag.svg",
          source: "img-logo",
          score: 90,
          logoRole: "icon_mark",
        },
        {
          url: "https://cdn.shopify.com/wordmark.svg",
          source: "img-logo",
          score: 88,
          logoRole: "wordmark",
        },
      ],
    },
    content: {
      services: ["Commerce platform"],
      products: ["Online store"],
      contact: {
        phone: "",
        email: "support@shopify.com",
        address: "",
        social: ["https://www.instagram.com/shopify"],
      },
    },
    designIntake: {
      productCategory: "Trade show booth",
      components: ["Backdrop"],
      stylePreference: "Modern",
      recommendedHeadline: "",
      recommendedSupportingText: "",
      missingAssets: [],
      confidenceNotes: [],
      needsHumanReview: true,
    },
    metadata: {
      source: "scraper_plus_claude",
      pagesInspected: 4,
      durationMs: 1200,
      websiteFetch: { status: "success", pagesFetched: 4 },
      claude: { attempted: true, model: "test", status: "success" },
      warnings: [],
    },
  };
}

function testBrandColorsText(): void {
  assert.equal(brandColorsText(["#95BF47", "000000"]), "#95BF47 · #000000");
}

function testNormalizeLogoCandidatesKeepsRoles(): void {
  const logos = normalizeLogoCandidateList(integrationFixture().brand.logoCandidates);
  assert.equal(logos.length, 2);
  assert.equal(logos[0]?.logoRole, "icon_mark");
}

function testPatchExtractedUsesIntegrationColors(): void {
  const extracted = emptyExtracted();
  const patched = patchExtractedRowsFromIntegration(
    extracted,
    integrationFixture(),
    "Trade show booth",
  );
  assert.ok(patched.brandColors.value.includes("#95BF47"));
  assert.equal(patched.email.value, "support@shopify.com");
}

function testAnalyzeAdapterUsesSharedPipeline(): void {
  const response = integrationFixture();
  const mapped = mapDesignIntakePipelineToAnalyzeWebsite({
    request: { websiteUrl: "https://shopify.com" },
    response,
    durationMs: 1200,
    model: "test-model",
    pipeline: {
      ok: true,
      source: "claude",
      extracted: buildExtractedRowsFromIntegration(response, "Trade show booth"),
      suggestedBusinessName: "Shopify",
      suggestedWebsiteDomain: "shopify.com",
      suggestedCanonicalWebsiteUrl: "https://shopify.com",
      model: "test-model",
      claudeAttempted: true,
      websiteFetch: response.metadata.websiteFetch,
      extraction: {} as never,
    },
  });
  assert.equal(mapped.ok, true);
  if (mapped.ok) {
    assert.ok(mapped.extracted.brandColors.value.includes("#95BF47"));
    assert.equal(mapped.websiteFetch.pagesFetched, 4);
  }
}

function testPartialFailureIncludesEnrichedExtracted(): void {
  const response = integrationFixture();
  const mapped = mapDesignIntakePipelineToAnalyzeWebsite({
    request: { websiteUrl: "https://shopify.com" },
    response,
    durationMs: 900,
    model: "test-model",
    pipeline: {
      ok: false,
      source: "api_error",
      reason: "claude_timeout",
      model: "test-model",
      claudeAttempted: true,
      websiteFetch: response.metadata.websiteFetch,
      extraction: {} as never,
      suggestedBusinessName: "Shopify",
      suggestedWebsiteDomain: "shopify.com",
      suggestedCanonicalWebsiteUrl: "https://shopify.com",
    },
  });
  assert.equal(mapped.ok, false);
  if (!mapped.ok) {
    assert.ok(mapped.enrichedExtracted?.email.value.includes("support@shopify.com"));
  }
}

function main(): void {
  testBrandColorsText();
  testNormalizeLogoCandidatesKeepsRoles();
  testPatchExtractedUsesIntegrationColors();
  testAnalyzeAdapterUsesSharedPipeline();
  testPartialFailureIncludesEnrichedExtracted();
  console.log("canonicalExtractionPipeline.test.ts: all checks passed");
}

main();
