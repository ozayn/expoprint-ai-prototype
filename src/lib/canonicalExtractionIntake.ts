import type { LogoCandidate } from "@/lib/analyzeWebsiteResponse";
import type { DesignIntakeApiTypography } from "@/lib/designIntakeApiSchema";
import type { DesignIntakeExtractSuccess } from "@/lib/designIntakeApiSchema";
import {
  DEFAULT_EXTRACTED_USE_FOR_DESIGN,
  emptyExtracted,
  type ExtractedKey,
  type ExtractedRow,
  type ProductCategory,
} from "@/lib/designIntakeState";
import { sanitizeTypographySignals } from "@/lib/typographyFontCleanup";
import type { TypographySignals } from "@/lib/typographySignals";

export function joinFieldList(items: string[] | undefined, separator = ", "): string {
  if (!items?.length) return "";
  return items.map((s) => s.trim()).filter(Boolean).join(separator);
}

export function brandColorsText(colors: string[] | undefined): string {
  if (!colors?.length) return "";
  return colors
    .map((c) => {
      const t = c.trim();
      if (!t) return "";
      return t.startsWith("#") ? t : `#${t.replace(/^#/, "")}`;
    })
    .filter(Boolean)
    .join(" · ");
}

export function typographySignalsFromApiTypography(
  typography: DesignIntakeApiTypography,
): TypographySignals | null {
  const signals = sanitizeTypographySignals({
    fontFamilies: typography.fontFamilies ?? [],
    headingFontCandidates: typography.headingFontCandidates ?? [],
    bodyFontCandidates: typography.bodyFontCandidates ?? [],
    googleFontFamilies: typography.googleFontFamilies ?? [],
    styleGuess: typography.styleGuess ?? "unknown",
  });
  if (
    signals.fontFamilies.length === 0 &&
    signals.googleFontFamilies.length === 0
  ) {
    return null;
  }
  return signals;
}

const LOGO_SOURCE_ALLOWLIST = new Set([
  "icon",
  "apple-touch-icon",
  "og:image",
  "img-logo",
  "header-image",
  "unknown",
]);

/**
 * Sanitize logo candidate lists from analyze `websiteFetch` or integration `brand.logoCandidates`.
 */
export function normalizeLogoCandidateList(
  list: unknown,
  max = 6,
): LogoCandidate[] {
  if (!Array.isArray(list)) return [];
  const out: LogoCandidate[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const url = typeof o.url === "string" ? o.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const sourceRaw = typeof o.source === "string" ? o.source : "unknown";
    const source = (LOGO_SOURCE_ALLOWLIST.has(sourceRaw)
      ? sourceRaw
      : "unknown") as LogoCandidate["source"];
    const alt =
      typeof o.alt === "string" && o.alt.trim()
        ? o.alt.trim().slice(0, 120)
        : undefined;
    const width =
      typeof o.width === "number" && Number.isFinite(o.width) && o.width > 0
        ? Math.round(o.width)
        : undefined;
    const height =
      typeof o.height === "number" && Number.isFinite(o.height) && o.height > 0
        ? Math.round(o.height)
        : undefined;
    const score =
      typeof o.score === "number" && Number.isFinite(o.score)
        ? Math.round(o.score)
        : undefined;
    const transparencyRaw =
      typeof o.transparency === "string" ? o.transparency : "";
    const transparency =
      transparencyRaw === "likely_transparent" ||
      transparencyRaw === "likely_opaque" ||
      transparencyRaw === "unknown"
        ? transparencyRaw
        : undefined;
    const logoRoleRaw = typeof o.logoRole === "string" ? o.logoRole : "";
    const logoRole =
      logoRoleRaw === "wordmark" ||
      logoRoleRaw === "icon_mark" ||
      logoRoleRaw === "social_preview" ||
      logoRoleRaw === "marketing_image" ||
      logoRoleRaw === "fallback_icon" ||
      logoRoleRaw === "unknown"
        ? logoRoleRaw
        : undefined;
    const reason =
      typeof o.reason === "string" && o.reason.trim()
        ? o.reason.trim().slice(0, 160)
        : undefined;
    out.push({
      url,
      source,
      ...(alt ? { alt } : {}),
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      ...(score !== undefined ? { score } : {}),
      ...(transparency ? { transparency } : {}),
      ...(logoRole ? { logoRole } : {}),
      ...(reason ? { reason } : {}),
    });
    if (out.length >= max) break;
  }
  out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return out;
}

export function buildExtractedRowsFromIntegration(
  response: DesignIntakeExtractSuccess,
  category: ProductCategory,
): Record<ExtractedKey, ExtractedRow> {
  const rows = emptyExtracted();
  const contact = response.content.contact;
  const topLogo = response.brand.logoCandidates[0];

  const values: Partial<Record<ExtractedKey, string>> = {
    brandColors: brandColorsText(response.brand.colors),
    phone: contact.phone?.trim() ?? "",
    email: contact.email?.trim() ?? "",
    address: contact.address?.trim() ?? "",
    social: joinFieldList(contact.social, " · "),
    services: joinFieldList(response.content.services),
    products: joinFieldList(response.content.products),
    logo: topLogo
      ? [topLogo.alt?.trim(), topLogo.source].filter(Boolean).join(" — ") ||
        topLogo.url
      : "",
  };

  (Object.keys(values) as ExtractedKey[]).forEach((key) => {
    const value = values[key]?.trim() ?? "";
    const useDefault = DEFAULT_EXTRACTED_USE_FOR_DESIGN[key];
    const useForDesign =
      value.length > 0 &&
      (key !== "address" || category === "Trade show booth") &&
      useDefault;
    rows[key] = { value, useForDesign };
  });

  return rows;
}

export function productCategoryFromIntegration(
  response: DesignIntakeExtractSuccess,
  fallback: ProductCategory = "Outdoor tent",
): ProductCategory {
  const raw = response.designIntake.productCategory?.trim();
  return raw === "Trade show booth" ? "Trade show booth" : fallback;
}

export function patchExtractedRowsFromIntegration(
  extracted: Record<ExtractedKey, ExtractedRow>,
  response: DesignIntakeExtractSuccess,
  category: ProductCategory,
): Record<ExtractedKey, ExtractedRow> {
  const fromIntegration = buildExtractedRowsFromIntegration(response, category);
  const merged = { ...extracted };
  for (const key of Object.keys(fromIntegration) as ExtractedKey[]) {
    const integrationRow = fromIntegration[key];
    const current = merged[key];
    if (key === "brandColors" && integrationRow.value.trim()) {
      merged[key] = integrationRow;
      continue;
    }
    if (!current?.value?.trim() && integrationRow.value.trim()) {
      merged[key] = integrationRow;
    }
  }
  return merged;
}
