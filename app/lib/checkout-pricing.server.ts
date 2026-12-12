import { createHash } from "node:crypto";
import type { DiscountType, PrismaClient } from "@prisma/client";
import {
  validateCartItemsInput,
  type SanitizedCartItem,
} from "~/lib/cart-validation";
import {
  computeDiscountAmount,
  resolveDiscountCode,
  resolveGiftCard,
} from "~/lib/commerce.server";
import {
  maxRedeemablePoints,
  MIN_REDEEM_POINTS,
  pointsToCad,
} from "~/lib/loyalty";
import { allocatePrices, piecePrices } from "~/lib/sets";
import { computeTaxAmount } from "~/lib/tax";
import { loadTaxRatePercent } from "~/lib/tax.server";
import { getVariantPrice } from "~/lib/utils";
import {
  isoDateToPrismaDate,
  validateDeliveryDateForSlot,
} from "~/lib/delivery-schedule";
import {
  MAX_GIFT_CARD_AMOUNT,
  MIN_GIFT_CARD_AMOUNT,
} from "~/lib/validation";

type Db = PrismaClient;

export const FREE_SHIPPING_THRESHOLD = 100;
export const STANDARD_SHIPPING_CAD = 9.95;
export const EXPRESS_SHIPPING_CAD = 15;

export type CheckoutQuoteLine = {
  kind: "product" | "gift_card";
  variantId: string | null;
  productId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  price: number;
  setGroupId?: string;
  packGroupId?: string;
  recipientEmail?: string;
  giftNote?: string;
  giftAmount?: number;
};

export type ShippingInput = {
  deliveryLocationId?: string | null;
  deliveryLocationType?: string | null;
  deliveryTimeSlotId?: string | null;
  deliveryDate?: string | null;
  shippingMethod?: string | null;
  isGiftCardsOnly?: boolean;
};

export type CheckoutQuote = {
  lines: CheckoutQuoteLine[];
  subtotal: number;
  discountAmount: number;
  giftCardAmount: number;
  /** Remaining gift card balance at quote time (before this redemption). */
  giftCardBalance: number;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: number;
  loyaltyPointsBalance: number;
  shippingCost: number;
  tax: number;
  total: number;
  taxRatePercent: number;
  currency: "CAD";
  promoCode?: string;
  giftCardCode?: string;
  discountType?: DiscountType;
  hasProducts: boolean;
  hasGiftCards: boolean;
  deliveryLocationId?: string;
  deliveryTimeSlotId?: string;
  deliveryDate?: string;
  shippingMethod: "hospital_free" | "standard" | "express";
  quoteHash: string;
  cartFingerprint: string;
};

function roundMoney(n: number) {
  return Math.round(n * 100) / 100;
}

export function computeShippingCost(input: {
  isGiftCardsOnly: boolean;
  isHospitalOrClinic: boolean;
  freeDelivery: boolean;
  shippingMethod: "hospital_free" | "standard" | "express";
  merchandiseSubtotal: number;
  freeShippingDiscount: boolean;
}): number {
  if (input.isGiftCardsOnly) return 0;
  if (input.isHospitalOrClinic || input.freeDelivery || input.shippingMethod === "hospital_free") {
    return 0;
  }
  if (input.freeShippingDiscount) return 0;
  if (input.shippingMethod === "express") return EXPRESS_SHIPPING_CAD;
  if (input.merchandiseSubtotal >= FREE_SHIPPING_THRESHOLD) return 0;
  return STANDARD_SHIPPING_CAD;
}

/**
 * Reprice pack/set groups from catalog + server discount config.
 * Never trust client line prices for grouped items (undercharge vector).
 */
