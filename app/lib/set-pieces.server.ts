import type { Prisma, PrismaClient } from "@prisma/client";

/** Scrub tops/pants belong to a set and are only sold through it. */
export const notSetPieceWhere = {
  bundleItems: { none: {} },
} satisfies Prisma.ProductWhereInput;

export const parentSetSelect = {
  bundleItems: {
    take: 1,
    orderBy: { sortOrder: "asc" },
    select: { bundle: { select: { slug: true, name: true } } },
  },
} satisfies Prisma.ProductSelect;

export function parentSetOf(product: {
  bundleItems?: Array<{ bundle: { slug: string; name: string } }>;
}) {
  return product.bundleItems?.[0]?.bundle ?? null;
}

export async function findParentSet(db: PrismaClient, productId: string) {
  const link = await db.bundleProduct.findFirst({
    where: { productId },
    orderBy: { sortOrder: "asc" },
    select: { bundle: { select: { slug: true, name: true } } },
  });
  return link?.bundle ?? null;
}
