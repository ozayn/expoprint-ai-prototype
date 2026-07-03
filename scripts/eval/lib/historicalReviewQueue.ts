import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { DesignIntakeExtractResponse } from "../../../src/lib/designIntakeApiSchema";
import {
  contactFieldsFromCollected,
  collectContactFromExpo,
} from "../../../src/lib/evalLocal/contactExtractionParse";
import {
  hasOfferingsForRow,
  offeringsFieldsFromCollected,
  collectOfferingsFromExpo,
} from "../../../src/lib/evalLocal/offeringsExtractionParse";
import {
  brandColorFieldsFromTokens,
  collectColorTokensFromExpo,
  parseHexListJson,
} from "../../../src/lib/evalLocal/brandExtractionParse";
import { refineLogoPaletteHexes } from "../../../src/lib/evalLocal/logoPaletteRefine";
import {
  computePaletteSourceDiagnostics,
  resolveReviewPaletteFields,
} from "../../../src/lib/evalLocal/paletteSourceParse";
import { canonicalDomainFromHost } from "../../../src/lib/evalLocal/canonicalDomain";
import type { LogoCandidate } from "../../../src/lib/analyzeWebsiteResponse";
import type { ExtractionJsonlRecord } from "../../../src/lib/evalLocal/extractionTypes";
import { EVAL_RESULTS_DIR, ensureEvalDirs, runTimestampId } from "./paths.js";
import { escapeCsvCell } from "./urlCandidates.js";
import { evalRunIdToIso } from "../../../src/lib/evalLocal/evalProcessedMeta.js";

export const REVIEW_QUEUE_COLUMNS = [
  "ds_number",
  "ds_id",
  "project_title",
  "project_type",
  "shop_code",
  "normalized_url",
  "domain",
  "canonical_domain",
  "source_column",
  "first_req_description_excerpt",
  "first_req_note_excerpt",
  "status",
  "elapsed_ms",
  "error_message",
  "extracted_business_name",
  "extracted_business_category",
  "extracted_tagline",
  "extracted_summary",
  "extracted_emails",
  "extracted_phone_numbers",
  "extracted_social_links",
  "extracted_addresses",
  "address_location",
  "address_source",
  "address_confidence",
  "address_missing_reason",
  "extracted_contact_links",
  "extracted_products",
  "extracted_services",
  "extracted_products_services",
  "logo_candidate_count",
  "selected_logo_url",
  "logo_candidate_urls",
  "extracted_color_hexes",
  "primary_color_hex",
  "secondary_color_hex",
  "palette_source",
  "palette_confidence",
  "palette_raw_color_count",
  "palette_distinct_color_count",
  "pages_inspected",
  "pages_attempted",
  "pages_failed",
  "scrape_depth_diagnostics",
  "extraction_warnings",
  "website_fetch_status",
  "website_fetch_reason",
  "website_final_url",
  "extraction_provider",
  "extraction_model",
  "business_name_score",
  "category_score",
  "logo_score",
  "brief_score",
  "overall_score",
  "reviewer_notes",
  "business_name_similarity_hint",
  "title_business_name_overlap_hint",
  "extraction_run_id",
  "processed_at",
  "source_review_queue",
  "duplicate_source_urls",
] as const;

export type ReviewQueueRow = Record<(typeof REVIEW_QUEUE_COLUMNS)[number], string>;

export type ReviewQueueBuildResult = {
  inputPath: string;
  outputPath: string;
  rowsRead: number;
  reviewRowsWritten: number;
  successCount: number;
  errorCount: number;
  noColorFieldCount: number;
  noOfferingsFieldCount: number;
  offeringsRowCount: number;
  parseErrors: { line: number; message: string }[];
  paletteSourceLogoCount?: number;
  paletteSourceExtractionCount?: number;
  colorsMissingPaletteSourceCount?: number;
};

const EXCERPT_MAX = 240;

export function excerptText(text: string, max = EXCERPT_MAX): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

export function timestampFromExtractionRunPath(path: string): string | undefined {
  const name = basename(path);
  const m = name.match(
    /^(?:extraction_run_|manual_extraction_run_)(20\d{12}(?:\d{3})?)\.jsonl$/,
  );
  return m?.[1];
}

