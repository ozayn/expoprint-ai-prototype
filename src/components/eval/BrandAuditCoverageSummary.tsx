import { CoverageByFieldChart } from "./CoverageByFieldChart";
import { ExtractionDiagnosticsPanel } from "./ExtractionDiagnosticsPanel";
import { ScrapeDepthChart } from "./ScrapeDepthChart";
import type { BrandAuditRow } from "@/lib/evalLocal/brandAuditRow";
import type { EvalViewerQueryParams } from "@/lib/evalLocal/evalViewerQuery";
import type { UrlInventoryStats } from "@/lib/evalLocal/urlInventoryJoin";

type Props = {
  rows: BrandAuditRow[];
  inventoryStats?: UrlInventoryStats | null;
  basePath?: string;
  searchParams?: EvalViewerQueryParams;
};

function formatInventoryStatsLine(stats: UrlInventoryStats): string {
  const parts = [
    `${stats.totalRawCandidates.toLocaleString()} URL candidates`,
    `${stats.uniqueCanonicalSites.toLocaleString()} unique sites`,
  ];
  if (stats.hiddenDuplicateVariants > 0) {
    parts.push(
      `${stats.hiddenDuplicateVariants.toLocaleString()} duplicate variants hidden`,
    );
  }
  parts.push(`${stats.processedCount.toLocaleString()} processed`);
  parts.push(`${stats.notRunCount.toLocaleString()} not run`);
  parts.push(`${stats.successCount.toLocaleString()} success`);
  if (stats.failedCount > 0) {
    parts.push(`${stats.failedCount.toLocaleString()} failed`);
  }
  if (stats.latestBatchCount > 0) {
    parts.push(`${stats.latestBatchCount.toLocaleString()} in latest batch`);
  }
  return parts.join(" · ");
}

export function BrandAuditCoverageSummary({
  rows,
  inventoryStats,
  basePath = "/internal/eval",
  searchParams = {},
}: Props) {
  const hasExtraction = rows.length > 0;
  const hasInventory =
    inventoryStats && inventoryStats.totalRawCandidates > 0;

  if (!hasExtraction && !hasInventory) {
    return null;
  }

  return (
    <section className="mb-6 border-b border-zinc-200/60 pb-6">
      {hasInventory ? (
        <div className="mb-5">
          <h2 className="text-sm font-medium text-zinc-800">URL inventory</h2>
          <p className="mt-1 text-xs text-zinc-500">
            {formatInventoryStatsLine(inventoryStats!)}
          </p>
        </div>
      ) : null}

      {hasExtraction ? (
        <>
          <div className="grid gap-8 md:grid-cols-2 md:gap-6">
            <CoverageByFieldChart rows={rows} />
            <ScrapeDepthChart rows={rows} />
          </div>
          <ExtractionDiagnosticsPanel
            rows={rows}
            basePath={basePath}
            searchParams={searchParams}
          />
        </>
      ) : null}
    </section>
  );
}
