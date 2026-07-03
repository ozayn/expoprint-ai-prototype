import { load, type CheerioAPI } from "cheerio";
import {
  dedupeAddressStrings,
  detectUsAddressesInText,
  mergeAddressCandidates,
  pageTypeToAddressSource,
  type ExtractedAddressCandidate,
  visitJsonLdForAddresses,
} from "@/lib/addressExtraction";
import {
  dedupeEmails,
  dedupePhones,
  normalizeEmail,
  normalizePhoneDisplay,
} from "@/lib/contactFieldNormalize";

export type ScrapedStructuredContact = {
  emails: string[];
  phones: string[];
  addresses: string[];
  addressCandidates: ExtractedAddressCandidate[];
  footerTextSample: string;
};

const JSON_LD_BUSINESS_TYPE_RE =
  /Organization|LocalBusiness|Store|Corporation|ProfessionalService|MedicalBusiness|FinancialService|EducationalOrganization|SportsOrganization|GovernmentOrganization/i;

const FOOTER_TEXT_CAP = 2_000;
const LOCATION_CONTEXT_RE =
  /\b(visit us|find us|our office|headquarters|hq|location|locations|address|mailing address|corporate office|showroom|store hours)\b/i;
const CONTACT_FORM_RE =
  /\b(contact form|send us a message|get in touch|request a quote|schedule a call)\b/i;

function pushEmail(collector: string[], raw: unknown): void {
  if (typeof raw !== "string") return;
  const n = normalizeEmail(raw);
  if (n) collector.push(n);
}

function pushPhone(collector: string[], raw: unknown): void {
  if (typeof raw !== "string") return;
  const n = normalizePhoneDisplay(raw);
  if (n && phoneDigitsOk(n)) collector.push(n);
}

function phoneDigitsOk(display: string): boolean {
  const digits = display.replace(/\D/g, "");
  return digits.length >= 7;
}

function visitJsonLdContact(
  node: unknown,
  collector: ScrapedStructuredContact,
  addressSeen: Set<string>,
): void {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const item of node) visitJsonLdContact(item, collector, addressSeen);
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
  const isBusiness =
    types.some((t) => JSON_LD_BUSINESS_TYPE_RE.test(t)) ||
    "email" in o ||
    "telephone" in o ||
    "address" in o ||
    "contactPoint" in o;

  if (isBusiness) {
    pushEmail(collector.emails, o.email);
    pushPhone(collector.phones, o.telephone);
    const contactPoint = o.contactPoint;
    if (contactPoint) {
      const points = Array.isArray(contactPoint) ? contactPoint : [contactPoint];
      for (const cp of points) {
        if (!cp || typeof cp !== "object") continue;
        const c = cp as Record<string, unknown>;
        pushEmail(collector.emails, c.email);
        pushPhone(collector.phones, c.telephone);
      }
    }
  }

  for (const v of Object.values(o)) {
    visitJsonLdContact(v, collector, addressSeen);
  }
}

export function extractFooterTextSample($: CheerioAPI): string {
  const parts: string[] = [];
  $("footer, [role='contentinfo'], [role=\"contentinfo\"], #footer, .site-footer, .footer, .page-footer")
    .each((_, el) => {
      const t = $(el).text().replace(/\s+/g, " ").trim();
      if (t.length >= 20) parts.push(t);
    });
  const merged = parts.join(" · ").trim();
  return merged.slice(0, FOOTER_TEXT_CAP);
}

export type ExtractStructuredContactOptions = {
  pageType?: string;
  urlPath?: string;
  visibleTextSample?: string;
};

export function extractStructuredContactFromHtml(
  html: string,
  options: ExtractStructuredContactOptions = {},
): ScrapedStructuredContact {
  const $ = load(html);
  const footerTextSample = extractFooterTextSample($);
  const collector: ScrapedStructuredContact = {
    emails: [],
    phones: [],
    addresses: [],
    addressCandidates: [],
    footerTextSample,
  };
  const addressSeen = new Set<string>();

  $("script[type='application/ld+json'], script[type=\"application/ld+json\"]").each(
    (_, el) => {
      const raw = $(el).html()?.trim();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        visitJsonLdContact(parsed, collector, addressSeen);
        visitJsonLdForAddresses(parsed, collector.addressCandidates, addressSeen);
      } catch {
        /* ignore invalid JSON-LD */
      }
    },
  );

  const textSource = pageTypeToAddressSource(options.pageType, options.urlPath);
  const hasLocationContext =
    textSource === "contact_page" ||
    textSource === "location_page" ||
    textSource === "about_page" ||
    LOCATION_CONTEXT_RE.test(footerTextSample) ||
    LOCATION_CONTEXT_RE.test(options.visibleTextSample ?? "");

  if (footerTextSample.trim()) {
    for (const candidate of detectUsAddressesInText(footerTextSample, "footer", {
      hasLocationContext: true,
    })) {
      const key = candidate.address.toLowerCase();
      if (!addressSeen.has(key)) {
        addressSeen.add(key);
        collector.addressCandidates.push(candidate);
      }
    }
  }

  if (options.visibleTextSample?.trim()) {
    for (const candidate of detectUsAddressesInText(
      options.visibleTextSample,
      textSource,
      { hasLocationContext },
    )) {
      const key = candidate.address.toLowerCase();
      if (!addressSeen.has(key)) {
        addressSeen.add(key);
        collector.addressCandidates.push(candidate);
      }
    }
  }

  collector.emails = dedupeEmails(collector.emails).slice(0, 16);
  collector.phones = dedupePhones(collector.phones).slice(0, 16);
  collector.addresses = dedupeAddressStrings(
    collector.addressCandidates.map((c) => c.address),
  ).slice(0, 8);

  return collector;
}

export function pageLooksContactFormOnly(text: string): boolean {
  const sample = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (!sample) return false;
  return CONTACT_FORM_RE.test(sample) && !LOCATION_CONTEXT_RE.test(sample);
}

export function mergeStructuredContacts(
  pages: ScrapedStructuredContact[],
): ScrapedStructuredContact {
  const emails: string[] = [];
  const phones: string[] = [];
  const addressCandidates: ExtractedAddressCandidate[] = [];
  const footerParts: string[] = [];

  for (const p of pages) {
    emails.push(...p.emails);
    phones.push(...p.phones);
    addressCandidates.push(...p.addressCandidates);
    if (p.footerTextSample.trim()) footerParts.push(p.footerTextSample.trim());
  }

  const mergedCandidates = mergeAddressCandidates(addressCandidates);
  return {
    emails: dedupeEmails(emails).slice(0, 16),
    phones: dedupePhones(phones).slice(0, 16),
    addresses: dedupeAddressStrings(mergedCandidates.map((c) => c.address)).slice(
      0,
      8,
    ),
    addressCandidates: mergedCandidates.slice(0, 12),
    footerTextSample: footerParts.join(" · ").slice(0, FOOTER_TEXT_CAP),
  };
}
