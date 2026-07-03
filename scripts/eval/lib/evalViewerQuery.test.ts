#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  buildEvalViewerHref,
  defaultInventoryViewerQuery,
  parseEvalStatusParam,
  resolveEvalViewMode,
  statusFilterFromQueryParams,
} from "../../../src/lib/evalLocal/evalViewerQuery.js";
import { parseDiagnosticFilterParam } from "../../../src/lib/evalLocal/evalDiagnostics.js";

assert.equal(resolveEvalViewMode(undefined, true), "inventory");
assert.equal(resolveEvalViewMode(undefined, false), "gallery");
assert.equal(resolveEvalViewMode("gallery", true), "gallery");
assert.equal(resolveEvalViewMode("table", true), "table");
assert.equal(resolveEvalViewMode("inventory", true), "inventory");
assert.equal(resolveEvalViewMode("inventory", false), "gallery");

const combinedHref = buildEvalViewerHref(
  "/internal/eval",
  defaultInventoryViewerQuery({ review: "combined" }),
);
assert.equal(
  combinedHref,
  "/internal/eval?review=combined&view=inventory&sort=recent",
);

assert.equal(statusFilterFromQueryParams({ status: "failed" }), "failed");
assert.equal(parseEvalStatusParam("success"), "success");
assert.equal(parseDiagnosticFilterParam("shallow"), "shallow");
assert.equal(parseDiagnosticFilterParam("fetch_error"), "fetch_error");
assert.equal(parseDiagnosticFilterParam("unknown"), "unknown");
assert.equal(parseDiagnosticFilterParam(undefined), "all");

const shallowHref = buildEvalViewerHref("/internal/eval", {
  review: "combined",
  view: "inventory",
  diagnostic: "shallow",
});
assert.ok(shallowHref.includes("diagnostic=shallow"));

console.log("evalViewerQuery.test.ts: all checks passed");
