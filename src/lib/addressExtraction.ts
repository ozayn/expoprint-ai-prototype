/**
 * Shared address validation, parsing, and confidence scoring for the centralized
 * extraction pipeline (scrape, API response, eval review queues).
 */

export type AddressSource =
  | "json_ld"
  | "footer"
  | "contact_page"
  | "location_page"
  | "about_page"
  | "claude"
  | "merged";

export type AddressConfidence = "high" | "medium" | "low";

export type AddressMissingReason =
  | "no_address_visible"
  | "contact_form_only"
  | "no_contact_or_location_page_found"
  | "low_scrape_depth"
  | "blocked_or_fetch_error"
  | "address_noise_filtered";

export type ExtractedAddressCandidate = {
  address: string;
  source: AddressSource;
  confidence: AddressConfidence;
};

const SOCIAL_HOST_RE =
  /facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|tiktok\.com|pinterest\.com/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const URL_RE = /^https?:\/\//i;
const PHONE_LIKE_RE =
  /^\+?[\d\s().-]{10,}$/;
const COPYRIGHT_RE =
  /\b(copyright|©|all rights reserved|privacy policy|terms of (use|service)|cookie policy)\b/i;
const ADDRESS_NOISE_RE =
  /social handle graphic|uploaded assets|graphic provided|follow us|subscribe/i;
const DIMENSION_RE =
  /\b\d+(?:\.\d+)?\s*(?:x|×)\s*\d+(?:\.\d+)?\s*(?:ft|in|cm|mm|oz|lb|m)\b|\b\d+\s*(?:ft|oz|in|cm|mm)\b/i;
const GENERIC_COUNTRY_ONLY_RE =
  /^(united states|usa|u\.s\.a\.?|us)$/i;
const STATE_ONLY_RE = /^[A-Z]{2}$/;
const ZIP_ONLY_RE = /^\d{5}(?:-\d{4})?$/;