export function isManualExtractionRunPath(path: string): boolean {
  return /^manual_extraction_run_20\d{12}(?:\d{3})?\.jsonl$/.test(basename(path));
}

export function isSafeExtractionRunPath(path: string): boolean {
  return /(?:extraction_run_|manual_extraction_run_)20\d{12}(?:\d{3})?\.jsonl$/.test(
    basename(path),
  );
}

export function reviewQueueFilenameForRunPath(inputPath: string): string {
  const runTs = timestampFromExtractionRunPath(inputPath) ?? runTimestampId();
  const prefix = isManualExtractionRunPath(inputPath)
    ? "manual_review_queue"
    : "review_queue";
  return `${prefix}_${runTs}.csv`;
}

function tokenizeComparable(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2),
  );
}

function overlapHint(a: string, b: string): string {
  const ta = tokenizeComparable(a);
  const tb = tokenizeComparable(b);
  if (!ta.size || !tb.size) return "";
  let overlap = 0;
  for (const t of ta) {
    if (tb.has(t)) overlap += 1;
  }
  const ratio = overlap / Math.max(ta.size, tb.size);
  if (ratio >= 0.5) return "high";
  if (ratio >= 0.2) return "partial";
  return "low";
}

function titleBusinessOverlapHint(title: string, businessName: string): string {
  const t = title.trim().toLowerCase();
  const b = businessName.trim().toLowerCase();
  if (!t || !b) return "";
  if (t.includes(b) || b.includes(t)) return "high";
  return overlapHint(title, businessName);
}

function emptyExpoFields(): Pick<
  ReviewQueueRow,
  | "extracted_business_name"
  | "extracted_business_category"
  | "extracted_tagline"
  | "extracted_summary"
  | "extracted_emails"
  | "extracted_phone_numbers"
  | "extracted_social_links"
  | "extracted_addresses"
  | "extracted_contact_links"
  | "extracted_products"
  | "extracted_services"
  | "extracted_products_services"
  | "logo_candidate_count"
  | "selected_logo_url"
  | "logo_candidate_urls"
  | "extracted_color_hexes"
  | "primary_color_hex"
  | "secondary_color_hex"
  | "palette_source"
  | "palette_confidence"
  | "palette_raw_color_count"
  | "palette_distinct_color_count"
  | "pages_inspected"
  | "pages_attempted"
  | "pages_failed"
  | "scrape_depth_diagnostics"
  | "extraction_warnings"
  | "website_fetch_status"
  | "website_fetch_reason"
  | "website_final_url"
  | "extraction_provider"
  | "extraction_model"
> {
  return {
    extracted_business_name: "",
    extracted_business_category: "",
    extracted_tagline: "",
    extracted_summary: "",
    extracted_emails: "",
    extracted_phone_numbers: "",
    extracted_social_links: "",
    extracted_addresses: "",
    address_location: "",
    address_source: "",
    address_confidence: "",
    address_missing_reason: "",
    extracted_contact_links: "",
    extracted_products: "",
    extracted_services: "",
    extracted_products_services: "",
    logo_candidate_count: "",
    selected_logo_url: "",
    logo_candidate_urls: "",
    extracted_color_hexes: "",
    primary_color_hex: "",
    secondary_color_hex: "",
    palette_source: "",
    palette_confidence: "",
    palette_raw_color_count: "",
    palette_distinct_color_count: "",
    pages_inspected: "",
    pages_attempted: "",
    pages_failed: "",
    scrape_depth_diagnostics: "",
    extraction_warnings: "",
    website_fetch_status: "",
    website_fetch_reason: "",
    website_final_url: "",
    extraction_provider: "",
    extraction_model: "",
  };
}

function scrapeMetadataFromExpo(
  expo: DesignIntakeExtractResponse | undefined,
): Pick<
  ReviewQueueRow,
  | "pages_attempted"
  | "pages_failed"
  | "scrape_depth_diagnostics"
  | "extraction_warnings"
  | "website_fetch_status"
  | "website_fetch_reason"
  | "website_final_url"