async function applyServerGroupPricing(
  db: Db,
  lines: CheckoutQuoteLine[]
): Promise<CheckoutQuoteLine[]> {
  const next = lines.map((line) => ({ ...line }));

  const packGroups = new Map<string, number[]>();
  const setOnlyGroups = new Map<string, number[]>();
  next.forEach((line, index) => {
    if (line.kind !== "product" || !line.variantId) return;
    if (line.packGroupId) {
      const idxs = packGroups.get(line.packGroupId) ?? [];
      idxs.push(index);
      packGroups.set(line.packGroupId, idxs);
      return;
    }
    if (line.setGroupId) {
      const idxs = setOnlyGroups.get(line.setGroupId) ?? [];
      idxs.push(index);
      setOnlyGroups.set(line.setGroupId, idxs);
    }
  });

  for (const [groupId, idxs] of packGroups) {
    const slug = groupId.split(":")[0]?.trim();
    if (!slug) continue;
    const pack = await db.pack.findFirst({
      where: { slug, status: "active" },
      select: { discountType: true, discountValue: true },
    });
    if (!pack) continue;

    const claimedIds = groupId.split(":").slice(1).filter(Boolean);
    const lineVariantIds = idxs.map((i) => next[i]!.variantId!);
    if (
      claimedIds.length !== lineVariantIds.length ||
      [...claimedIds].sort().join("|") !== [...lineVariantIds].sort().join("|")
    ) {
      continue;
    }

    const orderedIdxs = claimedIds.map((id) =>
      idxs.find((i) => next[i]!.variantId === id)
    );
    if (orderedIdxs.some((i) => i == null)) continue;

    const parts = orderedIdxs.map((i) => next[i!]!.price);
    const priced = allocatePrices(
      parts,
      pack.discountType,
      Number(pack.discountValue)
    );
    orderedIdxs.forEach((i, shareIndex) => {
      next[i!]!.price = priced.shares[shareIndex] ?? next[i!]!.price;
    });
  }

  for (const [groupId, idxs] of setOnlyGroups) {
    if (idxs.length !== 2) continue;
    const slug = groupId.split(":")[0]?.trim();
    if (!slug) continue;
    const bundle = await db.bundle.findUnique({
      where: { slug },
      select: {
        discountType: true,
        discountValue: true,
        products: { select: { productId: true, role: true } },
      },
    });
    if (!bundle) continue;

    const topProductId = bundle.products.find((p) => p.role === "top")?.productId;
    const pantsProductId = bundle.products.find((p) => p.role === "pants")?.productId;
    if (!topProductId || !pantsProductId) continue;

    const topIdx = idxs.find((i) => next[i]!.productId === topProductId);
    const pantsIdx = idxs.find((i) => next[i]!.productId === pantsProductId);
    if (topIdx == null || pantsIdx == null) continue;

    const priced = piecePrices(
      next[topIdx]!.price,
      next[pantsIdx]!.price,
      bundle.discountType,
      Number(bundle.discountValue)
    );
    next[topIdx]!.price = priced.top;
    next[pantsIdx]!.price = priced.pants;
  }

  return next;
}

export async function repriceCart(
  db: Db,
  rawItems: unknown
): Promise<
  | { ok: true; lines: CheckoutQuoteLine[]; hasProducts: boolean; hasGiftCards: boolean }
  | { ok: false; error: string }
