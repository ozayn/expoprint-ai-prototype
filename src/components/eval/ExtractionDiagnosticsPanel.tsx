import Link from "next/link";
import type { BrandAuditRow } from "@/lib/evalLocal/brandAuditRow";
import {
  computeExtractionDiagnosticsSummary,
  DIAGNOSTIC_REASON_LABELS,
  type DiagnosticFilter,
  type DiagnosticQuickFilter,
  type DiagnosticReason,
  parseDiagnosticFilterParam,
} from "@/lib/evalLocal/evalDiagnostics";
import { EvalHorizontalBars, barWidthsFromCounts } from "./EvalHorizontalBars";
import {
  buildEvalViewerHref,
  patchEvalViewerQuery,
  type EvalViewerQueryParams,
} from "@/lib/evalLocal/evalViewerQuery";

type Props = {
  rows: BrandAuditRow[];
  basePath: string;
  searchParams: EvalViewerQueryParams;
};

const QUICK_FILTERS: {
  id: DiagnosticQuickFilter | "failed";
  label: string;
  reason?: DiagnosticReason;
  countKey?: keyof ReturnType<typeof computeExtractionDiagnosticsSummary>;
}[] = [
  { id: "failed", label: "Show failed rows", countKey: "failedRows" },
  {
    id: "shallow",
    label: "Show shallow rows",
    countKey: "shallowSuccessRows",
  },
  { id: "fetch_error", label: "Show fetch-error rows", reason: "fetch_error" },
  { id: "blocked", label: "Show blocked rows", reason: "blocked" },
  { id: "timeout", label: "Show timeout rows", reason: "timeout" },
  { id: "unknown", label: "Show unknown rows", reason: "unknown" },
  {
    id: "partial",
    label: "Show partial rows",
    countKey: "partialExtractionRows",
  },
];

function diagnosticHref(
  basePath: string,
  searchParams: EvalViewerQueryParams,
  filter: DiagnosticFilter | "failed" | "all",
): string {
  const next = patchEvalViewerQuery(searchParams, {
    diagnostic: filter === "all" ? "" : filter,
    status:
      filter === "all"
        ? ""
        : filter === "failed"
          ? "failed"
          : searchParams.status,
    view: searchParams.view ?? "inventory",
  });
  return buildEvalViewerHref(basePath, next);
}

function reasonFilterForBar(
  reason: DiagnosticReason,
): Exclude<DiagnosticFilter, "all"> {
  if (reason === "scrape_depth_low") return "shallow";
  if (reason === "body_truncated") return "partial";
  return reason;
}

function isReasonFilterActive(
  activeFilter: DiagnosticFilter,
  reason: DiagnosticReason,
): boolean {
  if (activeFilter === reason) return true;
  if (activeFilter === "shallow" && reason === "scrape_depth_low") return true;
  if (activeFilter === "partial" && reason === "body_truncated") return true;
  return false;
}

export function ExtractionDiagnosticsPanel({
  rows,
  basePath,
  searchParams,
}: Props) {
  const summary = computeExtractionDiagnosticsSummary(rows);
  const activeFilter = parseDiagnosticFilterParam(searchParams.diagnostic);
  const activeStatus = searchParams.status?.trim().toLowerCase();
  const hasActiveDiagnostic =
    activeFilter !== "all" || activeStatus === "failed";
  const showPanel =
    summary.failedRows > 0 ||
    summary.shallowSuccessRows > 0 ||
    summary.partialExtractionRows > 0 ||
    summary.reasonCounts.length > 0;

  if (!showPanel) return null;

  const reasonBarWidths = barWidthsFromCounts(
    summary.reasonCounts.map((entry) => entry.count),
  );
  const reasonItems = summary.reasonCounts.map((entry, index) => ({
    key: entry.reason,
    label: DIAGNOSTIC_REASON_LABELS[entry.reason],
    count: entry.count,
    barPercent: reasonBarWidths[index] ?? 0,
    detail: `${entry.count.toLocaleString()} rows`,
    href: diagnosticHref(
      basePath,
      searchParams,
      reasonFilterForBar(entry.reason),
    ),
    isActive: isReasonFilterActive(activeFilter, entry.reason),
  }));

  return (
    <section className="mt-8 border-t border-zinc-200/60 pt-8">
      <h2 className="text-sm font-medium text-zinc-800">
        Failure / low-depth diagnostics
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
        Grouped from row status, scrape depth, fetch metadata, and warnings when
        available. Click a reason or use the filters below to inspect matching
        rows in the table.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryStat label="Failed rows" value={summary.failedRows} />
        <SummaryStat
          label="Successful but shallow (0–1 pages)"
          value={summary.shallowSuccessRows}
        />
        <SummaryStat
          label="Partial extraction rows"
          value={summary.partialExtractionRows}
        />
        <SummaryStat
          label="Blocked / fetch-error rows"
          value={summary.blockedOrFetchErrorRows}
        />
      </div>

      {reasonItems.length > 0 ? (
        <div className="mt-6">
          <h3 className="text-xs font-medium text-zinc-700">
            Diagnostic reasons (rows may appear in multiple groups)
          </h3>
          <div className="mt-3">
            <EvalHorizontalBars items={reasonItems} />
          </div>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        {QUICK_FILTERS.map((filter) => {
          const isActive =
            filter.id === "failed"
              ? activeStatus === "failed" && activeFilter === "all"
              : activeFilter === filter.id;
          const count = filter.reason
            ? summary.reasonCounts.find((entry) => entry.reason === filter.reason)
                ?.count ?? 0
            : filter.countKey
              ? summary[filter.countKey]
              : 0;
          if (count === 0) return null;

          return (
            <Link
              key={filter.id}
              href={diagnosticHref(basePath, searchParams, filter.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                isActive
                  ? "border-zinc-800 bg-zinc-800 text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300"
              }`}
            >
              {filter.label}
              <span className="ml-1 opacity-70">
                ({count.toLocaleString()})
              </span>
            </Link>
          );
        })}
        {hasActiveDiagnostic ? (
          <Link
            href={diagnosticHref(basePath, searchParams, "all")}
            className="rounded-full border border-transparent px-3 py-1 text-xs text-zinc-500 hover:text-zinc-800"
          >
            Clear diagnostic filter
          </Link>
        ) : null}
      </div>

      <div className="mt-5 rounded-lg border border-zinc-200/80 bg-zinc-50/60 px-4 py-3 text-xs leading-relaxed text-zinc-600">
        <p className="font-medium text-zinc-700">What this means</p>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>
            Failed rows may need retry, browser-rendered extraction, or manual
            review.
          </li>
          <li>
            Shallow rows may still have usable brand data, but with lower
            confidence.
          </li>
          <li>
            Partial rows used capped HTML and should be reviewed cautiously.
          </li>
        </ul>
      </div>
    </section>
  );
}

function SummaryStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-zinc-200/80 bg-white px-3 py-2">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
        {value.toLocaleString()}
      </p>
    </div>
  );
}