> {
  const empty = {
    pages_attempted: "",
    pages_failed: "",
    scrape_depth_diagnostics: "",
    extraction_warnings: "",
    website_fetch_status: "",
    website_fetch_reason: "",
    website_final_url: "",
  };
  if (!expo?.metadata) return empty;

  const meta = expo.metadata;
  const wf = meta.websiteFetch;
  const diagnostics = wf?.scrapeDepthDiagnostics ?? [];
  const warnings = meta.warnings ?? [];

  return {
    pages_attempted:
      typeof wf?.pagesAttempted === "number" ? String(wf.pagesAttempted) : "",
    pages_failed:
      typeof wf?.pagesFailed === "number" ? String(wf.pagesFailed) : "",
    scrape_depth_diagnostics:
      diagnostics.length > 0 ? JSON.stringify(diagnostics) : "",
    extraction_warnings: warnings.length > 0 ? JSON.stringify(warnings) : "",
    website_fetch_status: wf?.status?.trim() ?? "",
    website_fetch_reason: wf?.reason?.trim() ?? "",
    website_final_url: wf?.finalUrl?.trim() ?? "",
  };
}

function logoFieldsFromCandidates(logos: LogoCandidate[]): Pick<
  ReviewQueueRow,
  "logo_candidate_count" | "selected_logo_url" | "logo_candidate_urls"
> {
  if (logos.length === 0) {
    return {
      logo_candidate_count: "",
      selected_logo_url: "",
      logo_candidate_urls: "",
    };
  }

  const limited = logos.slice(0, 5).map((logo) => ({
    url: logo.url?.trim() ?? "",
    source: logo.source,
    logoRole: logo.logoRole,
  })).filter((entry) => entry.url);

  return {
    logo_candidate_count: String(logos.length),
    selected_logo_url: limited[0]?.url ?? "",
    logo_candidate_urls:
      limited.length > 0 ? JSON.stringify(limited) : "",
  };
}

function refineLogoPaletteColorFields(
  colorFields: Pick<
    ReviewQueueRow,
    "extracted_color_hexes" | "primary_color_hex" | "secondary_color_hex"
  >,
  paletteSource: string,
): {
  colorFields: Pick<
    ReviewQueueRow,
    "extracted_color_hexes" | "primary_color_hex" | "secondary_color_hex"
  >;
  rawColorCount?: number;
  distinctColorCount?: number;
} {
  if (paletteSource !== "logo") {
    return { colorFields };
  }

  const hexes = parseHexListJson(colorFields.extracted_color_hexes);
  if (hexes.length === 0) return { colorFields };

  const refined = refineLogoPaletteHexes(hexes);
  return {
    colorFields: brandColorFieldsFromTokens(refined.colors),
    rawColorCount: refined.rawColorCount,
    distinctColorCount: refined.distinctColorCount,
  };
}

function extractExpoFields(
  expo?: DesignIntakeExtractResponse,
): ReturnType<typeof emptyExpoFields> {
  if (!expo) return emptyExpoFields();

  const business = expo.business;
  const brand = expo.brand;
  const designIntake = expo.designIntake;
  const meta = expo.metadata;

  const logos = brand?.logoCandidates ?? [];
  const name = business?.name?.trim() ?? "";
  const headline = designIntake?.recommendedHeadline?.trim() ?? "";
  const supporting = designIntake?.recommendedSupportingText?.trim() ?? "";

  let tagline = "";
  if (headline && headline.toLowerCase() !== name.toLowerCase()) {
    tagline = headline;
  }

  let summary = supporting;
  if (!summary && expo.content) {
    const parts = [
      ...(expo.content.services ?? []),
      ...(expo.content.products ?? []),
    ].filter(Boolean);
    if (parts.length > 0) summary = parts.slice(0, 4).join("; ");
  }

  let colorFields = brandColorFieldsFromTokens(collectColorTokensFromExpo(expo));
  const paletteFields = resolveReviewPaletteFields(expo, colorFields);
  const refinedColors = refineLogoPaletteColorFields(
    colorFields,
    paletteFields.palette_source,
  );
  colorFields = refinedColors.colorFields;

  const rawColorCount =
    brand?.paletteRawColorCount ??
    meta?.paletteRawColorCount ??
    refinedColors.rawColorCount;
  const distinctColorCount =
    brand?.paletteDistinctColorCount ??
    meta?.paletteDistinctColorCount ??
    refinedColors.distinctColorCount;

  const logoFields = logoFieldsFromCandidates(logos);
  const contactFields = contactFieldsFromCollected(collectContactFromExpo(expo));
  const offeringsFields = offeringsFieldsFromCollected(
    collectOfferingsFromExpo(expo),
  );

  return {
    extracted_business_name: name,
    extracted_business_category: designIntake?.productCategory?.trim() ?? "",
    extracted_tagline: tagline,
    extracted_summary: summary,
    ...offeringsFields,
    ...contactFields,
    ...logoFields,
    ...colorFields,
    ...paletteFields,
    palette_raw_color_count:
      rawColorCount != null && rawColorCount > 0 ? String(rawColorCount) : "",
    palette_distinct_color_count:
      distinctColorCount != null && distinctColorCount > 0
        ? String(distinctColorCount)
        : "",
    pages_inspected:
      typeof meta?.pagesInspected === "number"
        ? String(meta.pagesInspected)
        : "",
    ...scrapeMetadataFromExpo(expo),
    extraction_provider: meta?.source?.trim() ?? "",
    extraction_model: meta?.claude?.model?.trim() ?? "",
  };
}