> {
  const validated = validateCartItemsInput(rawItems);
  if (!validated.ok) return validated;

  const items = validated.items;
  const requested = new Map<string, number>();
  for (const item of items) {
    if (item.kind === "gift_card" || item.productId === "gift-card") continue;
    requested.set(item.variantId, (requested.get(item.variantId) ?? 0) + item.quantity);
  }

  const productItems = items.filter(
    (item) => item.kind !== "gift_card" && item.productId !== "gift-card"
  );
  const variantIds = [...new Set(productItems.map((item) => item.variantId))];
  const variants =
    variantIds.length > 0
      ? await db.productVariant.findMany({
          where: { id: { in: variantIds } },
          include: { product: true },
        })
      : [];
  const variantsById = new Map(variants.map((variant) => [variant.id, variant]));

  const archivedProductIds = [
    ...new Set(
      variants
        .filter((variant) => variant.product.status === "archived")
        .map((variant) => variant.productId)
    ),
  ];
  const inSetProductIds =
    archivedProductIds.length > 0
      ? new Set(
          (
            await db.bundleProduct.findMany({
              where: { productId: { in: archivedProductIds } },
              select: { productId: true },
            })
          ).map((row) => row.productId)
        )
      : new Set<string>();

  const lines: CheckoutQuoteLine[] = [];
  let hasGiftCards = false;
  let hasProducts = false;

  for (const item of items) {
    const isGiftCard =
      item.kind === "gift_card" || item.productId === "gift-card";
    if (isGiftCard) {
      hasGiftCards = true;
      const amount = item.giftAmount ?? item.price;
      if (
        !Number.isFinite(amount) ||
        amount < MIN_GIFT_CARD_AMOUNT ||
        amount > MAX_GIFT_CARD_AMOUNT
      ) {
        return { ok: false, error: "Invalid gift card amount." };
      }
      lines.push({
        kind: "gift_card",
        variantId: null,
        productId: "gift-card",
        productName: item.productName || "ShiftsHappn e-gift card",
        variantLabel: item.variantLabel || `E-gift · $${amount}`,
        quantity: item.quantity,
        price: amount,
        giftAmount: amount,
        recipientEmail: item.recipientEmail,
        giftNote: item.giftNote,
      });
      continue;
    }

    hasProducts = true;
    const variant = variantsById.get(item.variantId);
    const inSet = variant ? inSetProductIds.has(variant.productId) : false;

    if (!variant || (variant.product.status !== "active" && !inSet)) {
      return { ok: false, error: `Product unavailable: ${item.productName}` };
    }

    const needed = requested.get(variant.id) ?? item.quantity;
    if (variant.inventoryQty < needed) {
      return {
        ok: false,
        error: `Insufficient stock for ${item.productName} (${item.variantLabel})`,
      };
    }

    const isGrouped = Boolean(item.packGroupId || item.setGroupId);
    // Always start from catalog; group discounts applied server-side below.
    const catalogPrice = getVariantPrice(
      Number(variant.product.basePrice),
      variant.priceOverride != null ? Number(variant.priceOverride) : null
    );

    lines.push({
      kind: "product",
      variantId: variant.id,
      productId: variant.productId,
      productName: isGrouped ? item.productName : variant.product.name,
      variantLabel: isGrouped
        ? item.variantLabel
        : `${variant.colorName} / ${variant.size}`,
      quantity: item.quantity,
      price: catalogPrice,
      setGroupId: item.setGroupId,
      packGroupId: item.packGroupId,
    });
  }

  const pricedLines = await applyServerGroupPricing(db, lines);
  return { ok: true, lines: pricedLines, hasProducts, hasGiftCards };
}

export async function resolveShipping(
  db: Db,
  input: ShippingInput,
  opts: {
    merchandiseSubtotal: number;
    freeShippingDiscount: boolean;
    isGiftCardsOnly: boolean;
  }
): Promise<
  | {
      ok: true;
      shippingCost: number;
      shippingMethod: "hospital_free" | "standard" | "express";
      deliveryLocationId?: string;
      deliveryTimeSlotId?: string;
      deliveryDate?: string;
      deliveryLocationType?: string;
      deliveryLocationName?: string;
      freeDelivery: boolean;
    }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }
