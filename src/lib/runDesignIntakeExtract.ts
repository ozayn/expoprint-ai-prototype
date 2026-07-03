import { buildDesignIntakeExtractResponse } from "@/lib/buildDesignIntakeApiResponse";
import type {
  DesignIntakeExtractRequest,
  DesignIntakeExtractResponse,
} from "@/lib/designIntakeApiSchema";
import { applyLogoPaletteFallback } from "@/lib/server/logoPaletteFallback";
import type { ClaudeWebsiteAnalyzeResult } from "@/lib/server/claudeWebsiteAnalyze";
import { runClaudeWebsiteAnalyze } from "@/lib/server/claudeWebsiteAnalyze";

export type RunDesignIntakeExtractResult = {
  response: DesignIntakeExtractResponse;
  durationMs: number;
  /** Raw scrape + Claude pipeline output before route-specific mapping. */
  pipeline: ClaudeWebsiteAnalyzeResult;
  model: string;
};

/**
 * Canonical website extraction for ExpoPrint prototype.
 *
 * 1. `runClaudeWebsiteAnalyze` — shared scrape (`extractWebsiteContent`) + optional Claude
 * 2. `buildDesignIntakeExtractResponse` — integration JSON
 * 3. `applyLogoPaletteFallback` — logo-derived palette when Claude colors are empty
 *
 * HTTP routes adapt this result at the edge:
 * - `POST /api/design-intake/extract` returns `response` as-is
 * - `POST /api/analyze-website` maps via `mapDesignIntakePipelineToAnalyzeWebsite`
 * - Eval batches call this in-process (or HTTP to the extract route)
 */
export async function runDesignIntakeExtract(
  request: DesignIntakeExtractRequest,
  options?: { businessName?: string },
): Promise<RunDesignIntakeExtractResult> {
  const t0 = Date.now();
  const model =
    process.env.ANTHROPIC_MODEL?.trim() || "claude-3-5-sonnet-latest";

  const pipeline = await runClaudeWebsiteAnalyze({
    websiteUrl: request.websiteUrl,
    businessName: options?.businessName,
    productCategory: request.productCategory,
    stylePreference: request.stylePreference,
    customerInstructions: request.customerInstructions,
  });

  const response = buildDesignIntakeExtractResponse(
    request,
    pipeline,
    Date.now() - t0,
  );

  await applyLogoPaletteFallback(response);

  return {
    response,
    durationMs: Date.now() - t0,
    pipeline,
    model,
  };
}