function isSuccessStatus(status: string): boolean {
  return status === "success";
}

function isErrorStatus(status: string): boolean {
  return (
    status === "fetch_error" ||
    status === "extraction_error" ||
    status === "skipped"
  );
}

export function parseExtractionJsonl(text: string): {
  records: ExtractionJsonlRecord[];
  parseErrors: { line: number; message: string }[];
} {
  const records: ExtractionJsonlRecord[] = [];
  const parseErrors: { line: number; message: string }[] = [];
  const lines = text.split("\n");

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const lineNo = index + 1;
    try {
      const parsed = JSON.parse(trimmed) as ExtractionJsonlRecord;
      records.push(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      parseErrors.push({ line: lineNo, message });
    }
  });

  return { records, parseErrors };
}

export function reviewRowFromExtractionRecord(
  record: ExtractionJsonlRecord,
): ReviewQueueRow {
  const input = record.input;
  const domain = input.domain?.trim() ?? "";
  const canonical =
    input.canonical_domain?.trim() ||
    canonicalDomainFromHost(domain) ||
    "";

  const expo = extractExpoFields(record.expo_output);
  const projectTitle = input.project_title?.trim() ?? "";
  const businessName = expo.extracted_business_name;

  const row = {} as ReviewQueueRow;
  for (const col of REVIEW_QUEUE_COLUMNS) {
    row[col] = "";
  }

  Object.assign(row, {
    ds_number: input.ds_number ?? "",
    ds_id: input.ds_id ?? "",
    project_title: projectTitle,
    project_type: input.project_type ?? "",
    shop_code: input.shop_code ?? "",
    normalized_url: input.normalized_url ?? "",
    domain,
    canonical_domain: canonical,
    source_column: input.source_column ?? "",
    first_req_description_excerpt: excerptText(
      input.first_req_description ?? "",
    ),
    first_req_note_excerpt: excerptText(input.first_req_note ?? ""),
    status: record.status ?? "",
    elapsed_ms: String(record.elapsed_ms ?? ""),
    error_message: record.error_message ?? "",
    ...expo,
    business_name_similarity_hint: overlapHint(projectTitle, businessName),
    title_business_name_overlap_hint: titleBusinessOverlapHint(
      projectTitle,
      businessName,
    ),
  });

  return row;
}

