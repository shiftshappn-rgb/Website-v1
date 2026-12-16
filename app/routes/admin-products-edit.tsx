import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { data, Form, Link, useNavigation } from "react-router";
import type { Route } from "./+types/admin-products-edit";
import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/Input";
import { Badge, Card } from "~/components/ui/Badge";
import { CloudinaryUploadButton } from "~/components/admin/CloudinaryUploadButton";
import { AddVariantForm } from "~/components/admin/AddVariantForm";
import { ColorGroupsEditor } from "~/components/admin/ColorGroupsEditor";
import { DatabaseUnavailable } from "~/components/admin/DatabaseUnavailable";
import { RichTextEditor } from "~/components/admin/RichTextEditor";
import {
  VariantsEditor,
  type EditVariant,
} from "~/components/admin/VariantsEditor";
import { db, isDatabaseAvailable } from "~/db.server";
import {
  ACCESSORY_DEFAULT_COLOR,
  ACCESSORY_DEFAULT_COLOR_HEX,
  ACCESSORY_DEFAULT_SIZE,
  isAccessoriesCategory,
} from "~/lib/accessories";
import {
  isAssignableProductCategory,
  productCategorySelectOptions,
} from "~/lib/categories";
import {
  canonicalColorName,
  listCatalogColors,
} from "~/lib/catalog-colors.server";
import { cloudinaryImageUrl } from "~/lib/cloudinary";
import { buildVariantSku, CATALOG_SIZES } from "~/lib/product-catalog";
import { normalizeRichTextForStorage } from "~/lib/rich-text";
import { requireAdmin } from "~/lib/session.server";
import {
  colorsMatch,
  normalizeVariantImages,
  parseVariantImages,
  slugify,
  type VariantImage,
} from "~/lib/utils";
import { Prisma, type ProductStatus } from "@prisma/client";

type ActionResult = {
  error?: string;
  success?: string;
};

function isUniqueConstraintError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function parseColorPayloads(formData: FormData) {
  const colorsJson = String(formData.get("colors") ?? "").trim();
  if (colorsJson) {
    try {
      const parsed = JSON.parse(colorsJson) as Array<{ name?: string; hex?: string }>;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((color) => ({
          name: String(color.name ?? "").trim(),
          hex: String(color.hex ?? "#000000").trim() || "#000000",
        }))
        .filter((color) => color.name);
    } catch {
      return [];
    }
  }

  const colorName = String(formData.get("colorName") ?? "").trim();
  const colorHex = String(formData.get("colorHex") ?? "#000000").trim() || "#000000";
  return colorName ? [{ name: colorName, hex: colorHex }] : [];
}

function parseSelectedSizes(formData: FormData) {
  const sizes = formData
    .getAll("sizes")
    .map((value) => String(value).trim())
    .filter(Boolean);
  if (sizes.length > 0) return [...new Set(sizes)];

  const single = String(formData.get("size") ?? "").trim();
  return single ? [single] : [];
}

/** Map of `colorName::size` → inventory qty from JSON payload. */
function parseInventoryMap(formData: FormData): Record<string, number> {
  const raw = String(formData.get("inventories") ?? "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const qty = typeof value === "number" ? value : parseInt(String(value), 10);
      if (!Number.isNaN(qty) && qty >= 0) result[key] = qty;
    }
    return result;
  } catch {
    return {};
  }
}

function groupVariantsByColor(variants: EditVariant[]) {
  const groups: Array<{
    colorName: string;
    colorHex: string;
    images: VariantImage[];
    variants: EditVariant[];
    orderLineCount: number;
  }> = [];

  for (const variant of variants) {
    let group = groups.find((item) => colorsMatch(item.colorName, variant.colorName));
    if (!group) {
      group = {
        colorName: variant.colorName,
        colorHex: variant.colorHex,
        images: variant.images,
        variants: [],
        orderLineCount: 0,
      };
      groups.push(group);
    }
    group.variants.push(variant);
    group.orderLineCount += variant.orderLineCount;
    if (variant.images.length > group.images.length) {
      group.images = variant.images;
    }
  }

  return groups;
}

