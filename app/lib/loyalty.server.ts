import type { PrismaClient } from "@prisma/client";
import { normalizeEmail } from "~/lib/validation";

type Db = PrismaClient;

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

/** 1 point per whole CAD dollar of merchandise subtotal. */
export function pointsForSubtotal(subtotal: number): number {
  return Math.max(0, Math.floor(Number(subtotal) || 0));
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
  }
): Promise<number> {
  const points = pointsForSubtotal(opts.subtotal);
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