const US_STREET_RE =
  /\b\d{1,6}\s+[\w.'#-]+(?:\s+[\w.'#-]+){0,4}\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Ct|Court|Pl|Place|Pkwy|Parkway|Hwy|Highway)\b\.?/i;
const US_CITY_STATE_ZIP_RE =
  /[A-Za-z][A-Za-z .'-]{1,40},\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?/;
const PO_BOX_RE = /\bP\.?\s*O\.?\s*Box\s+#?\d+\b/i;
const SUITE_RE =
  /\b(?:Suite|Ste|Unit|Apt|Apartment|Floor|Fl|Rm|Room)\b\.?\s*[#\w-]+/i;
const STREET_SUFFIX_RE =
  /\b(street|st\.?|avenue|ave\.?|road|rd\.?|blvd|boulevard|suite|ste\.?|drive|dr\.?|lane|ln\.?|way|parkway|pkwy)\b/i;
const STATE_ZIP_RE = /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;
const LOCATION_CONTEXT_RE =
  /\b(visit us|find us|our office|headquarters|hq|location|locations|address|mailing address|corporate office|showroom|store hours)\b/i;

const ADDRESS_SOURCE_RANK: Record<AddressSource, number> = {
  json_ld: 6,
  location_page: 5,
  contact_page: 4,
  footer: 3,
  about_page: 2,
  claude: 1,
  merged: 0,
};

const CONFIDENCE_RANK: Record<AddressConfidence, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

export function normalizeAddressDisplay(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s+·\s+/g, ", ")
    .trim();
}

export function isRejectedAddressNoise(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 8) return true;
  const lower = trimmed.toLowerCase();

  if (URL_RE.test(trimmed) || SOCIAL_HOST_RE.test(lower)) return true;
  if (EMAIL_RE.test(trimmed)) return true;
  if (PHONE_LIKE_RE.test(trimmed.replace(/ext\.?/i, ""))) return true;
  if (COPYRIGHT_RE.test(lower)) return true;
  if (ADDRESS_NOISE_RE.test(lower)) return true;
  if (DIMENSION_RE.test(trimmed)) return true;
  if (GENERIC_COUNTRY_ONLY_RE.test(trimmed)) return true;
  if (STATE_ONLY_RE.test(trimmed)) return true;
  if (ZIP_ONLY_RE.test(trimmed)) return true;
  if (/^www\./i.test(trimmed) || /\.(com|io|org|net)\b/i.test(trimmed) && !STREET_SUFFIX_RE.test(trimmed)) {
    return true;
  }

  return false;
}

export function scoreAddressConfidence(
  address: string,
  source: AddressSource,
): AddressConfidence {
  const text = normalizeAddressDisplay(address);
  const hasStreetNumber = /\b\d{1,6}\s+\w/.test(text);
  const hasStreetSuffix = STREET_SUFFIX_RE.test(text) || US_STREET_RE.test(text);
  const hasCityStateZip = US_CITY_STATE_ZIP_RE.test(text) || STATE_ZIP_RE.test(text);
  const hasPoBox = PO_BOX_RE.test(text);

  if (source === "json_ld" && (hasStreetSuffix || hasPoBox) && hasCityStateZip) {
    return "high";
  }
  if ((hasStreetNumber && hasStreetSuffix && hasCityStateZip) || (hasPoBox && hasCityStateZip)) {
    return "high";
  }
  if (hasStreetSuffix && hasCityStateZip) return "high";
  if (hasCityStateZip && (source === "json_ld" || source === "contact_page" || source === "location_page")) {
    return "medium";
  }
  if (hasCityStateZip || (hasStreetSuffix && LOCATION_CONTEXT_RE.test(text))) {
    return "medium";
  }
  if (hasStreetSuffix || hasPoBox) return "medium";
  return "low";
}

export function isLegacyCountableAddress(text: string): boolean {
  const trimmed = normalizeAddressDisplay(text);
  if (!trimmed || trimmed.length < 8) return false;
  return !isRejectedAddressNoise(trimmed);
}

export function isPlausiblePhysicalAddress(
  text: string,
  options?: { allowCityStateOnly?: boolean; source?: AddressSource },
): boolean {
  const trimmed = normalizeAddressDisplay(text);
  if (!trimmed || isRejectedAddressNoise(trimmed)) return false;

  const hasStreetNumber = /\b\d{1,6}\s+\w/.test(trimmed);
  const hasStreetSuffix = STREET_SUFFIX_RE.test(trimmed) || US_STREET_RE.test(trimmed);
  const hasCityStateZip = US_CITY_STATE_ZIP_RE.test(trimmed) || STATE_ZIP_RE.test(trimmed);
  const hasPoBox = PO_BOX_RE.test(trimmed);

  if (hasPoBox && (hasCityStateZip || trimmed.length >= 18)) return true;
  if (hasStreetNumber && hasStreetSuffix) return true;
  if (hasStreetSuffix && hasCityStateZip) return true;
  if (hasCityStateZip && trimmed.length >= 14) return true;

  const allowCityState =
    options?.allowCityStateOnly ||
    options?.source === "json_ld" ||
    options?.source === "contact_page" ||
    options?.source === "location_page";
  if (allowCityState && hasCityStateZip && !hasStreetNumber) return true;

  return trimmed.length >= 20 && /\d/.test(trimmed) && STREET_SUFFIX_RE.test(trimmed);
}

export function formatPostalAddressFromSchema(
  addr: Record<string, unknown>,
): string | null {
  const street = [
    typeof addr.streetAddress === "string" ? addr.streetAddress.trim() : "",
    typeof addr.postOfficeBoxNumber === "string"
      ? `PO Box ${addr.postOfficeBoxNumber.trim()}`
      : "",
  ]
    .filter(Boolean)
    .join(", ");

  const parts = [
    street,
    typeof addr.addressLocality === "string" ? addr.addressLocality.trim() : "",
    typeof addr.addressRegion === "string" ? addr.addressRegion.trim() : "",
    typeof addr.postalCode === "string" ? addr.postalCode.trim() : "",
    typeof addr.addressCountry === "string" ? addr.addressCountry.trim() : "",
  ].filter(Boolean);

  if (parts.length < 2) return null;
  const joined = normalizeAddressDisplay(parts.join(", "));
  if (joined.length < 12 || joined.length > 240) return null;
  if (isRejectedAddressNoise(joined)) return null;
  return joined;
}

export function pageTypeToAddressSource(
  pageType?: string,
  urlPath?: string,
): AddressSource {
  const path = (urlPath ?? "").toLowerCase();
  if (/locations?|find-us|our-stores|store-locator/.test(path)) return "location_page";
  if (pageType === "contact") return "contact_page";
  if (pageType === "about") return "about_page";
  if (/locations?/.test(path)) return "location_page";
  return "footer";
}

function pushCandidate(
  out: ExtractedAddressCandidate[],
  seen: Set<string>,
  raw: string,
  source: AddressSource,
): void {
  const address = normalizeAddressDisplay(raw);
  if (!address) return;
  const key = address.toLowerCase();
  if (seen.has(key)) return;
  if (!isPlausiblePhysicalAddress(address, { source })) return;
  seen.add(key);
  out.push({
    address,
    source,
    confidence: scoreAddressConfidence(address, source),
  });
}

function linesFromText(text: string): string[] {
  return text
    .split(/\n+|(?:\s{2,})|(?:\s*·\s*)|(?:\s*\|\s*)/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 8);
}

function joinAdjacentAddressLines(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const next = lines[i + 1] ?? "";
    const hasStreet = US_STREET_RE.test(line) || STREET_SUFFIX_RE.test(line) || PO_BOX_RE.test(line);
    const nextHasCityZip = US_CITY_STATE_ZIP_RE.test(next) || STATE_ZIP_RE.test(next);
    if (hasStreet && nextHasCityZip) {
      out.push(normalizeAddressDisplay(`${line}, ${next}`));
      i += 1;
      continue;
    }
    out.push(line);
  }
  return out;
}

