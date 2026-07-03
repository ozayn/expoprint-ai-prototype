import { NextResponse } from "next/server";
import type {
  AnalyzeWebsiteApiFailure,
  AnalyzeWebsiteApiSuccess,
} from "@/lib/analyzeWebsiteResponse";
import { mapDesignIntakePipelineToAnalyzeWebsite } from "@/lib/mapDesignIntakeToAnalyzeWebsite";
import { runDesignIntakeExtract } from "@/lib/runDesignIntakeExtract";

export const runtime = "nodejs";

/** Vercel serverless: allow multi-page fetch + Claude (see `vercel.json`). */
export const maxDuration = 60;

type AnalyzeBody = {
  websiteUrl?: unknown;
  businessName?: unknown;
  productCategory?: unknown;
  style?: unknown;
  specialInstructions?: unknown;
};

function asTrimmedString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function devLog(event: string, meta: Record<string, unknown>) {
  if (process.env.NODE_ENV === "development") {
    console.info(`[analyze-website] ${event}`, meta);
  }
}

function jsonResponse(
  body: AnalyzeWebsiteApiSuccess | AnalyzeWebsiteApiFailure,
  status = 200,
): NextResponse {
  devLog("response", {
    ok: body.ok,
    source: body.source,
    reason: "reason" in body ? body.reason : undefined,
    model: body.model,
    claudeAttempted: body.claudeAttempted,
    durationMs: body.durationMs,
    websiteFetchStatus: body.websiteFetch?.status,
  });
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  const model =
    process.env.ANTHROPIC_MODEL?.trim() || "claude-3-5-sonnet-latest";

  devLog("start", {
    hasApiKey: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    model,
  });

  let body: AnalyzeBody;
  try {
    body = (await req.json()) as AnalyzeBody;
  } catch {
    const errBody: AnalyzeWebsiteApiFailure = {
      ok: false,
      source: "invalid_json",
      reason: "invalid_json_body",
      claudeAttempted: false,
      durationMs: 0,
      model,
      websiteFetch: {
        status: "skipped",
        reason: "invalid_json_body",
      },
    };
    return NextResponse.json(errBody, { status: 400 });
  }

  const request = {
    websiteUrl: asTrimmedString(body.websiteUrl),
    productCategory: asTrimmedString(body.productCategory) || undefined,
    stylePreference: asTrimmedString(body.style) || undefined,
    customerInstructions: asTrimmedString(body.specialInstructions) || undefined,
  };

  const pipelineResult = await runDesignIntakeExtract(request, {
    businessName: asTrimmedString(body.businessName) || undefined,
  });
  const mapped = mapDesignIntakePipelineToAnalyzeWebsite({
    request,
    ...pipelineResult,
  });

  return jsonResponse(mapped);
}
