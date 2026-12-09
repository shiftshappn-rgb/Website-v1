import type { PackStatus, Prisma } from "@prisma/client";
import { db, isHttpDbAdapter, runWithDbTransaction } from "~/db.server";
import { allocatePrices } from "~/lib/sets";

type DbWriter = Prisma.TransactionClient;

type PackWriteData = {
  name: string;
  slug: string;
  description: string | null;
  discountType: "fixed" | "percent";
  discountValue: number;
  status: PackStatus;
};

export type PackCatalogProduct = {
  id: string;
  name: string;
  basePrice: number;
  status: string;
};

export type PackCatalogSet = {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  topName: string;
  pantsName: string;
};

export type PackItemEntry =
  | { kind: "product"; productId: string; isPrimary: boolean }
  | { kind: "set"; bundleId: string; isPrimary: boolean };

export type ResolvedPackProduct = {
  productId: string;
  name: string;
  basePrice: number;
  isPrimary: boolean;
  sortOrder: number;
  setBundleId?: string;
  setName?: string;
};

const productSelect = {
  id: true,
  name: true,
  basePrice: true,
  status: true,
} as const;

type PackItemWithRelations = {
  isPrimary: boolean;
  sortOrder: number;
  product: {
    id: string;
    name: string;
    basePrice: { toString(): string } | number;
    status: string;
  } | null;
  bundle: {
    id?: string;
    name?: string;
    products: Array<{
      role: string;
      sortOrder: number;
      product: {
        id: string;
        name: string;
        basePrice: { toString(): string } | number;
        status: string;
      };
    }>;
  } | null;
};

/** Expand pack items to priced product rows (sets become top + pants). */
export function resolvePackProducts(items: PackItemWithRelations[]): ResolvedPackProduct[] {
  const ordered = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const resolved: ResolvedPackProduct[] = [];

  for (const item of ordered) {
    if (item.product) {
      resolved.push({
        productId: item.product.id,
        name: item.product.name,
        basePrice: Number(item.product.basePrice),
        isPrimary: item.isPrimary,
        sortOrder: item.sortOrder,
      });
      continue;
    }

    if (!item.bundle) continue;

    const pieces = [...item.bundle.products].sort((a, b) => {
      if (a.role === "top" && b.role !== "top") return -1;
      if (b.role === "top" && a.role !== "top") return 1;
      return a.sortOrder - b.sortOrder;
    });

    pieces.forEach((piece, index) => {
      resolved.push({
        productId: piece.product.id,
        name: piece.product.name,
        basePrice: Number(piece.product.basePrice),
        isPrimary: item.isPrimary && index === 0,
        sortOrder: item.sortOrder,
        setBundleId: item.bundle?.id,
        setName: item.bundle?.name,
      });
    });
  }

  if (resolved.length === 0) return [];

  const hasPrimary = resolved.some((item) => item.isPrimary);
  if (!hasPrimary && resolved[0]) {
    resolved[0] = { ...resolved[0], isPrimary: true };
  }

  return resolved;
}

/** Admin form line items: one row per pack unit (set or product). */
export function resolvePackItemEntries(items: PackItemWithRelations[]): PackItemEntry[] {
  const entries: PackItemEntry[] = [];
  for (const item of [...items].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (item.bundle?.id) {
      entries.push({
        kind: "set",
        bundleId: item.bundle.id,
        isPrimary: item.isPrimary,
      });
      continue;
    }
    if (item.product) {
      entries.push({
        kind: "product",
        productId: item.product.id,
        isPrimary: item.isPrimary,
      });
    }
  }
  return entries;
}

export function packPricing(
  products: Array<{ basePrice: number }>,
  discountType: "fixed" | "percent",
  discountValue: number
) {
  const parts = products.map((product) => product.basePrice);
  const sum = parts.reduce((total, price) => total + price, 0);
  const priced = allocatePrices(parts, discountType, discountValue);
  return {
    sum,
    sellPrice: priced.total,
    shares: priced.shares,
  };
}