> {
  if (opts.isGiftCardsOnly) {
    return {
      ok: true,
      shippingCost: 0,
      shippingMethod: "standard",
      freeDelivery: true,
    };
  }

  const locationId = (input.deliveryLocationId ?? "").trim();
  if (!locationId || locationId === "other-custom") {
    const method =
      input.shippingMethod === "express"
        ? "express"
        : ("standard" as const);
    const shippingCost = computeShippingCost({
      isGiftCardsOnly: false,
      isHospitalOrClinic: false,
      freeDelivery: false,
      shippingMethod: method,
      merchandiseSubtotal: opts.merchandiseSubtotal,
      freeShippingDiscount: opts.freeShippingDiscount,
    });
    return {
      ok: true,
      shippingCost,
      shippingMethod: method,
      deliveryLocationId: locationId || undefined,
      freeDelivery: false,
      deliveryLocationType: "other",
    };
  }

  const location = await db.deliveryLocation.findFirst({
    where: { id: locationId, isActive: true },
  });
  if (!location) {
    return {
      ok: false,
      error: "That delivery location is no longer available.",
      fieldErrors: { deliveryLocationId: "Choose a delivery location." },
    };
  }

  const isHospitalOrClinic =
    location.type === "hospital" || location.type === "clinic";
  let deliveryTimeSlotId: string | undefined;
  let deliveryDate: string | undefined;

  if (isHospitalOrClinic) {
    const slotId = (input.deliveryTimeSlotId ?? "").trim();
    const dateRaw = (input.deliveryDate ?? "").trim();
    if (!dateRaw) {
      return {
        ok: false,
        error: "Choose a delivery date.",
        fieldErrors: { deliveryDate: "Choose a delivery date." },
      };
    }
    if (!slotId) {
      return {
        ok: false,
        error: "Choose a delivery time slot.",
        fieldErrors: { deliveryTimeSlotId: "Choose a delivery time slot." },
      };
    }
    const slot = await db.deliveryTimeSlot.findFirst({
      where: {
        id: slotId,
        deliveryLocationId: location.id,
        isActive: true,
      },
    });
    if (!slot) {
      return {
        ok: false,
        error: "That time slot is no longer available.",
        fieldErrors: { deliveryTimeSlotId: "Choose a delivery time slot." },
      };
    }
    const dateCheck = validateDeliveryDateForSlot(dateRaw, {
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
    });
    if (!dateCheck.ok) {
      return {
        ok: false,
        error: dateCheck.error,
        fieldErrors: {
          deliveryDate: dateCheck.error,
          deliveryTimeSlotId: dateCheck.error,
        },
      };
    }
    if (slot.maxOrders != null) {
      const prismaDate = isoDateToPrismaDate(dateRaw);
      const used = await db.order.count({
        where: {
          deliveryTimeSlotId: slot.id,
          deliveryDate: prismaDate ?? undefined,
          status: { notIn: ["cancelled", "refunded"] },
        },
      });
      if (used >= slot.maxOrders) {
        return {
          ok: false,
          error: "That time slot is fully booked for the selected date.",
          fieldErrors: { deliveryTimeSlotId: "That time slot is fully booked." },
        };
      }
    }
    deliveryTimeSlotId = slot.id;
    deliveryDate = dateRaw;
  }

  const shippingMethod: "hospital_free" | "standard" | "express" = isHospitalOrClinic
    ? "hospital_free"
    : input.shippingMethod === "express"
      ? "express"
      : "standard";

  const shippingCost = computeShippingCost({
    isGiftCardsOnly: false,
    isHospitalOrClinic,
    freeDelivery: location.freeDelivery,
    shippingMethod,
    merchandiseSubtotal: opts.merchandiseSubtotal,
    freeShippingDiscount: opts.freeShippingDiscount,
  });

  return {
    ok: true,
    shippingCost,
    shippingMethod,
    deliveryLocationId: location.id,
    deliveryTimeSlotId,
    deliveryDate,
    deliveryLocationType: location.type,
    deliveryLocationName: location.name,
    freeDelivery: location.freeDelivery,
  };
}