async function unlinkVariantOrderHistory(variantIds: string[]) {
  if (variantIds.length === 0) return 0;
  const soldRows = await db.orderItem.findMany({
    where: { productVariantId: { in: variantIds } },
    select: { id: true },
    take: 5000,
  });
  // Avoid updateMany — Prisma wraps it in a txn that Neon HTTP rejects.
  for (const row of soldRows) {
    await db.orderItem.update({
      where: { id: row.id },
      data: { productVariantId: null },
    });
  }
  return soldRows.length;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  if (!isDatabaseAvailable()) {
    return { dbAvailable: false as const };
  }

  await requireAdmin(request);

  try {
    const [product, categories, fabricTypes, catalogColors] = await Promise.all([
      db.product.findUnique({
        where: { id: params.id },
        include: { variants: { orderBy: { createdAt: "asc" } } },
      }),
      db.category.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          slug: true,
          parentCategoryId: true,
          parent: { select: { id: true, name: true, slug: true } },
        },
      }),
      db.fabricType.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, slug: true },
      }),
      listCatalogColors(),
    ]);

    if (!product) {
      throw data("Product not found", { status: 404 });
    }

    const soldRows =
      product.variants.length === 0
        ? []
        : await db.orderItem.findMany({
            where: {
              productVariantId: { in: product.variants.map((variant) => variant.id) },
            },
            select: { productVariantId: true },
            take: 5000,
          });
    const orderLineCountByVariant = new Map<string, number>();
    for (const row of soldRows) {
      if (!row.productVariantId) continue;
      orderLineCountByVariant.set(
        row.productVariantId,
        (orderLineCountByVariant.get(row.productVariantId) ?? 0) + 1
      );
    }

    return {
      dbAvailable: true as const,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? null,
      categoryOptions: productCategorySelectOptions(categories, product.categoryId),
      product: {
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        shortDescription: product.shortDescription,
        status: product.status,
        basePrice: Number(product.basePrice),
        compareAtPrice: product.compareAtPrice ? Number(product.compareAtPrice) : null,
        categoryId: product.categoryId,
        fabricTypeId: product.fabricTypeId,
        seoTitle: product.seoTitle,
        seoDescription: product.seoDescription,
        seoImage: product.seoImage,
        fitSummary: product.fitSummary,
        careInstructions: product.careInstructions,
        lengthGuide: product.lengthGuide,
        offerLengths: product.offerLengths,
        showFitTab: product.showFitTab,
        showFabricTab: product.showFabricTab,
        updatedAt: product.updatedAt.toISOString(),
        variants: product.variants.map((variant) => ({
          id: variant.id,
          colorName: variant.colorName,
          colorHex: variant.colorHex,
          size: variant.size,
          sku: variant.sku,
          priceOverride: variant.priceOverride ? Number(variant.priceOverride) : null,
          inventoryQty: variant.inventoryQty,
          images: parseVariantImages(variant.images),
          orderLineCount: orderLineCountByVariant.get(variant.id) ?? 0,
        })),
      },
      categories,
      fabricTypes,
      catalogColors,
    };
  } catch (error) {
    if (error instanceof Response) throw error;
    console.error("admin-products-edit loader failed:", error);
    throw data("Could not load this product. Try refreshing.", { status: 500 });
  }
}

