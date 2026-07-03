import type {
  AnalyzeWebsiteApiFailure,
  AnalyzeWebsiteApiSuccess,
} from "@/lib/analyzeWebsiteResponse";
import type { DesignIntakeExtractRequest } from "@/lib/designIntakeApiSchema";
import type { DesignIntakeExtractSuccess } from "@/lib/designIntakeApiSchema";
import {
  buildExtractedRowsFromIntegration,
  patchExtractedRowsFromIntegration,
  productCategoryFromIntegration,
} from "@/lib/canonicalExtractionIntake";
import type { ClaudeWebsiteAnalyzeResult } from "@/lib/server/claudeWebsiteAnalyze";
import type { DesignIntakeExtractResponse } from "@/lib/designIntakeApiSchema";

export type DesignIntakePipelineResult = {
  request: DesignIntakeExtractRequest;
  response: DesignIntakeExtractResponse;
  pipeline: ClaudeWebsiteAnalyzeResult;
  durationMs: number;
  model: string;
};

function suggestionsFromPipeline(
  pipeline: ClaudeWebsiteAnalyzeResult,
  response: DesignIntakeExtractResponse,
): {
  suggestedBusinessName: string;
  suggestedWebsiteDomain: string;
  suggestedCanonicalWebsiteUrl: string;
} {
  if (response.ok && response.business.name.trim()) {
    return {
      suggestedBusinessName: response.business.name.trim(),
      suggestedWebsiteDomain: response.business.domain.trim(),
      suggestedCanonicalWebsiteUrl:
        response.business.canonicalUrl.trim() ||
        response.business.website.trim(),
    };
  }
  return {
    suggestedBusinessName: pipeline.suggestedBusinessName,
    suggestedWebsiteDomain: pipeline.suggestedWebsiteDomain,
    suggestedCanonicalWebsiteUrl: pipeline.suggestedCanonicalWebsiteUrl,
  };
}

function mapSource(
  source: ClaudeWebsiteAnalyzeResult["source"],
): AnalyzeWebsiteApiFailure["source"] {
  if (source === "missing_api_key") return "missing_api_key";
  if (source === "api_error") return "api_error";
  if (source === "invalid_json") return "invalid_json";
  return "api_error";
}

/**
 * Adapts the canonical design-intake pipeline result to the editor/UI analyze JSON.
 * Used by `POST /api/analyze-website` only — integration route returns `response` directly.
 */
export function mapDesignIntakePipelineToAnalyzeWebsite(
  result: DesignIntakePipelineResult,
): AnalyzeWebsiteApiSuccess | AnalyzeWebsiteApiFailure {
  const { response, pipeline, durationMs, model, request } = result;
  const hints = suggestionsFromPipeline(pipeline, response);

  if (pipeline.ok) {
    const category = response.ok
      ? productCategoryFromIntegration(response, "Outdoor tent")
      : request.productCategory === "Trade show booth"
        ? "Trade show booth"
        : "Outdoor tent";
    const extracted =
      response.ok
        ? patchExtractedRowsFromIntegration(
            pipeline.extracted,
            response,
            category,
          )
        : pipeline.extracted;

    return {
      ok: true,
      source: "claude",
      extracted,
      ...hints,
      claudeAttempted: true,
      durationMs,
      model,
      websiteFetch: pipeline.websiteFetch,
    };
  }

  const failure: AnalyzeWebsiteApiFailure = {
    ok: false,
    source: mapSource(pipeline.source),
    reason: pipeline.reason,
    claudeAttempted: pipeline.claudeAttempted,
    durationMs,
    model,
    websiteFetch: pipeline.websiteFetch,
    ...hints,
  };

  if (response.ok) {
    const category = productCategoryFromIntegration(response);
    failure.enrichedExtracted = buildExtractedRowsFromIntegration(
      response as DesignIntakeExtractSuccess,
      category,
    );
  }

  return failure;
}