export function detectUsAddressesInText(
  text: string,
  source: AddressSource,
  options?: { hasLocationContext?: boolean },
): ExtractedAddressCandidate[] {
  const out: ExtractedAddressCandidate[] = [];
  const seen = new Set<string>();
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return out;

  const lines = joinAdjacentAddressLines(linesFromText(normalized));

  for (const line of lines) {
    if (isRejectedAddressNoise(line)) continue;

    const hasLocationContext =
      options?.hasLocationContext || LOCATION_CONTEXT_RE.test(normalized);

    const matches = [
      line.match(
        new RegExp(
          `${US_STREET_RE.source}(?:,\\s*${SUITE_RE.source})?(?:,\\s*${US_CITY_STATE_ZIP_RE.source})?`,
          "i",
        ),
      ),
      line.match(
        new RegExp(`${PO_BOX_RE.source}(?:,\\s*${US_CITY_STATE_ZIP_RE.source})?`, "i"),
      ),
      hasLocationContext ? line.match(US_CITY_STATE_ZIP_RE) : null,
      line.match(
        new RegExp(
          `${US_STREET_RE.source}.*?${US_CITY_STATE_ZIP_RE.source}`,
          "i",
        ),
      ),
    ].filter(Boolean) as RegExpMatchArray[];

    if (matches.length > 0) {
      for (const match of matches) {
        pushCandidate(out, seen, match[0] ?? line, source);
      }
      continue;
    }

    if (
      (US_STREET_RE.test(line) || PO_BOX_RE.test(line) || SUITE_RE.test(line)) &&
      (STATE_ZIP_RE.test(line) || line.length >= 20)
    ) {
      pushCandidate(out, seen, line, source);
    }
  }

  return out;
}

export function visitJsonLdForAddresses(
  node: unknown,
  collector: ExtractedAddressCandidate[],
  seen: Set<string>,
): void {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const item of node) visitJsonLdForAddresses(item, collector, seen);
    return;
  }
  if (typeof node !== "object") return;

  const o = node as Record<string, unknown>;
  const typeRaw = o["@type"];
  const types: string[] = [];
  if (typeof typeRaw === "string") types.push(typeRaw);
  if (Array.isArray(typeRaw)) {
    for (const t of typeRaw) {
      if (typeof t === "string") types.push(t);
    }
  }

  const isPostalAddress = types.some((t) => /PostalAddress/i.test(t));
  if (isPostalAddress) {
    const formatted = formatPostalAddressFromSchema(o);
    if (formatted) pushCandidate(collector, seen, formatted, "json_ld");
  }

  if (typeof o.address === "string") {
    pushCandidate(collector, seen, o.address, "json_ld");
  } else if (o.address && typeof o.address === "object" && !Array.isArray(o.address)) {
    const formatted = formatPostalAddressFromSchema(o.address as Record<string, unknown>);
    if (formatted) pushCandidate(collector, seen, formatted, "json_ld");
  } else if (Array.isArray(o.address)) {
    for (const item of o.address) {
      if (typeof item === "string") pushCandidate(collector, seen, item, "json_ld");
      else if (item && typeof item === "object") {
        const formatted = formatPostalAddressFromSchema(item as Record<string, unknown>);
        if (formatted) pushCandidate(collector, seen, formatted, "json_ld");
      }
    }
  }

  const contactPoint = o.contactPoint;
  if (contactPoint) {
    const points = Array.isArray(contactPoint) ? contactPoint : [contactPoint];
    for (const cp of points) {
      if (!cp || typeof cp !== "object") continue;
      const c = cp as Record<string, unknown>;
      if (typeof c.address === "string") {
        pushCandidate(collector, seen, c.address, "json_ld");
      } else if (c.address && typeof c.address === "object") {
        const formatted = formatPostalAddressFromSchema(c.address as Record<string, unknown>);
        if (formatted) pushCandidate(collector, seen, formatted, "json_ld");
      }
      const direct = formatPostalAddressFromSchema(c);
      if (direct) pushCandidate(collector, seen, direct, "json_ld");
    }
  }

  const directPostal = formatPostalAddressFromSchema(o);
  if (
    directPostal &&
    types.some((t) =>
      /Organization|LocalBusiness|Store|Corporation|Place|ProfessionalService/i.test(t),
    )
  ) {
    pushCandidate(collector, seen, directPostal, "json_ld");
  }

  for (const v of Object.values(o)) {
    visitJsonLdForAddresses(v, collector, seen);
  }
}

