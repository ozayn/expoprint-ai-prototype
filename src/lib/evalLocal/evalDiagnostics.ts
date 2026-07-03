import type { BrandAuditRow } from "./brandAuditRow";
import { normalizeEvalStatus } from "./normalizeEvalStatus";
import { parsePagesInspected } from "./scrapeDepth";

export const DIAGNOSTIC_REASONS = [
  "blocked",
  "timeout",
  "fetch_error",
  "body_truncated",
  "pages_failed",
  "no_same_domain_links",
  "no_contact_pages_found",
  "scrape_depth_low",
  "unsupported_type",
  "unknown",
] as const;

export type DiagnosticReason = (typeof DIAGNOSTIC_REASONS)[number];

export const DIAGNOSTIC_REASON_LABELS: Record<DiagnosticReason, string> = {
  blocked: "Blocked (HTTP access denied)",
  timeout: "Timeout",
  fetch_error: "Fetch error",
  body_truncated: "Body truncated (partial HTML)",
  pages_failed: "Extra pages failed",
  no_same_domain_links: "No same-domain links",
  no_contact_pages_found: "No contact pages found",
  scrape_depth_low: "Low scrape depth (0–1 pages)",
  unsupported_type: "Unsupported content type",
  unknown: "Unknown / no diagnostic metadata",
};

export type DiagnosticQuickFilter =
  | "failed"
  | "shallow"
  | "blocked"
  | "timeout"
  | "partial"
  | "fetch_error"
  | "unknown";

export type DiagnosticFilter = DiagnosticQuickFilter | DiagnosticReason | "all";

export type DiagnosticReasonCount = {
  reason: DiagnosticReason;
  label: string;
  count: number;
};

export type ExtractionDiagnosticsSummary = {
  totalRows: number;
  failedRows: number;
  shallowSuccessRows: number;
  partialExtractionRows: number;
  blockedOrFetchErrorRows: number;
  reasonCounts: DiagnosticReasonCount[];
};

const BLOCKED_ERROR_RE =
  /^(http_(403|401|429|451|405)|site_blocked|blocked|access_denied)/i;
const TIMEOUT_ERROR_RE = /timeout|timed_out|etimedout/i;
const UNSUPPORTED_TYPE_RE = /unsupported|content[-_ ]type|not_html/i;

