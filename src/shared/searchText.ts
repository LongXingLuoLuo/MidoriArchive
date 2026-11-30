export function normalizeSearchText(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  for (const part of parts) {
    const normalized = part?.trim().replace(/\s+/gu, " ").toLowerCase();
    if (normalized) seen.add(normalized);
  }
  return [...seen].join(" ");
}

export function buildWorkSearchText(input: { title: string; aliases: string[] }): string {
  return normalizeSearchText([input.title, ...input.aliases]);
}

export function buildStreamSearchText(input: {
  title: string; workTitles?: string[]; workAliases?: string[];
  tagNames?: string[]; segmentTitles?: string[]; categoryNames?: string[];
}): string {
  return normalizeSearchText([input.title, ...(input.workTitles ?? []), ...(input.workAliases ?? []),
    ...(input.tagNames ?? []), ...(input.segmentTitles ?? []), ...(input.categoryNames ?? [])]);
}

export function buildSlugBase(candidates: Array<string | null | undefined>, fallbackPrefix: string): string {
  for (const value of candidates) {
    const slug = (value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (slug.length >= 2) return slug;
  }
  return `${fallbackPrefix}-${crypto.randomUUID().slice(0, 8)}`;
}
