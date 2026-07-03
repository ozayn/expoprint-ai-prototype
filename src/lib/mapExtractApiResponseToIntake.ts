import type { DesignIntakeExtractSuccess } from "@/lib/designIntakeApiSchema";
import {
  buildExtractedRowsFromIntegration,
  typographySignalsFromApiTypography,
} from "@/lib/canonicalExtractionIntake";
import {
  BOOTH_COMPONENTS,
  computeDesignBriefText,
  OUTDOOR_COMPONENTS,
  type BoothComponent,
  type DesignIntakeState,
  type OutdoorComponent,
  type ProductCategory,
  type StylePreference,
} from "@/lib/designIntakeState";
import { normalizeDomainForComparison } from "@/lib/analyzeWebsiteDomain";

export type ExtractApiFormContext = {
  websiteUrl: string;
  productCategory: ProductCategory;
  components: string[];
  stylePreference: StylePreference;
  customerInstructions: string;
};

export type MapExtractApiOptions = {
  /** Preview-only logo selection; defaults to the top-ranked candidate. */
  selectedLogoUrl?: string;
};

function extractionSourceFromMetadata(
  source: DesignIntakeExtractSuccess["metadata"]["source"],
): DesignIntakeState["extractionSource"] {
  switch (source) {
    case "scraper_plus_claude":
      return "claude";
    case "scraper_only":
      return "scraper_only";
    case "scraper_plus_mock":
      return "mock_fallback";
    default:
      return "scraper_only";
  }
}

function buildComponentFlags(
  category: ProductCategory,
  selected: string[],
): Pick<DesignIntakeState, "componentsOutdoor" | "componentsBooth"> {
  const outdoor = Object.fromEntries(
    OUTDOOR_COMPONENTS.map((name) => [name, selected.includes(name)]),
  ) as Record<OutdoorComponent, boolean>;
  const booth = Object.fromEntries(
    BOOTH_COMPONENTS.map((name) => [name, selected.includes(name)]),
  ) as Record<BoothComponent, boolean>;

  if (category === "Outdoor tent") {
    if (!OUTDOOR_COMPONENTS.some((c) => outdoor[c])) {
      outdoor["Canopy tent"] = true;
    }
    return { componentsOutdoor: outdoor, componentsBooth: booth };
  }

  if (!BOOTH_COMPONENTS.some((c) => booth[c])) {
    booth.Backdrop = true;
  }
  return { componentsOutdoor: outdoor, componentsBooth: booth };
}

function resolveStylePreference(
  response: DesignIntakeExtractSuccess,
  form: ExtractApiFormContext,
): StylePreference {
  const raw =
    response.designIntake.stylePreference?.trim() || form.stylePreference;
  const allowed: StylePreference[] = [
    "Modern",
    "Conservative",
    "Traditional",
    "Playful",
  ];
  return allowed.includes(raw as StylePreference)
    ? (raw as StylePreference)
    : form.stylePreference;
}

function resolveProductCategory(
  response: DesignIntakeExtractSuccess,
  form: ExtractApiFormContext,
): ProductCategory {
  const raw =
    response.designIntake.productCategory?.trim() || form.productCategory;
  return raw === "Trade show booth" ? "Trade show booth" : "Outdoor tent";
}

function resolveComponents(
  response: DesignIntakeExtractSuccess,
  form: ExtractApiFormContext,
): string[] {
  const fromApi = response.designIntake.components?.filter(Boolean) ?? [];
  if (fromApi.length > 0) return fromApi;
  return form.components.length > 0 ? form.components : ["Canopy tent"];
}

/**
 * Map a successful `POST /api/design-intake/extract` payload into `DesignIntakeState`
 * for canvas preview — shares extracted-row mapping with the analyze-website adapter.
 */
export function mapExtractApiResponseToIntake(
  response: DesignIntakeExtractSuccess,
  form: ExtractApiFormContext,
  options: MapExtractApiOptions = {},
): DesignIntakeState {
  const category = resolveProductCategory(response, form);
  const components = resolveComponents(response, form);
  const style = resolveStylePreference(response, form);
  const logoCandidates = response.brand.logoCandidates ?? [];
  const selectedLogoCandidateUrl = options.selectedLogoUrl?.trim() ?? "";

  const websiteUrl =
    response.business.website?.trim() ||
    response.business.canonicalUrl?.trim() ||
    form.websiteUrl.trim();

  const base: DesignIntakeState = {
    websiteUrl,
    businessName: response.business.name?.trim() || "",
    category,
    style,
    instructions: form.customerInstructions.trim(),
    ...buildComponentFlags(category, components),
    extracted: buildExtractedRowsFromIntegration(response, category),
    showExtracted: true,
    extractionSource: extractionSourceFromMetadata(response.metadata.source),
    logoCandidates,
    selectedLogoCandidateUrl,
    typographySignals: typographySignalsFromApiTypography(response.brand.typography),
    designBrief: "",
    lastAnalyzedWebsiteUrl:
      response.business.canonicalUrl?.trim() ||
      response.business.website?.trim() ||
      websiteUrl,
    lastAnalyzedDomain:
      response.business.domain?.trim() ||
      normalizeDomainForComparison(websiteUrl) ||
      "",
  };

  return { ...base, designBrief: computeDesignBriefText(base) };
}