export async function listCatalogProductsForPacks(opts?: {
  /** Keep these on the list even if they are scrub tops/pants (legacy pack lines). */
  includeProductIds?: string[];
}): Promise<PackCatalogProduct[]> {
  const includeProductIds = [...new Set((opts?.includeProductIds ?? []).filter(Boolean))];
  // Scrub tops/pants belong in sets — keep this list for accessories, underscrubs, etc.
  const products = await db.product.findMany({
    where: {
      status: { in: ["active", "draft"] },
      OR: [
        ...(includeProductIds.length > 0 ? [{ id: { in: includeProductIds } }] : []),
        {
          NOT: {
            OR: [
              { category: { slug: { endsWith: "-tops" } } },
              { category: { slug: { endsWith: "-pants" } } },
            ],
          },
        },
      ],
    },
    orderBy: { name: "asc" },
    select: productSelect,
  });
  return products.map((product) => ({
    id: product.id,
    name: product.name,
    basePrice: Number(product.basePrice),
    status: product.status,
  }));
}

export async function listCatalogSetsForPacks(opts?: {
  /** Keep these on the list even if top/pants are archived (legacy pack lines). */
  includeBundleIds?: string[];
}): Promise<PackCatalogSet[]> {
  const includeBundleIds = [...new Set((opts?.includeBundleIds ?? []).filter(Boolean))];
  const bundles = await db.bundle.findMany({
    orderBy: { name: "asc" },
    include: {
      products: {
        include: {
          product: { select: { name: true, basePrice: true, status: true } },
        },
      },
    },
  });

  return bundles.flatMap((bundle) => {
    const top = bundle.products.find((item) => item.role === "top")?.product;
    const pants = bundle.products.find((item) => item.role === "pants")?.product;
    if (!top || !pants) return [];
    const forceInclude = includeBundleIds.includes(bundle.id);
    if (!forceInclude && (top.status === "archived" || pants.status === "archived")) {
      return [];
    }

    return [
      {
        id: bundle.id,
        name: bundle.name,
        slug: bundle.slug,
        basePrice: Number(top.basePrice) + Number(pants.basePrice),
        topName: top.name,
        pantsName: pants.name,
      },
    ];
  });
}

async function normalizePackItemList(entries: PackItemEntry[]): Promise<PackItemEntry[]> {
  // Sets stay unique; the same product may appear more than once (e.g. two underscrub colours).
  const list: PackItemEntry[] = [];
  const seenSets = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "set") {
      if (!entry.bundleId || seenSets.has(entry.bundleId)) continue;
      seenSets.add(entry.bundleId);
      list.push(entry);
      continue;
    }
    if (!entry.productId) continue;
    list.push(entry);
  }
  if (list.length < 2) {
    throw new Error("A bundle needs at least two items (for example a scrub set plus an accessory).");
  }
  const primaryCount = list.filter((entry) => entry.isPrimary).length;
  if (primaryCount !== 1) {
    throw new Error("Mark exactly one item as primary.");
  }

  const productIds = [
    ...new Set(
      list
        .filter((entry): entry is Extract<PackItemEntry, { kind: "product" }> => entry.kind === "product")
        .map((entry) => entry.productId)
    ),
  ];
  const bundleIds = list
    .filter((entry): entry is Extract<PackItemEntry, { kind: "set" }> => entry.kind === "set")
    .map((entry) => entry.bundleId);

  if (productIds.length > 0) {
    const found = await db.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true },
    });
    if (found.length !== productIds.length) {
      throw new Error("One or more products could not be found.");
    }
  }
  if (bundleIds.length > 0) {
    const found = await db.bundle.findMany({
      where: { id: { in: bundleIds } },
      select: { id: true },
    });
    if (found.length !== bundleIds.length) {
      throw new Error("One or more scrub sets could not be found.");
    }
  }

  return list;
}

