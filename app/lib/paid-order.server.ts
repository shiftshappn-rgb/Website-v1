import { randomInt } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { runWithDbTransaction } from "~/db.server";
import { reserveVariantStockAtomic } from "~/lib/checkout-pricing.server";
import {
  formatDeliveryDateLabel,
  prismaDateToIso,
} from "~/lib/delivery-schedule";
import {
  sendNewOrderNotificationEmail,
  sendOrderConfirmationEmail,
} from "~/lib/email.server";
import { resolveReviewTargetsFromOrder } from "~/lib/review-targets.server";
import { groupOrderLines } from "~/lib/order-line-groups";
import { formatCurrency } from "~/lib/utils";

function generateDeliveryCode(): string {
  return String(randomInt(100000, 1000000));
}

type Db = PrismaClient;

export type PaidOrderLine = {
  kind: "product" | "gift_card";
  variantId?: string | null;
  quantity: number;
  price: number;
  productName: string;
  variantLabel: string;
};

export type RecordPaidOrderInput = {
  orderNumber: string;
  email: string;
  customerId?: string | null;
  subtotal: number;
  shipping: number;
  tax: number;
  total: number;
  currency?: string;
  discountAmount?: number;
  giftCardAmount?: number;
  loyaltyPointsRedeemed?: number;
  loyaltyDiscountAmount?: number;
  promoCode?: string | null;
  giftCardCode?: string | null;
  idempotencyKey?: string | null;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  shippingAddress: Prisma.InputJsonValue;
  billingAddress?: Prisma.InputJsonValue | null;
  deliveryLocationId?: string | null;
  deliveryTimeSlotId?: string | null;
  deliveryDate?: Date | null;
  shippingMethod?: string | null;
  shippingCost?: number;
  items: PaidOrderLine[];
};

function blankToNull(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

function isUniqueConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export function parseOrderAddress(value: unknown): Record<string, string> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    } catch {
      return {};
    }
    return {};
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, string>;
  }
  return {};
}

export async function recordPaidOrder(db: Db, input: RecordPaidOrderInput) {
  const stripeSessionId = blankToNull(input.stripeSessionId);
  const stripePaymentIntentId = blankToNull(input.stripePaymentIntentId);
  const idempotencyKey = blankToNull(input.idempotencyKey);
  const deliveryLocationId = blankToNull(input.deliveryLocationId);
  const deliveryTimeSlotId = blankToNull(input.deliveryTimeSlotId);

  try {
    // Neon HTTP rejects nested writes / $transaction. Create order, then lines,
    // then inventory updates as separate single-statement queries.
    const hasPhysicalItems = input.items.some((item) => item.kind === "product");
    const deliveryCode = hasPhysicalItems ? generateDeliveryCode() : null;
    const deliveryCodeIssuedAt = hasPhysicalItems ? new Date() : null;

    const order = await runWithDbTransaction(db, async (tx) => {
      const created = await tx.order.create({
        data: {
          orderNumber: input.orderNumber,
          email: input.email,
          customerId: blankToNull(input.customerId),
          subtotal: input.subtotal,
          shipping: input.shipping,
          tax: input.tax,
          total: input.total,
          currency: input.currency ?? "CAD",
          discountAmount: input.discountAmount ?? 0,
          giftCardAmount: input.giftCardAmount ?? 0,
          loyaltyPointsRedeemed: input.loyaltyPointsRedeemed ?? 0,
          loyaltyDiscountAmount: input.loyaltyDiscountAmount ?? 0,
          promoCode: blankToNull(input.promoCode),
          giftCardCode: blankToNull(input.giftCardCode),
          idempotencyKey,
          stripeSessionId,
          stripePaymentIntentId,
          status: "received",
          deliveryCode,
          deliveryCodeIssuedAt,
          shippingAddress: input.shippingAddress,
          billingAddress: input.billingAddress ?? undefined,
          deliveryLocationId,
          deliveryTimeSlotId,
          deliveryDate: input.deliveryDate ?? undefined,
          shippingMethod: blankToNull(input.shippingMethod),
          shippingCost: input.shippingCost ?? input.shipping,
        },
      });

      for (const item of input.items) {
        if (item.kind === "product" && item.quantity <= 0) {
          throw new Error("Invalid order quantity.");
        }
        await tx.orderItem.create({
          data: {
            orderId: created.id,
            lineType: item.kind === "gift_card" ? "gift_card" : "product",
            productVariantId:
              item.kind === "product" ? blankToNull(item.variantId) : null,
            quantity: item.quantity,
            priceAtPurchase: item.price,
            productName: item.productName,
            variantLabel: item.variantLabel || "—",
          },
        });
      }

      for (const item of input.items) {
        if (item.kind !== "product" || !blankToNull(item.variantId)) continue;
        const reserved = await reserveVariantStockAtomic(
          tx,
          item.variantId!,
          item.quantity
        );
        if (!reserved) {
          throw new Error(
            `Insufficient stock while reserving ${item.productName}.`
          );
        }
      }

      return tx.order.findUniqueOrThrow({
        where: { id: created.id },
        include: { items: true },
      });
    });

    return { order, alreadyExisted: false as const };
  } catch (error) {
    if (isUniqueConflict(error)) {
      if (stripeSessionId) {
        const order = await db.order.findUnique({
          where: { stripeSessionId },
          include: { items: true },
        });
        if (order) return { order, alreadyExisted: true as const };
      }
      if (stripePaymentIntentId) {
        const order = await db.order.findUnique({
          where: { stripePaymentIntentId },
          include: { items: true },
        });
        if (order) return { order, alreadyExisted: true as const };
      }
      if (idempotencyKey) {
        const order = await db.order.findUnique({
          where: { idempotencyKey },
          include: { items: true },
        });
        if (order) return { order, alreadyExisted: true as const };
      }
    }
    throw error;
  }
}