function fingerprintCart(lines: CheckoutQuoteLine[]): string {
  const payload = lines
    .map(
      (l) =>
        `${l.kind}:${l.variantId ?? "gc"}:${l.quantity}:${l.price}:${l.packGroupId ?? ""}:${l.setGroupId ?? ""}`
    )
    .sort()
    .join("|");
  return createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

function hashQuote(parts: Record<string, string | number | undefined>): string {
  const payload = Object.keys(parts)
    .sort()
    .map((k) => `${k}=${parts[k] ?? ""}`)
    .join("&");
  return createHash("sha256").update(payload).digest("hex").slice(0, 40);
}

export async function buildCheckoutQuote(
  db: Db,
  input: {
    cartItems: unknown;
    promoCode?: string | null;
    giftCardCode?: string | null;
    /** When true, apply the customer's redeemable loyalty balance. */
    redeemLoyalty?: boolean;
    customerId?: string | null;
    phase2?: ShippingInput | null;
    email?: string | null;
  }
): Promise<{ ok: true; quote: CheckoutQuote } | { ok: false; error: string; fieldErrors?: Record<string, string> }> {
  const repriced = await repriceCart(db, input.cartItems);
  if (!repriced.ok) return repriced;

  const { lines, hasProducts, hasGiftCards } = repriced;
  const isGiftCardsOnly = hasGiftCards && !hasProducts;
  const subtotal = roundMoney(
    lines.reduce((sum, line) => sum + line.price * line.quantity, 0)
  );

  const promoCode = (input.promoCode ?? "").trim().toUpperCase() || undefined;
  const giftCardCode =
    (input.giftCardCode ?? "").trim().toUpperCase() || undefined;

  if (promoCode && giftCardCode) {
    const message = "Promo codes and gift cards cannot be used together.";
    return {
      ok: false,
      error: message,
      fieldErrors: { promoCode: message, giftCardCode: message },
    };
  }

  let discountAmount = 0;
  let discountType: DiscountType | undefined;
  let freeShippingDiscount = false;

  if (promoCode) {
    const resolved = await resolveDiscountCode(db, promoCode, subtotal);
    if ("error" in resolved) {
      const message = resolved.error || "That discount code is not valid.";
      return { ok: false, error: message, fieldErrors: { promoCode: message } };
    }
    discountType = resolved.discount.type;
    // Shipping not known yet for free_shipping amount; amount applied after shipping resolve.
    if (resolved.discount.type === "free_shipping") {
      freeShippingDiscount = true;
      discountAmount = 0;
    } else {
      discountAmount = computeDiscountAmount(
        resolved.discount.type,
        Number(resolved.discount.value),
        subtotal,
        0
      );
    }
  }

  if (giftCardCode && isGiftCardsOnly) {
    return {
      ok: false,
      error: "Gift cards cannot be purchased with a gift card.",
      fieldErrors: { giftCardCode: "Gift cards cannot be purchased with a gift card." },
    };
  }

  const shippingInput = input.phase2 ?? {};
  const shippingResolved = await resolveShipping(db, shippingInput, {
    merchandiseSubtotal: Math.max(0, subtotal - discountAmount),
    freeShippingDiscount,
    isGiftCardsOnly,
  });
  if (!shippingResolved.ok) return shippingResolved;

  let shippingCost = shippingResolved.shippingCost;
  if (freeShippingDiscount) {
    discountAmount = shippingCost;
    shippingCost = 0;
  }

  let loyaltyPointsBalance = 0;
  let loyaltyPointsRedeemed = 0;
  let loyaltyDiscountAmount = 0;
  if (input.customerId) {
    const customer = await db.customer.findUnique({
      where: { id: input.customerId },
      select: { loyaltyPoints: true },
    });
    loyaltyPointsBalance = customer?.loyaltyPoints ?? 0;
  }

  // Loyalty applies after promo, before gift card (whole-dollar credits).
  if (input.redeemLoyalty) {
    if (!input.customerId) {
      return {
        ok: false,
        error: "Sign in to use loyalty points.",
        fieldErrors: { loyalty: "Sign in to use loyalty points." },
      };
    }
    if (loyaltyPointsBalance < MIN_REDEEM_POINTS) {
      return {
        ok: false,
        error: `You need at least ${MIN_REDEEM_POINTS} points to redeem.`,
        fieldErrors: {
          loyalty: `You need at least ${MIN_REDEEM_POINTS} points to redeem.`,
        },
      };
    }
    const afterPromo = Math.max(0, subtotal - discountAmount) + shippingCost;
    loyaltyPointsRedeemed = maxRedeemablePoints(loyaltyPointsBalance, afterPromo);
    loyaltyDiscountAmount = pointsToCad(loyaltyPointsRedeemed);
    if (loyaltyPointsRedeemed <= 0 || loyaltyDiscountAmount <= 0) {
      return {
        ok: false,
        error: "No loyalty credit applies to this order.",
        fieldErrors: { loyalty: "No loyalty credit applies to this order." },
      };
    }
  }

  let giftCardAmount = 0;
  let giftCardBalance = 0;
  if (giftCardCode && hasProducts) {
    const resolved = await resolveGiftCard(db, giftCardCode);
    if ("error" in resolved) {
      const message = resolved.error || "That gift card is not valid.";
      return { ok: false, error: message, fieldErrors: { giftCardCode: message } };
    }
    giftCardBalance = roundMoney(Number(resolved.card.balance));
    const afterLoyalty = Math.max(
      0,
      subtotal - discountAmount - loyaltyDiscountAmount
    );
    giftCardAmount = Math.min(giftCardBalance, afterLoyalty + shippingCost);
    giftCardAmount = roundMoney(giftCardAmount);
  }

  const merchandise = Math.max(
    0,
    subtotal - discountAmount - loyaltyDiscountAmount - giftCardAmount
  );
  const taxRatePercent = await loadTaxRatePercent(db);
  const tax = computeTaxAmount(merchandise + shippingCost, taxRatePercent);
  const total = roundMoney(Math.max(0, merchandise + shippingCost + tax));
  const cartFingerprint = fingerprintCart(lines);
  const quoteHash = hashQuote({
    cartFingerprint,
    subtotal,
    discountAmount,
    giftCardAmount,
    loyaltyPointsRedeemed,
    loyaltyDiscountAmount,
    shippingCost,
    tax,
    total,
    promoCode,
    giftCardCode,
    email: (input.email ?? "").trim().toLowerCase(),
  });

  return {
    ok: true,
    quote: {
      lines,
      subtotal,
      discountAmount: roundMoney(discountAmount),
      giftCardAmount,
      giftCardBalance,
      loyaltyPointsRedeemed,
      loyaltyDiscountAmount: roundMoney(loyaltyDiscountAmount),
      loyaltyPointsBalance,
      shippingCost,
      tax,
      total,
      taxRatePercent,
      currency: "CAD",
      promoCode,
      giftCardCode,
      discountType,
      hasProducts,
      hasGiftCards,
      deliveryLocationId: shippingResolved.deliveryLocationId,
      deliveryTimeSlotId: shippingResolved.deliveryTimeSlotId,
      deliveryDate: shippingResolved.deliveryDate,
      shippingMethod: shippingResolved.shippingMethod,
      quoteHash,
      cartFingerprint,
    },
  };
}

/**
 * Single-statement conditional debit (Neon HTTP-safe; no Prisma updateMany txn).
 */
export async function redeemGiftCardAtomic(
  db: Db,
  code: string,
  amount: number
): Promise<boolean> {
  if (amount <= 0) return true;
  const normalized = code.trim().toUpperCase();
  const debit = roundMoney(amount);
  const rows = await db.$executeRaw`
    UPDATE "GiftCard"
    SET
      balance = balance - ${debit},
      status = CASE
        WHEN balance - ${debit} <= 0 THEN CAST('disabled' AS "GiftCardStatus")
        ELSE status
      END,
      "updatedAt" = NOW()
    WHERE code = ${normalized}
      AND status = CAST('active' AS "GiftCardStatus")
      AND balance >= ${debit}
  `;
  return rows === 1;
}

/** Reverse a successful redeem if order creation fails after debit. */
export async function creditGiftCardAtomic(
  db: Db,
  code: string,
  amount: number
): Promise<void> {
  if (amount <= 0) return;
  const normalized = code.trim().toUpperCase();
  const credit = roundMoney(amount);
  await db.$executeRaw`
    UPDATE "GiftCard"
    SET
      balance = balance + ${credit},
      status = CAST('active' AS "GiftCardStatus"),
      "updatedAt" = NOW()
    WHERE code = ${normalized}
  `;
}

export async function incrementDiscountUsageAtomic(
  db: Db,
  code: string
): Promise<boolean> {
  const normalized = code.trim().toUpperCase();
  const rows = await db.$executeRaw`
    UPDATE "DiscountCode"
    SET "usedCount" = "usedCount" + 1
    WHERE code = ${normalized}
      AND "isActive" = true
      AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")
  `;
  return rows === 1;
}

type SqlClient = Pick<PrismaClient, "$executeRaw">;

/** Conditional stock decrement — refuses oversell in one statement. */
export async function reserveVariantStockAtomic(
  db: SqlClient,
  variantId: string,
  quantity: number
): Promise<boolean> {
  if (quantity <= 0) return false;
  const rows = await db.$executeRaw`
    UPDATE "ProductVariant"
    SET "inventoryQty" = "inventoryQty" - ${quantity},
        "updatedAt" = NOW()
    WHERE id = ${variantId}
      AND "inventoryQty" >= ${quantity}
  `;
  return rows === 1;
}

export type { SanitizedCartItem };