async function replacePackItems(tx: DbWriter, packId: string, list: PackItemEntry[]) {
  await tx.packItem.deleteMany({ where: { packId } });
  for (const [index, entry] of list.entries()) {
    await tx.packItem.create({
      data: {
        packId,
        productId: entry.kind === "product" ? entry.productId : null,
        bundleId: entry.kind === "set" ? entry.bundleId : null,
        isPrimary: entry.isPrimary,
        sortOrder: index,
      },
    });
  }
}

export async function savePackItems(packId: string, entries: PackItemEntry[]) {
  const list = await normalizePackItemList(entries);
  await runWithDbTransaction(db, async (tx) => {
    await replacePackItems(tx, packId, list);
  });
}

export async function createPackWithItems(data: PackWriteData, entries: PackItemEntry[]) {
  const list = await normalizePackItemList(entries);

  // Neon HTTP has no interactive transactions — compensate by deleting an orphan pack.
  if (isHttpDbAdapter()) {
    const pack = await db.pack.create({ data });
    try {
      await replacePackItems(db, pack.id, list);
      return pack;
    } catch (error) {
      await db.pack.delete({ where: { id: pack.id } }).catch(() => undefined);
      throw error;
    }
  }

  return runWithDbTransaction(db, async (tx) => {
    const pack = await tx.pack.create({ data });
    await replacePackItems(tx, pack.id, list);
    return pack;
  });
}

export async function updatePackWithItems(
  packId: string,
  data: PackWriteData,
  entries: PackItemEntry[]
) {
  const list = await normalizePackItemList(entries);
  await runWithDbTransaction(db, async (tx) => {
    await tx.pack.update({ where: { id: packId }, data });
    await replacePackItems(tx, packId, list);
  });
}

/** @deprecated Prefer savePackItems — kept for call sites still using product-only entries. */
export async function savePackProducts(
  packId: string,
  entries: Array<{ productId: string; isPrimary: boolean }>
) {
  await savePackItems(
    packId,
    entries.map((entry) => ({
      kind: "product" as const,
      productId: entry.productId,
      isPrimary: entry.isPrimary,
    }))
  );
}

export function parsePackItemEntries(formData: FormData): PackItemEntry[] {
  const kinds = formData.getAll("itemKinds").map(String);
  const ids = formData.getAll("itemIds").map(String);
  const keys = formData.getAll("itemKeys").map(String);
  const primaryKey = String(formData.get("primaryItemKey") ?? "").trim();

  const entries: PackItemEntry[] = [];
  for (let index = 0; index < Math.min(kinds.length, ids.length); index += 1) {
    const kind = kinds[index];
    const id = ids[index]?.trim();
    if (!id) continue;
    const lineKey = keys[index]?.trim();
    if (kind === "set") {
      entries.push({
        kind: "set",
        bundleId: id,
        isPrimary: primaryKey === (lineKey || `set:${id}`),
      });
    } else if (kind === "product") {
      entries.push({
        kind: "product",
        productId: id,
        // Prefer explicit line key so duplicate products can each be primary-marked.
        isPrimary: primaryKey === (lineKey || `product:${id}`),
      });
    }
  }

  // Legacy product-only form fields
  if (entries.length === 0) {
    const productIds = formData.getAll("productIds").map(String).filter(Boolean);
    const primaryId = String(formData.get("primaryProductId") ?? "").trim();
    return productIds.map((productId) => ({
      kind: "product" as const,
      productId,
      isPrimary: productId === primaryId,
    }));
  }

  return entries;
}

export function parsePackProductEntries(formData: FormData) {
  return parsePackItemEntries(formData)
    .filter((entry): entry is Extract<PackItemEntry, { kind: "product" }> => entry.kind === "product")
    .map((entry) => ({
      productId: entry.productId,
      isPrimary: entry.isPrimary,
    }));
}

export function packItemKey(entry: PackItemEntry) {
  return entry.kind === "set" ? `set:${entry.bundleId}` : `product:${entry.productId}`;
}
