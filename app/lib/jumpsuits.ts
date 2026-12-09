/** Category slugs that sell as one-piece products (not scrub sets). */
export function isJumpsuitCategorySlug(slug: string | null | undefined): boolean {
  if (!slug) return false;
  const normalized = slug.trim().toLowerCase();
  return normalized === "jumpsuit" || normalized.endsWith("-jumpsuit");
}

/** Prisma filter for jumpsuit leaf categories (optionally under women/men). */
export function jumpsuitCategoryWhere(audienceSlug?: string) {
  return {
    AND: [
      {
        OR: [
          { slug: { equals: "jumpsuit", mode: "insensitive" as const } },
          { slug: { endsWith: "-jumpsuit", mode: "insensitive" as const } },
        ],
      },
      ...(audienceSlug ? [{ parent: { slug: audienceSlug } }] : []),
    ],
  };
}
