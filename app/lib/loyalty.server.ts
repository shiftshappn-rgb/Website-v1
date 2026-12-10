import type { PrismaClient } from "@prisma/client";
import { normalizeEmail } from "~/lib/validation";

type Db = PrismaClient;

/**
 * Prefer session, then checkout phase1 id, then account matching the order email.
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

  if (opts.phase1CustomerId) {
    const fromPhase1 = await db.customer.findUnique({
      where: { id: opts.phase1CustomerId },
      select: { id: true },
    });
    if (fromPhase1) return fromPhase1.id;
  }

  const email = normalizeEmail(opts.email ?? "");
  if (!email) return null;

  const byEmail = await db.customer.findUnique({
    where: { email },
    select: { id: true },
  });
  return byEmail?.id ?? null;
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
  await db.loyaltyLedger.create({
    data: {
      customerId: opts.customerId,
      points,
      reason: `Order ${opts.orderNumber}`,
      orderId: opts.orderId,
    },
  });
  return points;
}
