import type { PrismaClient } from "@prisma/client";
import { pointsForOrderEarn } from "~/lib/loyalty";
import { normalizeEmail } from "~/lib/validation";

export {
  cadToPoints,
  maxRedeemablePoints,
  MIN_REDEEM_POINTS,
  POINTS_PER_CAD,
  pointsForOrderEarn,
  pointsForSubtotal,
  pointsToCad,
  redeemProgress,
} from "~/lib/loyalty";

type Db = PrismaClient;
type SqlClient = Pick<PrismaClient, "$executeRaw">;

/**
 * Prefer signed-in session, then an account whose email matches the order email.
 * Never trust a bare client-supplied customer id without email binding.
 */
export async function resolveLoyaltyCustomerId(
  db: Db,
  opts: {
    sessionCustomerId?: string | null;
    phase1CustomerId?: string | null;
    email?: string | null;
  }
): Promise<string | null> {
  if (opts.sessionCustomerId) return opts.sessionCustomerId;

  const email = normalizeEmail(opts.email ?? "");
  if (!email) return null;

  const byEmail = await db.customer.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!byEmail) return null;

  // Accept phase1 id only when it matches the email-bound account.
  if (opts.phase1CustomerId && opts.phase1CustomerId !== byEmail.id) {
    return byEmail.id;
  }

  return byEmail.id;
}

/**
 * Credit loyalty for an order once. Safe if checkout API and Stripe webhook both run.
 */
export async function awardOrderLoyaltyPoints(
  db: Db,
  opts: {
    customerId: string;
    orderId: string;
    orderNumber: string;
    subtotal: number;
    discountAmount?: number;
    giftCardAmount?: number;
    loyaltyDiscountAmount?: number;
  }
): Promise<number> {
  const points = pointsForOrderEarn({
    subtotal: opts.subtotal,
    discountAmount: opts.discountAmount,
    giftCardAmount: opts.giftCardAmount,
    loyaltyDiscountAmount: opts.loyaltyDiscountAmount,
  });
  if (points <= 0) return 0;

  const alreadyAwarded = await db.loyaltyLedger.findFirst({
    where: { orderId: opts.orderId, points: { gt: 0 } },
    select: { id: true },
  });
  if (alreadyAwarded) return 0;

  await db.customer.update({
    where: { id: opts.customerId },
    data: { loyaltyPoints: { increment: points } },
  });

  try {
    await db.loyaltyLedger.create({
      data: {
        customerId: opts.customerId,
        points,
        reason: `Order ${opts.orderNumber}`,
        orderId: opts.orderId,
      },
    });
  } catch (error) {
    // Concurrent award (checkout + webhook): roll back the points bump when possible.
    const duplicate = await db.loyaltyLedger.findFirst({
      where: { orderId: opts.orderId, points: { gt: 0 } },
      select: { id: true },
    });
    if (duplicate) {
      await db.customer.update({
        where: { id: opts.customerId },
        data: { loyaltyPoints: { decrement: points } },
      });
      return 0;
    }
    throw error;
  }

  return points;
}

/** Conditionally debit loyalty points (Neon HTTP–safe single statement). */
export async function debitLoyaltyPointsAtomic(
  db: SqlClient,
  customerId: string,
  points: number
): Promise<boolean> {
  const amount = Math.floor(points);
  if (amount <= 0) return true;
  const rows = await db.$executeRaw`
    UPDATE "Customer"
    SET "loyaltyPoints" = "loyaltyPoints" - ${amount}
    WHERE id = ${customerId}
      AND "loyaltyPoints" >= ${amount}
  `;
  return rows === 1;
}

/** Credit points back if order create fails after a successful debit. */
export async function creditLoyaltyPointsAtomic(
  db: SqlClient,
  customerId: string,
  points: number
): Promise<void> {
  const amount = Math.floor(points);
  if (amount <= 0) return;
  await db.$executeRaw`
    UPDATE "Customer"
    SET "loyaltyPoints" = "loyaltyPoints" + ${amount}
    WHERE id = ${customerId}
  `;
}

export async function recordLoyaltyRedemptionLedger(
  db: Db,
  opts: {
    customerId: string;
    points: number;
    orderId: string;
    orderNumber: string;
  }
): Promise<void> {
  const points = Math.floor(opts.points);
  if (points <= 0) return;
  await db.loyaltyLedger.create({
    data: {
      customerId: opts.customerId,
      points: -points,
      reason: `Redeemed on order ${opts.orderNumber}`,
      orderId: opts.orderId,
    },
  });
}