export async function action({ request, params }: Route.ActionArgs): Promise<ActionResult> {
  if (!isDatabaseAvailable()) {
    return { error: "Database is not configured." };
  }

  await requireAdmin(request);

  try {
    return await runProductEditAction(request, params.id!);
  } catch (error) {
    if (error instanceof Response) throw error;
    console.error("admin-products-edit action failed:", error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Something went wrong saving. Please try again.";
    return { error: message };
  }
}

async function runProductEditAction(
  request: Request,
  productId: string
): Promise<ActionResult> {
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "update-product");

  if (intent === "delete-variant" || intent === "bulk-delete-variants") {
    const variantIds = [
      ...new Set(
        formData
          .getAll("variantId")
          .map((value) => String(value).trim())
          .filter(Boolean)
      ),
    ];

    if (variantIds.length === 0) {
      return { error: "Select at least one variant to delete." };
    }

    const variants = await db.productVariant.findMany({
      where: { productId, id: { in: variantIds } },
      select: { id: true, colorName: true, size: true },
    });

    if (variants.length === 0) {
      return { error: "No matching variants found to delete." };
    }

    const soldRows = await db.orderItem.findMany({
      where: { productVariantId: { in: variants.map((variant) => variant.id) } },
      select: { productVariantId: true },
      take: 2000,
    });
    const soldIds = new Set(
      soldRows
        .map((row) => row.productVariantId)
        .filter((id): id is string => Boolean(id))
    );

    let deleted = 0;
    const blocked: string[] = [];

    for (const variant of variants) {
      if (soldIds.has(variant.id)) {
        blocked.push(`${variant.colorName} / ${variant.size}`);
        continue;
      }
      try {
        await db.productVariant.delete({ where: { id: variant.id } });
        deleted += 1;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2003"
        ) {
          blocked.push(`${variant.colorName} / ${variant.size}`);
          continue;
        }
        throw error;
      }
    }

    if (deleted === 0 && blocked.length > 0) {
      return {
        error: `${blocked.join(", ")} ${blocked.length === 1 ? "has" : "have"} order history and can’t be deleted.`,
      };
    }
    if (blocked.length > 0) {
      return {
        success: `Deleted ${deleted} variant${deleted === 1 ? "" : "s"}. Skipped ${blocked.join(", ")} (order history).`,
      };
    }
    if (deleted === 1 && variants.length === 1) {
      return {
        success: `${variants[0].colorName} / ${variants[0].size} was deleted.`,
      };
    }
    return { success: `Deleted ${deleted} variants.` };
  }

  if (intent === "delete-color" || intent === "bulk-delete-colors") {
    const colorNames = [
      ...new Set(
        formData
          .getAll("colorName")
          .map((value) => String(value).trim())
          .filter(Boolean)
      ),
    ];
    const clearOrderHistory = String(formData.get("clearOrderHistory") ?? "") === "1";

    if (colorNames.length === 0) {
      return { error: "Select at least one colour to delete." };
    }

    let deleted = 0;
    let unlinked = 0;
    const blocked: string[] = [];

    for (const colorName of colorNames) {
      const productVariants = await db.productVariant.findMany({
        where: { productId },
        select: { id: true, colorName: true },
      });
      const colorVariants = productVariants.filter((variant) =>
        colorsMatch(variant.colorName, colorName)
      );
      if (colorVariants.length === 0) continue;

      const variantIds = colorVariants.map((variant) => variant.id);
      const sold = await db.orderItem.findFirst({
        where: { productVariantId: { in: variantIds } },
        select: { id: true },
      });
      if (sold && !clearOrderHistory) {
        blocked.push(colorName);
        continue;
      }
      if (sold && clearOrderHistory) {
        unlinked += await unlinkVariantOrderHistory(variantIds);
      }

      try {
        let removed = 0;
        for (const variantId of variantIds) {
          await db.productVariant.delete({ where: { id: variantId } });
          removed += 1;
        }
        if (removed > 0) deleted += 1;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2003"
        ) {
          blocked.push(colorName);
          continue;
        }
        throw error;
      }
    }

    if (deleted === 0 && blocked.length > 0) {
      return {
        error: `${blocked.join(", ")} ${blocked.length === 1 ? "has" : "have"} order history and can’t be deleted.`,
      };
    }
    if (blocked.length > 0) {
      return {
        success: `Deleted ${deleted} colour${deleted === 1 ? "" : "s"}. Skipped ${blocked.join(", ")} (order history).`,
      };
    }
    if (deleted === 0) {
      return { error: "No matching colours found to delete." };
    }
    const deletedLabel =
      deleted === 1 ? `${colorNames[0]} was deleted.` : `Deleted ${deleted} colours.`;
    return {
      success:
        unlinked > 0
          ? `${deletedLabel} Unlinked ${unlinked} order line${unlinked === 1 ? "" : "s"} so past orders still show the original colour.`
          : deletedLabel,
    };
  }

  if (intent === "update-color-images") {
    const colorName = String(formData.get("colorName") ?? "").trim();
    const product = await db.product.findUnique({
      where: { id: productId },
      select: { name: true },
    });
    const fallbackAlt = [product?.name, colorName].filter(Boolean).join(" ");
    const parsed = normalizeVariantImages(formData.get("images"), fallbackAlt);

    if (!colorName) {
      return { error: "Colour is required to save images." };
    }
    if (parsed.error) {
      return { error: parsed.error };
    }

    const productVariants = await db.productVariant.findMany({
      where: { productId },
      select: { id: true, colorName: true },
    });
    const colorVariants = productVariants.filter((variant) =>
      colorsMatch(variant.colorName, colorName)
    );
    if (colorVariants.length === 0) {
      return { error: "No variants found for that colour." };
    }
    // Avoid updateMany — Prisma wraps it in a txn that Neon HTTP rejects.
    for (const variant of colorVariants) {
      await db.productVariant.update({
        where: { id: variant.id },
        data: { images: parsed.images as Prisma.InputJsonValue },
      });
    }
    return { success: "Images saved." };
  }

  if (intent === "add-default-accessory-stock") {
    const product = await db.product.findUnique({
      where: { id: productId },
      select: {
        slug: true,
        category: { select: { slug: true } },
        _count: { select: { variants: true } },
      },
    });
    if (!product) {
      return { error: "Product not found." };
    }
    if (!isAccessoriesCategory(product.category)) {
      return { error: "Default stock is only for accessories." };
    }
    if (product._count.variants > 0) {
      return { error: "This product already has stock rows." };
    }

    const sku = buildVariantSku(
      product.slug,
      ACCESSORY_DEFAULT_COLOR,
      ACCESSORY_DEFAULT_SIZE
    );

    try {
      await db.productVariant.create({
        data: {
          productId,
          colorName: ACCESSORY_DEFAULT_COLOR,
          colorHex: ACCESSORY_DEFAULT_COLOR_HEX,
          size: ACCESSORY_DEFAULT_SIZE,
          sku,
          inventoryQty: 0,
          images: [],
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return { error: `SKU ${sku} already exists.` };
      }
      throw error;
    }

    return {
      success: "Default stock added. You can upload photos above.",
    };
  }

  if (intent === "add-variant") {
    const { isHexColor, parseIntStrict, parseMoney } = await import("~/lib/validation");
    const colorName = String(formData.get("colorName") ?? "").trim();
    const colorHex = String(formData.get("colorHex") ?? "#000000").trim();
    const size = String(formData.get("size") ?? "").trim();
    const priceOverrideRaw = String(formData.get("priceOverride") ?? "").trim();
    const inventoryQty = parseIntStrict(formData.get("inventoryQty") ?? "0");
    const priceOverride = priceOverrideRaw ? parseMoney(priceOverrideRaw) : null;

    if (!colorName || !size) {
      return { error: "Colour and size are required for new variants." };
    }
    if (!isHexColor(colorHex)) {
      return { error: "Colour must be a valid hex value (e.g. #1b2a4a)." };
    }
    if (inventoryQty == null || inventoryQty < 0) {
      return { error: "Inventory must be a non-negative integer." };
    }
    if (priceOverrideRaw && (priceOverride == null || priceOverride < 0)) {
      return { error: "Price override must be a valid non-negative amount." };
    }

    const [product, catalogColors, existingVariants] = await Promise.all([
      db.product.findUnique({
        where: { id: productId },
        select: { slug: true },
      }),
      listCatalogColors(),
      db.productVariant.findMany({
        where: { productId },
        select: { id: true, colorName: true, size: true, images: true },
      }),
    ]);
    if (!product) {
      return { error: "Product not found." };
    }

    const resolvedColorName = canonicalColorName(
      colorName,
      catalogColors,
      existingVariants.map((variant) => variant.colorName)
    );
    const sku = buildVariantSku(product.slug, resolvedColorName, size);

    const duplicate = existingVariants.find(
      (variant) => colorsMatch(variant.colorName, resolvedColorName) && variant.size === size
    );
    if (duplicate) {
      return { error: "A variant with this colour and size already exists." };
    }

    const sibling = existingVariants.find((variant) =>
      colorsMatch(variant.colorName, resolvedColorName)
    );
    const images = sibling ? parseVariantImages(sibling.images) : [];

    try {
      await db.productVariant.create({
        data: {
          productId,
          colorName: resolvedColorName,
          colorHex,
          size,
          sku,
          priceOverride,
          inventoryQty,
          images,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return { error: `SKU ${sku} already exists.` };
      }
      throw error;
    }

    return { success: `Variant added (${sku}).` };
  }

  if (intent === "add-color-sizes" || intent === "add-matrix") {
    const colors = parseColorPayloads(formData);
    const requestedSizes = parseSelectedSizes(formData);
    const defaultQty = parseInt(String(formData.get("inventoryQty") ?? "0"), 10);
    const fallbackQty = Number.isNaN(defaultQty) ? 0 : defaultQty;
    const inventoryByKey = parseInventoryMap(formData);

    if (colors.length === 0) {
      return { error: "Pick at least one colour." };
    }
    if (requestedSizes.length === 0) {
      return { error: "Pick at least one size." };
    }

    const [product, catalogColors] = await Promise.all([
      db.product.findUnique({
        where: { id: productId },
        select: {
          slug: true,
          variants: { select: { colorName: true, size: true, images: true, sku: true } },
        },
      }),
      listCatalogColors(),
    ]);
    if (!product) {
      return { error: "Product not found." };
    }

    const existingKeys = new Set(
      product.variants.map(
        (variant) => `${variant.colorName.trim().toLowerCase()}::${variant.size}`
      )
    );
    const existingSkus = new Set(product.variants.map((variant) => variant.sku));

    type CreateRow = {
      productId: string;
      colorName: string;
      colorHex: string;
      size: string;
      sku: string;
      inventoryQty: number;
      images: ReturnType<typeof parseVariantImages>;
    };

    const toCreate: CreateRow[] = [];
    let skippedExisting = 0;

    for (const color of colors) {
      const resolvedName = canonicalColorName(
        color.name,
        catalogColors,
        product.variants.map((variant) => variant.colorName)
      );
      const sibling = product.variants.find((variant) =>
        colorsMatch(variant.colorName, resolvedName)
      );
      const images = sibling ? parseVariantImages(sibling.images) : [];

      for (const size of requestedSizes) {
        if (existingKeys.has(`${resolvedName.trim().toLowerCase()}::${size}`)) {
          skippedExisting += 1;
          continue;
        }
        const sku = buildVariantSku(product.slug, resolvedName, size);
        if (existingSkus.has(sku) || toCreate.some((row) => row.sku === sku)) {
          skippedExisting += 1;
          continue;
        }
        const key = `${color.name}::${size}`;
        const rowQty = inventoryByKey[key] ?? inventoryByKey[`${resolvedName}::${size}`];
        toCreate.push({
          productId,
          colorName: resolvedName,
          colorHex: color.hex,
          size,
          sku,
          inventoryQty: rowQty ?? fallbackQty,
          images,
        });
        existingKeys.add(`${resolvedName.trim().toLowerCase()}::${size}`);
        existingSkus.add(sku);
      }
    }

    if (toCreate.length === 0) {
      return {
        error:
          skippedExisting > 0
            ? "Those colour/size combinations already exist."
            : "Nothing to add.",
      };
    }

    let created = 0;
    const failedSkus: string[] = [];

    for (const row of toCreate) {
      try {
        await db.productVariant.create({
          data: {
            productId: row.productId,
            colorName: row.colorName,
            colorHex: row.colorHex,
            size: row.size,
            sku: row.sku,
            inventoryQty: row.inventoryQty,
            images: row.images as Prisma.InputJsonValue,
          },
        });
        created += 1;
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          failedSkus.push(row.sku);
          continue;
        }
        throw error;
      }
    }

    if (created === 0) {
      return {
        error:
          failedSkus.length > 0
            ? `Couldn’t create variants — SKU already in use (${failedSkus.slice(0, 3).join(", ")}${failedSkus.length > 3 ? "…" : ""}).`
            : "Nothing was created.",
      };
    }

    const colourLabel =
      colors.length === 1
        ? colors[0].name
        : `${colors.length} colours`;
    const sizeLabel =
      requestedSizes.length === CATALOG_SIZES.length
        ? "all sizes"
        : requestedSizes.join(", ");
    const skippedNote =
      skippedExisting > 0 ? ` Skipped ${skippedExisting} existing.` : "";
    const failedNote =
      failedSkus.length > 0
        ? ` ${failedSkus.length} skipped (SKU conflict).`
        : "";

    return {
      success: `Added ${created} variant${created === 1 ? "" : "s"} (${colourLabel} × ${sizeLabel}).${skippedNote}${failedNote}`,
    };
  }

  if (intent === "update-variant") {
    const variantId = String(formData.get("variantId") ?? "");
    const colorName = String(formData.get("colorName") ?? "").trim();
    const colorHex = String(formData.get("colorHex") ?? "#000000").trim();
    const size = String(formData.get("size") ?? "").trim();
    const sku = String(formData.get("sku") ?? "").trim();
    const priceOverrideRaw = String(formData.get("priceOverride") ?? "").trim();
    const inventoryQty = parseInt(String(formData.get("inventoryQty") ?? "0"), 10);

    if (!colorName || !size || !sku) {
      return { error: "Colour, size, and SKU are required." };
    }

    const siblings = await db.productVariant.findMany({
      where: { productId, NOT: { id: variantId } },
      select: { id: true, colorName: true, size: true },
    });
    const duplicate = siblings.find(
      (variant) => colorsMatch(variant.colorName, colorName) && variant.size === size
    );
    if (duplicate) {
      return { error: "A variant with this colour and size already exists." };
    }

    try {
      await db.productVariant.update({
        where: { id: variantId },
        data: {
          colorName,
          colorHex,
          size,
          sku,
          priceOverride: priceOverrideRaw ? parseFloat(priceOverrideRaw) : null,
          inventoryQty: Number.isNaN(inventoryQty) ? 0 : inventoryQty,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return { error: "SKU already exists." };
      }
      throw error;
    }

    return { success: "Variant updated." };
  }

  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim() || slugify(name);
  const description = normalizeRichTextForStorage(
    String(formData.get("description") ?? "")
  );
  const shortDescription = String(formData.get("shortDescription") ?? "").trim() || null;
  const status = String(formData.get("status") ?? "draft") as ProductStatus;
  const basePrice = parseFloat(String(formData.get("basePrice") ?? "0"));
  const compareAtPriceRaw = String(formData.get("compareAtPrice") ?? "").trim();
  const compareAtPrice = compareAtPriceRaw ? parseFloat(compareAtPriceRaw) : null;
  const categoryId = String(formData.get("categoryId") ?? "").trim() || null;
  const fabricTypeId = String(formData.get("fabricTypeId") ?? "").trim() || null;
  const seoTitle = String(formData.get("seoTitle") ?? "").trim() || null;
  const seoDescription = String(formData.get("seoDescription") ?? "").trim() || null;
  const seoImage = String(formData.get("seoImage") ?? "").trim() || null;
  const fitSummary = String(formData.get("fitSummary") ?? "").trim() || null;
  const careInstructions = String(formData.get("careInstructions") ?? "").trim() || null;
  const lengthGuide = String(formData.get("lengthGuide") ?? "").trim() || null;
  const offerLengths = formData.get("offerLengths") === "on";
  const showFitTab = formData.get("showFitTab") === "on";
  const showFabricTab = formData.get("showFabricTab") === "on";

  if (
    !name ||
    !description ||
    description === "<p><br></p>" ||
    description === "<p></p>"
  ) {
    return { error: "Name and description are required." };
  }

  if (Number.isNaN(basePrice) || basePrice < 0) {
    return { error: "Base price must be a valid number." };
  }

  if (compareAtPrice != null && (Number.isNaN(compareAtPrice) || compareAtPrice < 0)) {
    return { error: "Compare-at price must be a valid number." };
  }

  const slugConflict = await db.product.findFirst({
    where: { slug, NOT: { id: productId } },
  });
  if (slugConflict) {
    return { error: "A product with this slug already exists." };
  }

  if (categoryId) {
    const category = await db.category.findUnique({
      where: { id: categoryId },
      select: { slug: true, parentCategoryId: true },
    });
    if (!category || !isAssignableProductCategory(category)) {
      return {
        error:
          "Choose a piece category under Women or Men (Scrub Tops / Scrub Pants), or Accessories.",
      };
    }
  }

  try {
    await db.product.update({
      where: { id: productId },
      data: {
        name,
        slug,
        description,
        shortDescription,
        status,
        basePrice,
        compareAtPrice,
        categoryId,
        fabricTypeId,
        seoTitle,
        seoDescription,
        seoImage,
        fitSummary,
        careInstructions,
        lengthGuide,
        offerLengths,
        showFitTab,
        showFabricTab,
      },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { error: "A product with this slug already exists." };
    }
    throw error;
  }

  return { success: "Product saved." };
}

export default function AdminProductsEdit({ loaderData, actionData }: Route.ComponentProps) {
  if (!loaderData.dbAvailable) {
    return <DatabaseUnavailable />;
  }

  const { product, categories, categoryOptions, fabricTypes, cloudName, catalogColors } =
    loaderData;
  const navigation = useNavigation();
  const savingProduct =
    navigation.state !== "idle" && navigation.formData?.get("intent") === "update-product";
  const colorGroups = groupVariantsByColor(product.variants);
  const primaryPublicId = colorGroups.find((group) => group.images[0])?.images[0]?.publicId ?? null;
  const statusVariant =
    product.status === "active" ? "success" : product.status === "archived" ? "default" : "warning";
  const selectedCategory = categories.find((category) => category.id === product.categoryId);
  const isAccessory = isAccessoriesCategory(selectedCategory);
  const onlyDefaultColourGroup =
    colorGroups.length === 1 && colorGroups[0].colorName === ACCESSORY_DEFAULT_COLOR;
  const addingDefaultStock =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "add-default-accessory-stock";

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-24">
      <div className="space-y-3">
        <nav aria-label="Breadcrumb">
          <ol className="flex items-center gap-2 text-sm text-charcoal/60">
            <li>
              <Link to="/admin/products" className="hover:text-navy">
                Products
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="truncate text-navy">{product.name}</li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-serif text-2xl text-navy">{product.name}</h1>
            <p className="text-sm text-charcoal/60">
              Last updated{" "}
              {new Date(product.updatedAt).toLocaleString("en-CA", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "America/Halifax",
              })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={statusVariant}>{product.status}</Badge>
            <Link
              to={`/products/${product.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-navy px-4 text-sm font-medium text-navy hover:bg-navy hover:text-white"
            >
              View on storefront
              <ExternalLink className="size-3.5" aria-hidden />
            </Link>
            <Button form="product-form" type="submit" disabled={savingProduct}>
              {savingProduct ? "Saving…" : "Save product"}
            </Button>
          </div>
        </div>
      </div>

      {actionData?.error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {actionData.error}
        </div>
      )}
      {actionData?.success && (
        <div className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800" role="status">
          {actionData.success}
        </div>
      )}

      <Form
        id="product-form"
        method="post"
        className="space-y-6"
        key={`product-${product.id}-${product.updatedAt}`}
      >
        <input type="hidden" name="intent" value="update-product" />

        <Card className="space-y-4">
          <h2 className="font-serif text-lg text-navy">Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Name" name="name" defaultValue={product.name} required />
            <div className="space-y-1">
              <Input label="Slug" name="slug" defaultValue={product.slug} />
              <p className="text-xs text-charcoal/55">
                Used in the storefront URL. Leave blank to generate from the name.
              </p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Select label="Status" name="status" defaultValue={product.status}>
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </Select>
            <Input
              label="Base Price"
              name="basePrice"
              type="number"
              step="0.01"
              min="0"
              defaultValue={product.basePrice}
              required
            />
            <Input
              label="Compare At Price"
              name="compareAtPrice"
              type="number"
              step="0.01"
              min="0"
              defaultValue={product.compareAtPrice ?? ""}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Select label="Category" name="categoryId" defaultValue={product.categoryId ?? ""}>
                <option value="">None</option>
                {categoryOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-charcoal/55">
                Piece category under Women or Men (Tops / Pants). Sets need those piece
                categories.
              </p>
            </div>
            <Select
              label="Fabric Type"
              name="fabricTypeId"
              defaultValue={product.fabricTypeId ?? ""}
            >
              <option value="">None</option>
              {fabricTypes.map((fabric) => (
                <option key={fabric.id} value={fabric.id}>
                  {fabric.name}
                </option>
              ))}
            </Select>
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-serif text-lg text-navy">Copy</h2>
          <RichTextEditor
            label="Description"
            name="description"
            defaultValue={product.description}
            required
          />
          <Textarea
            label="Short Description"
            name="shortDescription"
            defaultValue={product.shortDescription ?? ""}
            rows={3}
            className="min-h-[80px]"
          />
        </Card>

        <Card className="space-y-4">
          <div>
            <h2 className="font-serif text-lg text-navy">Fit, length & care</h2>
            <p className="mt-1 text-sm text-charcoal/60">
              Shown on the product page as Details, Fit, and Fabric tabs. Hide Fit or
              Fabric for accessories and underscrubs that only need Details. Enable
              lengths for pants that offer Jogger, Straight, and Tall.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:gap-8">
            <label className="flex min-h-11 items-center gap-3 text-sm text-charcoal">
              <input
                type="checkbox"
                name="showFitTab"
                defaultChecked={product.showFitTab}
                className="size-4 rounded border-charcoal/30"
              />
              Show Fit tab
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm text-charcoal">
              <input
                type="checkbox"
                name="showFabricTab"
                defaultChecked={product.showFabricTab}
                className="size-4 rounded border-charcoal/30"
              />
              Show Fabric tab
            </label>
          </div>
          <Textarea
            label="Fit"
            name="fitSummary"
            defaultValue={product.fitSummary ?? ""}
            rows={3}
            className="min-h-20"
          />
          <Textarea
            label="Care instructions"
            name="careInstructions"
            defaultValue={product.careInstructions ?? ""}
            rows={3}
            className="min-h-20"
          />
          {!isAccessory && (
            <>
              <Input
                label="Length guide"
                name="lengthGuide"
                defaultValue={product.lengthGuide ?? ""}
                placeholder='Jogger 29" · Straight 31" · Tall 33"'
              />
              <label className="flex min-h-11 items-center gap-3 text-sm text-charcoal">
                <input
                  type="checkbox"
                  name="offerLengths"
                  defaultChecked={product.offerLengths}
                  className="size-4 rounded border-charcoal/30"
                />
                Offer Jogger / Straight / Tall on the product page
              </label>
            </>
          )}
          {isAccessory && (
            <>
              <input type="hidden" name="lengthGuide" value={product.lengthGuide ?? ""} />
              <input type="hidden" name="offerLengths" value="" />
            </>
          )}
        </Card>

        <Card>
          <details className="group">
            <summary className="cursor-pointer list-none font-serif text-lg text-navy">
              SEO
              <span className="ml-2 text-sm font-sans text-charcoal/50 group-open:hidden">
                (show)
              </span>
              <span className="ml-2 hidden text-sm font-sans text-charcoal/50 group-open:inline">
                (hide)
              </span>
            </summary>
            <div className="mt-4 space-y-4">
              <Input label="SEO Title" name="seoTitle" defaultValue={product.seoTitle ?? ""} />
              <Textarea
                label="SEO Description"
                name="seoDescription"
                defaultValue={product.seoDescription ?? ""}
                rows={2}
                className="min-h-[60px]"
              />
              <SeoImageField
                defaultValue={product.seoImage ?? ""}
                cloudName={cloudName}
                primaryPublicId={primaryPublicId}
              />
            </div>
          </details>
        </Card>
      </Form>

      <Card className="space-y-6">
        <div>
          <h2 className="font-serif text-lg text-navy">Media</h2>
          <p className="mt-1 text-sm text-charcoal/60">
            {isAccessory && (onlyDefaultColourGroup || colorGroups.length === 0)
              ? "Upload product photos. They appear on the accessory page and in the shop."
              : "Upload photos per colour. Every size of that colour uses the same gallery on the storefront."}
          </p>
        </div>
        {colorGroups.length === 0 ? (
          <div className="space-y-3 rounded-lg bg-sand/70 px-4 py-3 text-sm text-charcoal/70">
            {isAccessory ? (
              <>
                <p>
                  This accessory needs a stock row before photos can be attached. Add default
                  One Size stock to unlock uploads.
                </p>
                <Form method="post">
                  <input type="hidden" name="intent" value="add-default-accessory-stock" />
                  <Button type="submit" disabled={addingDefaultStock}>
                    {addingDefaultStock ? "Adding…" : "Add default stock (One Size)"}
                  </Button>
                </Form>
              </>
            ) : (
              <p>Add a colour and size below before uploading photos.</p>
            )}
          </div>
        ) : (
          <ColorGroupsEditor groups={colorGroups} productName={product.name} cloudName={cloudName} />
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="font-serif text-lg text-navy">
          {isAccessory ? "Stock" : "Variants"}
        </h2>
        {product.variants.length > 0 && (
          <VariantsEditor
            key={product.variants.map((variant) => variant.id).join("-")}
            variants={product.variants}
          />
        )}
        <AddVariantForm
          key={`add-${product.variants.length}-${product.updatedAt}`}
          productSlug={product.slug}
          catalogColors={catalogColors}
          existingVariants={product.variants.map((variant) => ({
            colorName: variant.colorName,
            size: variant.size,
          }))}
          isAccessory={isAccessory}
        />
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-charcoal/10 bg-sand/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:-mx-8 lg:px-8">
        <Link to="/admin/products" className="text-sm text-charcoal/60 hover:text-navy">
          Back to products
        </Link>
        <Button form="product-form" type="submit" disabled={savingProduct}>
          {savingProduct ? "Saving…" : "Save product"}
        </Button>
      </div>
    </div>
  );
}

function SeoImageField({
  defaultValue,
  cloudName,
  primaryPublicId,
}: {
  defaultValue: string;
  cloudName: string | null;
  primaryPublicId: string | null;
}) {
  const [value, setValue] = useState(defaultValue);
  const preview = cloudinaryImageUrl(value, cloudName, 400);

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-charcoal">SEO image</p>
      <input type="hidden" name="seoImage" value={value} />
      {preview ? (
        <img src={preview} alt="" className="h-32 w-32 rounded-lg object-cover" />
      ) : value ? (
        <p className="text-xs text-charcoal/50">{value}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <CloudinaryUploadButton
          cloudName={cloudName}
          label={value ? "Replace SEO image" : "Upload SEO image"}
          onUpload={(publicId) => setValue(publicId)}
        />
        {primaryPublicId && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setValue(primaryPublicId)}>
            Use primary product image
          </Button>
        )}
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setValue("")}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}