function formatClockTime(time: string) {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const period = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${period}`;
}

function timeWindowLabel(slot: { label: string; startTime: string; endTime: string } | null) {
  if (!slot) return null;
  return `${slot.label} (${formatClockTime(slot.startTime)} – ${formatClockTime(slot.endTime)})`;
}

function shippingMethodLabel(method: string | null | undefined) {
  switch (method) {
    case "hospital_free":
      return "Free Shift Drop";
    case "express":
      return "Express shipping";
    case "standard":
      return "Standard shipping";
    default:
      return method?.trim() || null;
  }
}

function readShippingAddress(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const addr = value as Record<string, unknown>;
  const pick = (key: string) => {
    const raw = addr[key];
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  };
  return {
    name: pick("name"),
    line1: pick("line1"),
    line2: pick("line2"),
    city: pick("city"),
    province: pick("province"),
    postalCode: pick("postalCode"),
    country: pick("country"),
    phone: pick("phone"),
  };
}

/**
 * Mark order refunded (once) and restore inventory / disable gift cards.
 * Safe if admin refund and `charge.refunded` webhook race.
 */
export async function applyOrderRefundSideEffects(
  db: Db,
  orderId: string
): Promise<boolean> {
  // Conditional status flip — safe under Neon HTTP (no updateMany txn).
  const claimed = await db.$executeRaw`
    UPDATE "Order"
    SET status = CAST('refunded' AS "OrderStatus")
    WHERE id = ${orderId}
      AND status <> CAST('refunded' AS "OrderStatus")
  `;
  if (claimed !== 1) return false;

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) return true;

  for (const item of order.items) {
    if (item.lineType === "product" && item.productVariantId) {
      await db.productVariant.update({
        where: { id: item.productVariantId },
        data: { inventoryQty: { increment: item.quantity } },
      });
    }
  }

  const giftCards = await db.giftCard.findMany({
    where: { orderId: order.id },
    select: { id: true },
  });
  for (const card of giftCards) {
    await db.giftCard.update({
      where: { id: card.id },
      data: { status: "disabled", balance: 0 },
    });
  }

  return true;
}

export async function deliverOrderConfirmation(db: Db, orderId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      deliveryLocation: true,
      deliveryTimeSlot: true,
    },
  });

  if (!order?.email) return false;

  const isGiftCardsOnly =
    order.items.length > 0 && order.items.every((item) => item.lineType === "gift_card");
  const isDrop =
    !isGiftCardsOnly &&
    (order.deliveryLocation?.type === "hospital" ||
      order.deliveryLocation?.type === "clinic");

  try {
    const reviewTargets = await resolveReviewTargetsFromOrder(db, order.items);

    const deliveryDateIso = isGiftCardsOnly
      ? null
      : prismaDateToIso(order.deliveryDate);
    const shippingAddress = isGiftCardsOnly
      ? null
      : readShippingAddress(order.shippingAddress);

    const emailDetails = {
      orderNumber: order.orderNumber,
      total: formatCurrency(Number(order.total)),
      deliveryCode: isGiftCardsOnly ? null : order.deliveryCode,
      siteName: isGiftCardsOnly ? null : order.deliveryLocation?.name ?? null,
      deliveryDate: deliveryDateIso
        ? formatDeliveryDateLabel(deliveryDateIso)
        : null,
      timeWindow: isGiftCardsOnly ? null : timeWindowLabel(order.deliveryTimeSlot),
      shippingMethod: isGiftCardsOnly
        ? null
        : shippingMethodLabel(order.shippingMethod),
      shippingAddress,
      items: groupOrderLines(
        order.items.map((item) => ({
          productName: item.productName,
          variantLabel: item.variantLabel,
          quantity: item.quantity,
          priceAtPurchase: Number(item.priceAtPurchase),
        }))
      ).flatMap((group) => {
        if (group.kind === "bundle") {
          return [
            {
              name: `Bundle: ${group.name}`,
              quantity: 1,
              price: formatCurrency(group.total),
            },
            ...group.lines.map((line) => ({
              name: `  · ${line.pieceName} (${line.variantLabel})`,
              quantity: line.quantity,
              price: formatCurrency(line.priceAtPurchase * line.quantity),
            })),
          ];
        }
        const item = order.items.find(
          (row) =>
            row.productName === group.line.productName &&
            row.variantLabel === group.line.variantLabel
        );
        return [
          {
            name:
              item?.lineType === "gift_card"
                ? group.line.productName
                : `${group.line.productName} (${group.line.variantLabel})`,
            quantity: group.line.quantity,
            price: formatCurrency(group.total),
          },
        ];
      }),
    };

    const [sent] = await Promise.all([
      sendOrderConfirmationEmail({
        ...emailDetails,
        to: order.email,
        tax: formatCurrency(Number(order.tax)),
        taxAmount: Number(order.tax),
        handover: isGiftCardsOnly
          ? "Your e-gift card code(s) are on the way by email. Redeem them at checkout anytime."
          : isDrop
            ? "We bring the order to the site in your chosen window. Someone on the unit receives it. Show your delivery code to confirm handover."
            : "Show your delivery code when you receive your order so we can mark it fulfilled.",
        reviewTargets,
      }),
      sendNewOrderNotificationEmail({
        ...emailDetails,
        orderId: order.id,
        customerEmail: order.email,
      }),
    ]);

    if (!sent) return false;

    await db.order.update({
      where: { id: orderId },
      data: { confirmationSentAt: new Date() },
    });
    return true;
  } catch (error) {
    console.error("[email] Order confirmation failed:", error);
    return false;
  }
}