function parseJsonStringArray(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean);
    }
  } catch {
    return trimmed
      .split(/[,;]\s*/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseScrapeDepthDiagnostics(row: BrandAuditRow): string[] {
  return parseJsonStringArray(row.scrape_depth_diagnostics ?? "");
}

export function parseExtractionWarnings(row: BrandAuditRow): string[] {
  return parseJsonStringArray(row.extraction_warnings ?? "");
}

function addReason(
  reasons: Set<DiagnosticReason>,
  code: string,
): void {
  const normalized = code.trim().toLowerCase().replace(/\s+/g, "_");
  if (
    (DIAGNOSTIC_REASONS as readonly string[]).includes(normalized)
  ) {
    reasons.add(normalized as DiagnosticReason);
  }
}

function inferFromErrorMessage(
  reasons: Set<DiagnosticReason>,
  errorMessage: string,
): void {
  const err = errorMessage.trim().toLowerCase();
  if (!err) return;
  if (BLOCKED_ERROR_RE.test(err)) {
    reasons.add("blocked");
    return;
  }
  if (TIMEOUT_ERROR_RE.test(err)) {
    reasons.add("timeout");
    return;
  }
  if (err.includes("body_truncated") || err.includes("partial")) {
    reasons.add("body_truncated");
    return;
  }
  if (UNSUPPORTED_TYPE_RE.test(err)) {
    reasons.add("unsupported_type");
    return;
  }
  if (
    err.includes("fetch") ||
    err.includes("http_") ||
    err.includes("website")
  ) {
    reasons.add("fetch_error");
  }
}

function inferFromWarnings(
  reasons: Set<DiagnosticReason>,
  warnings: string[],
): void {
  for (const warning of warnings) {
    const lower = warning.toLowerCase();
    if (lower.includes("scrape depth diagnostics:")) {
      const tail = lower.split("scrape depth diagnostics:")[1] ?? "";
      for (const token of tail.split(/[,;]/)) {
        addReason(reasons, token);
      }
    }
    if (
      lower.includes("body_truncated") ||
      lower.includes("large_site_partial") ||
      lower.includes("partial extraction")
    ) {
      reasons.add("body_truncated");
    }
    if (lower.includes("site_blocked") || lower.includes("blocked static")) {
      reasons.add("blocked");
    }
    if (lower.includes("website fetch failed")) {
      reasons.add("fetch_error");
    }
    if (lower.includes("timeout")) {
      reasons.add("timeout");
    }
  }
}

export function diagnosticReasonsForRow(row: BrandAuditRow): DiagnosticReason[] {
  const reasons = new Set<DiagnosticReason>();

  for (const code of parseScrapeDepthDiagnostics(row)) {
    addReason(reasons, code);
  }

  const fetchStatus = row.website_fetch_status?.trim().toLowerCase() ?? "";
  const fetchReason = row.website_fetch_reason?.trim().toLowerCase() ?? "";
  if (fetchStatus === "partial" || fetchReason === "body_truncated") {
    reasons.add("body_truncated");
  }
  if (fetchStatus === "failed") {
    if (BLOCKED_ERROR_RE.test(fetchReason)) {
      reasons.add("blocked");
    } else if (TIMEOUT_ERROR_RE.test(fetchReason)) {
      reasons.add("timeout");
    } else {
      reasons.add("fetch_error");
    }
  }

  inferFromErrorMessage(reasons, row.error_message ?? "");
  inferFromWarnings(reasons, parseExtractionWarnings(row));

  const pagesFailed = Number.parseInt(row.pages_failed?.trim() ?? "", 10);
  if (Number.isFinite(pagesFailed) && pagesFailed > 0) {
    reasons.add("pages_failed");
  }

  const normalized = normalizeEvalStatus({ status: row.status });
  const pages = parsePagesInspected(row);
  if (normalized === "success" && (pages === null || pages <= 1)) {
    reasons.add("scrape_depth_low");
  }

  if (normalized === "failed" && reasons.size === 0) {
    reasons.add("unknown");
  }

  if (reasons.size === 0 && normalized === "success") {
    return [];
  }

  if (reasons.size === 0) {
    reasons.add("unknown");
  }

  return [...reasons];
}

export function isShallowSuccessRow(row: BrandAuditRow): boolean {
  if (normalizeEvalStatus({ status: row.status }) !== "success") {
    return false;
  }
  const pages = parsePagesInspected(row);
  return pages === null || pages <= 1;
}

export function isPartialExtractionRow(row: BrandAuditRow): boolean {
  const fetchStatus = row.website_fetch_status?.trim().toLowerCase();
  if (fetchStatus === "partial") return true;
  const reasons = diagnosticReasonsForRow(row);
  return reasons.includes("body_truncated");
}

export function isBlockedOrFetchErrorRow(row: BrandAuditRow): boolean {
  const reasons = diagnosticReasonsForRow(row);
  return (
    reasons.includes("blocked") ||
    reasons.includes("fetch_error") ||
    reasons.includes("timeout")
  );
}

export function parseDiagnosticFilterParam(
  value: string | undefined,
): DiagnosticFilter {
  const v = value?.trim().toLowerCase().replace(/\s+/g, "_");
  if (!v || v === "all") return "all";
  const quickFilters: DiagnosticQuickFilter[] = [
    "failed",
    "shallow",
    "blocked",
    "timeout",
    "partial",
    "fetch_error",
    "unknown",
  ];
  if (quickFilters.includes(v as DiagnosticQuickFilter)) {
    return v as DiagnosticQuickFilter;
  }
  if ((DIAGNOSTIC_REASONS as readonly string[]).includes(v)) {
    return v as DiagnosticReason;
  }
  return "all";
}

export function diagnosticFilterLabel(
  filter: Exclude<DiagnosticFilter, "all">,
): string {
  if (filter === "failed") return "Failed rows";
  if (filter === "shallow") return "Low scrape depth (0–1 pages)";
  if (filter === "partial") return "Partial extraction";
  return DIAGNOSTIC_REASON_LABELS[filter as DiagnosticReason] ?? filter;
}

export function countRowsMatchingDiagnosticFilter(
  rows: BrandAuditRow[],
  filter: DiagnosticFilter,
): number {
  if (filter === "all") return rows.length;
  return rows.filter((row) => rowMatchesDiagnosticFilter(row, filter)).length;
}

export function formatActiveDiagnosticFilterLine(
  filter: Exclude<DiagnosticFilter, "all">,
  count: number,
): string {
  return `Diagnostic filter: ${diagnosticFilterLabel(filter)} · ${count.toLocaleString()} rows`;
}

export function rowMatchesDiagnosticFilter(
  row: BrandAuditRow,
  filter: DiagnosticFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "failed") {
    return normalizeEvalStatus({ status: row.status }) === "failed";
  }
  if (filter === "shallow") {
    return isShallowSuccessRow(row);
  }
  if (filter === "blocked") {
    return diagnosticReasonsForRow(row).includes("blocked");
  }
  if (filter === "timeout") {
    return diagnosticReasonsForRow(row).includes("timeout");
  }
  if (filter === "partial") {
    return isPartialExtractionRow(row);
  }
  if (filter === "fetch_error") {
    return diagnosticReasonsForRow(row).includes("fetch_error");
  }
  if (filter === "unknown") {
    return diagnosticReasonsForRow(row).includes("unknown");
  }
  if ((DIAGNOSTIC_REASONS as readonly string[]).includes(filter)) {
    return diagnosticReasonsForRow(row).includes(filter as DiagnosticReason);
  }
  return true;
}

export function computeExtractionDiagnosticsSummary(
  rows: BrandAuditRow[],
): ExtractionDiagnosticsSummary {
  const reasonCounts = new Map<DiagnosticReason, number>();
  for (const reason of DIAGNOSTIC_REASONS) {
    reasonCounts.set(reason, 0);
  }

  let failedRows = 0;
  let shallowSuccessRows = 0;
  let partialExtractionRows = 0;
  let blockedOrFetchErrorRows = 0;

  for (const row of rows) {
    const normalized = normalizeEvalStatus({ status: row.status });
    if (normalized === "failed") failedRows += 1;
    if (isShallowSuccessRow(row)) shallowSuccessRows += 1;
    if (isPartialExtractionRow(row)) partialExtractionRows += 1;
    if (isBlockedOrFetchErrorRow(row)) blockedOrFetchErrorRows += 1;

    const reasons = diagnosticReasonsForRow(row);
    if (reasons.length === 0) continue;
    for (const reason of reasons) {
      reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
    }
  }

  const reasonCountsList: DiagnosticReasonCount[] = DIAGNOSTIC_REASONS.map(
    (reason) => ({
      reason,
      label: DIAGNOSTIC_REASON_LABELS[reason],
      count: reasonCounts.get(reason) ?? 0,
    }),
  ).filter((entry) => entry.count > 0);

  return {
    totalRows: rows.length,
    failedRows,
    shallowSuccessRows,
    partialExtractionRows,
    blockedOrFetchErrorRows,
    reasonCounts: reasonCountsList,
  };
}