export function reviewQueueToCsv(rows: ReviewQueueRow[]): string {
  const lines = [REVIEW_QUEUE_COLUMNS.join(",")];
  for (const row of rows) {
    lines.push(
      REVIEW_QUEUE_COLUMNS.map((col) => escapeCsvCell(row[col] ?? "")).join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function buildReviewQueueFromJsonl(inputPath: string): ReviewQueueBuildResult {
  if (!isSafeExtractionRunPath(inputPath)) {
    throw new Error(
      `Expected extraction_run_<timestamp>.jsonl or manual_extraction_run_<timestamp>.jsonl, got: ${basename(inputPath)}`,
    );
  }

  ensureEvalDirs();
  const text = readFileSync(inputPath, "utf8");
  const { records, parseErrors } = parseExtractionJsonl(text);

  const reviewRows: ReviewQueueRow[] = [];
  let noColorFieldCount = 0;
  let noOfferingsFieldCount = 0;

  for (const record of records) {
    const row = reviewRowFromExtractionRecord(record);
    reviewRows.push(row);

    const label =
      record.input.domain?.trim() ||
      record.input.normalized_url?.trim() ||
      record.input.ds_number ||
      "row";

    if (
      isSuccessStatus(record.status) &&
      record.expo_output &&
      !row.extracted_color_hexes.trim()
    ) {
      noColorFieldCount += 1;
      console.log(`  No color fields found in expo_output for ${label}`);
    }

    if (
      isSuccessStatus(record.status) &&
      record.expo_output &&
      !hasOfferingsForRow(row)
    ) {
      noOfferingsFieldCount += 1;
      console.log(`  No products/services found in expo_output for ${label}`);
    }
  }

  const offeringsRowCount = reviewRows.filter((row) =>
    hasOfferingsForRow(row),
  ).length;

  const paletteDiagnostics = computePaletteSourceDiagnostics(reviewRows);

  const outputPath = join(
    EVAL_RESULTS_DIR,
    reviewQueueFilenameForRunPath(inputPath),
  );
  const runId = timestampFromExtractionRunPath(inputPath) ?? "";
  const processedAt = runId ? evalRunIdToIso(runId) ?? "" : "";
  const queueFilename = basename(outputPath);
  for (const row of reviewRows) {
    row.extraction_run_id = runId;
    row.processed_at = processedAt;
    row.source_review_queue = queueFilename;
  }
  writeFileSync(outputPath, reviewQueueToCsv(reviewRows), "utf8");

  let successCount = 0;
  let errorCount = 0;
  for (const row of reviewRows) {
    if (isSuccessStatus(row.status)) successCount += 1;
    else if (isErrorStatus(row.status)) errorCount += 1;
  }

  return {
    inputPath,
    outputPath,
    rowsRead: records.length,
    reviewRowsWritten: reviewRows.length,
    successCount,
    errorCount,
    noColorFieldCount,
    noOfferingsFieldCount,
    offeringsRowCount,
    parseErrors,
    paletteSourceLogoCount: paletteDiagnostics.paletteSourceLogo,
    paletteSourceExtractionCount: paletteDiagnostics.paletteSourceExtraction,
    colorsMissingPaletteSourceCount:
      paletteDiagnostics.colorsMissingPaletteSource,
  };
}

export function printReviewQueueSummary(result: ReviewQueueBuildResult): void {
  console.log("Historical review queue");
  console.log(`  Input:  ${result.inputPath}`);
  console.log(`  Rows read:           ${result.rowsRead}`);
  console.log(`  Review rows written: ${result.reviewRowsWritten}`);
  console.log(`  Success:             ${result.successCount}`);
  console.log(`  Errors:              ${result.errorCount}`);
  console.log(
    `  Rows with products/services: ${result.offeringsRowCount}/${result.reviewRowsWritten}`,
  );
  if (result.noColorFieldCount > 0) {
    console.log(
      `  No colors in output: ${result.noColorFieldCount} success row(s)`,
    );
  }
  if (result.noOfferingsFieldCount > 0) {
    console.log(
      `  No products/services in output: ${result.noOfferingsFieldCount} success row(s)`,
    );
  }
  if (result.paletteSourceLogoCount !== undefined) {
    console.log(
      `  Rows with colors but missing palette_source: ${result.colorsMissingPaletteSourceCount ?? 0}`,
    );
    console.log(`  Rows with palette_source=logo: ${result.paletteSourceLogoCount}`);
    console.log(
      `  Rows with palette_source=extraction: ${result.paletteSourceExtractionCount}`,
    );
  }
  console.log(`  Output: ${result.outputPath}`);

  if (result.parseErrors.length > 0) {
    console.log("  Parse warnings:");
    for (const err of result.parseErrors) {
      console.log(`    line ${err.line}: ${err.message}`);
    }
  }
}