export function pickBestAddressCandidate(
  candidates: ExtractedAddressCandidate[],
): ExtractedAddressCandidate | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => {
    const conf = CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence];
    if (conf !== 0) return conf;
    return ADDRESS_SOURCE_RANK[b.source] - ADDRESS_SOURCE_RANK[a.source];
  });
  return sorted[0] ?? null;
}

export function mergeAddressCandidates(
  ...lists: ExtractedAddressCandidate[][]
): ExtractedAddressCandidate[] {
  const seen = new Set<string>();
  const out: ExtractedAddressCandidate[] = [];
  for (const list of lists) {
    for (const candidate of list) {
      const key = candidate.address.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(candidate);
    }
  }
  return out;
}

export function dedupeAddressStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = normalizeAddressDisplay(v);
    if (!t || !isPlausiblePhysicalAddress(t)) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

export type ResolveContactAddressInput = {
  claudeAddress?: string;
  scrapedCandidates?: ExtractedAddressCandidate[];
  pagesInspected?: number;
  scrapeDepthDiagnostics?: string[];
  websiteFetchStatus?: string;
  websiteFetchReason?: string;
  hadAddressNoiseFiltered?: boolean;
  hadContactFormOnly?: boolean;
};

export type ResolvedContactAddress = {
  address: string;
  source?: AddressSource;
  confidence?: AddressConfidence;
  missingReasons: AddressMissingReason[];
  allCandidates: ExtractedAddressCandidate[];
};

export function resolveContactAddress(
  input: ResolveContactAddressInput,
): ResolvedContactAddress {
  const candidates = mergeAddressCandidates(input.scrapedCandidates ?? []);
  const claude = normalizeAddressDisplay(input.claudeAddress ?? "");

  if (claude && isPlausiblePhysicalAddress(claude, { source: "claude" })) {
    return {
      address: claude,
      source: "claude",
      confidence: scoreAddressConfidence(claude, "claude"),
      missingReasons: [],
      allCandidates: candidates,
    };
  }

  const best = pickBestAddressCandidate(candidates);
  if (best) {
    const source: AddressSource =
      claude && !isPlausiblePhysicalAddress(claude) ? "merged" : best.source;
    return {
      address: best.address,
      source,
      confidence: best.confidence,
      missingReasons: [],
      allCandidates: candidates,
    };
  }

  const missingReasons = computeAddressMissingReasons({
    pagesInspected: input.pagesInspected,
    scrapeDepthDiagnostics: input.scrapeDepthDiagnostics,
    websiteFetchStatus: input.websiteFetchStatus,
    websiteFetchReason: input.websiteFetchReason,
    hadAddressNoiseFiltered: input.hadAddressNoiseFiltered,
    hadContactFormOnly: input.hadContactFormOnly,
  });

  return {
    address: "",
    missingReasons,
    allCandidates: candidates,
  };
}

export function computeAddressMissingReasons(params: {
  pagesInspected?: number;
  scrapeDepthDiagnostics?: string[];
  websiteFetchStatus?: string;
  websiteFetchReason?: string;
  hadAddressNoiseFiltered?: boolean;
  hadContactFormOnly?: boolean;
}): AddressMissingReason[] {
  const codes: AddressMissingReason[] = [];
  const diagnostics = params.scrapeDepthDiagnostics ?? [];
  const status = params.websiteFetchStatus ?? "";

  if (status === "failed" || status === "blocked" || diagnostics.includes("timeout")) {
    codes.push("blocked_or_fetch_error");
  }
  if (
    (params.pagesInspected ?? 0) <= 1 ||
    diagnostics.includes("scrape_depth_low")
  ) {
    codes.push("low_scrape_depth");
  }
  if (diagnostics.includes("no_contact_pages_found")) {
    codes.push("no_contact_or_location_page_found");
  }
  if (params.hadContactFormOnly) {
    codes.push("contact_form_only");
  }
  if (params.hadAddressNoiseFiltered) {
    codes.push("address_noise_filtered");
  }
  if (!codes.includes("no_address_visible")) {
    codes.push("no_address_visible");
  }
  return [...new Set(codes)];
}

export function addressMissingReasonLabel(code: AddressMissingReason): string {
  switch (code) {
    case "no_address_visible":
      return "No usable address visible in scraped pages";
    case "contact_form_only":
      return "Contact form only — no published street address";
    case "no_contact_or_location_page_found":
      return "No contact or location page found during scrape";
    case "low_scrape_depth":
      return "Low scrape depth — address may live on unvisited pages";
    case "blocked_or_fetch_error":
      return "Blocked or fetch error — address not retrieved";
    case "address_noise_filtered":
      return "Candidate text filtered as non-address noise";
  }
}
