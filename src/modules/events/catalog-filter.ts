import { CATEGORIES, type CategorySlug } from "@/lib/categories";
import type { NormalizedEvent } from "./utils/normalizer";

const musicLabels = new Set(["musica", "concierto", "conciertos", "music"]);

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-MX").trim();
}

export function readCatalogParam(value: string | string[] | undefined, max = 120) {
  return (Array.isArray(value) ? value[0] ?? "" : value ?? "").trim().slice(0, max);
}

export function catalogCategory(value: string) {
  const normalized = fold(value);
  const slug = musicLabels.has(normalized) ? "conciertos" : normalized;
  return CATEGORIES.find(category => category.slug === slug);
}

export function matchesCatalog(event: NormalizedEvent, category: CategorySlug | undefined, query: string) {
  const terms = [event.category, ...event.tags].filter((value): value is string => typeof value === "string");
  if (category && !terms.some(term => catalogCategory(term)?.slug === category)) return false;
  if (!query) return true;
  const categoryNames = terms.map(term => catalogCategory(term)?.label ?? "");
  const text = fold([event.name, event.description, event.location, ...terms, ...categoryNames].join(" "));
  return fold(query).split(/\s+/).every(word => text.includes(word));
}

export function catalogHref(category?: CategorySlug, query?: string) {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (query) params.set("search", query);
  return params.size ? "/events?" + params.toString() : "/events";
}
