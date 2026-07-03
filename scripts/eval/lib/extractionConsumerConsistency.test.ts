#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../../..");

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function testEditorAndDemoShareAnalyzeClient(): void {
  const editor = read("src/components/FabricDesignEditor.tsx");
  const demo = read("src/components/GuidedIntakeDemo.tsx");
  assert.ok(editor.includes("processAnalyzeWebsiteApiResponse"));
  assert.ok(demo.includes("processAnalyzeWebsiteApiResponse"));
  assert.ok(editor.includes("createDesignSpecFromIntake"));
  assert.ok(demo.includes("createDesignSpecFromIntake"));
}

function testApiTestSharesCanvasHelpers(): void {
  const tester = read("src/components/DesignIntakeApiTester.tsx");
  const preview = read("src/lib/buildExtractApiPreviewJson.ts");
  const canvas = read("src/components/FabricPreviewCanvas.tsx");
  assert.ok(tester.includes("mapExtractApiResponseToIntake"));
  assert.ok(tester.includes("FabricPreviewCanvas"));
  assert.ok(preview.includes("resolveCanvasLogo"));
  assert.ok(canvas.includes("createDesignSpecFromIntake"));
}

function testAnalyzeRouteUsesCanonicalPipeline(): void {
  const route = read("src/app/api/analyze-website/route.ts");
  assert.ok(route.includes("runDesignIntakeExtract"));
  assert.ok(route.includes("mapDesignIntakePipelineToAnalyzeWebsite"));
  assert.equal(route.includes("runClaudeWebsiteAnalyze"), false);
}

function testExtractRouteUsesCanonicalPipeline(): void {
  const route = read("src/app/api/design-intake/extract/route.ts");
  assert.ok(route.includes("runDesignIntakeExtract"));
}

function testEvalBatchUsesCanonicalPipeline(): void {
  const batch = read("src/lib/evalLocal/extractionBatch.ts");
  assert.ok(batch.includes("runDesignIntakeExtract"));
}

function main(): void {
  testEditorAndDemoShareAnalyzeClient();
  testApiTestSharesCanvasHelpers();
  testAnalyzeRouteUsesCanonicalPipeline();
  testExtractRouteUsesCanonicalPipeline();
  testEvalBatchUsesCanonicalPipeline();
  console.log("extractionConsumerConsistency.test.ts: all checks passed");
}

main();
