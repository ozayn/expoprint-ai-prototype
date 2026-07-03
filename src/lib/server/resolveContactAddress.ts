import type { ExtractedKey, ExtractedRow } from "@/lib/designIntakeState";
import {
  isPlausiblePhysicalAddress,
  resolveContactAddress,
  type AddressConfidence,
  type AddressMissingReason,
  type AddressSource,
  type ExtractedAddressCandidate,
} from "@/lib/addressExtraction";
import type { WebsiteContentExtraction } from "@/lib/server/extractWebsiteContent";
import { pageLooksContactFormOnly } from "@/lib/server/scrapeContactSignals";
import type { WebsiteFetchMeta } from "@/lib/analyzeWebsiteResponse";
import { isStaticFetchBlocked } from "@/lib/websiteFetchBlocked";

export type ResolvedAddressFields = {
  address: string;
  source?: AddressSource;
  confidence?: AddressConfidence;
  missingReasons: AddressMissingReason[];
};

export function scrapedAddressCandidatesFromExtraction(
  extraction: WebsiteContentExtraction,
): ExtractedAddressCandidate[] {
  return extraction.structuredContact.addressCandidates ?? [];
}

export function resolveAddressForExtractedRows(
  rows: Record<ExtractedKey, ExtractedRow>,
  extraction: WebsiteContentExtraction,
  websiteFetch: WebsiteFetchMeta,
): ResolvedAddressFields {
  const claudeAddress = rows.address?.value?.trim() ?? "";
  const scrapedCandidates = scrapedAddressCandidatesFromExtraction(extraction);
  const footerAndVisible = [
    extraction.structuredContact.footerTextSample,
    extraction.homepage.visibleTextSample,
    ...extraction.additionalPages.map((p) => p.visibleTextSample),
  ].join(" ");

  const resolved = resolveContactAddress({
    claudeAddress,
    scrapedCandidates,
    pagesInspected: websiteFetch.pagesFetched,
    scrapeDepthDiagnostics: websiteFetch.scrapeDepthDiagnostics,
    websiteFetchStatus: websiteFetch.status,
    websiteFetchReason: websiteFetch.reason,
    hadAddressNoiseFiltered:
      Boolean(claudeAddress) &&
      !isPlausiblePhysicalAddress(claudeAddress, { source: "claude" }),
    hadContactFormOnly: pageLooksContactFormOnly(footerAndVisible),
  });

  if (resolved.address && rows.address) {
    rows.address = {
      ...rows.address,
      value: resolved.address,
      useForDesign: true,
    };
  }

  return {
    address: resolved.address,
    source: resolved.source,
    confidence: resolved.confidence,
    missingReasons: resolved.missingReasons,
  };
}

export function addressMissingReasonCodesForFetch(
  websiteFetch: WebsiteFetchMeta,
  missingReasons: AddressMissingReason[],
): AddressMissingReason[] {
  const codes: AddressMissingReason[] = [...missingReasons];
  if (
    websiteFetch.status === "failed" ||
    isStaticFetchBlocked(websiteFetch) ||
    websiteFetch.reason === "timeout"
  ) {
    if (!codes.includes("blocked_or_fetch_error")) {
      codes.push("blocked_or_fetch_error");
    }
  }
  return [...new Set(codes)];
}
