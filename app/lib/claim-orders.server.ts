import type { PrismaClient } from "@prisma/client";

/**
 * Attach guest checkout orders (customerId null) to this account when the
 * order email matches. Case-insensitive — guest checkout may not lower-case email.
 */
export async function claimGuestOrdersByEmail(
  db: PrismaClient,
  customerId: string,
  email: string
): Promise<number> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !customerId) return 0;

  // Avoid updateMany — Prisma wraps it in a txn that Neon HTTP rejects.
  const guests = await db.order.findMany({
    where: {
      customerId: null,
      email: { equals: normalized, mode: "insensitive" },
    },
    select: { id: true },
  });

  let count = 0;
  for (const order of guests) {
    await db.order.update({
      where: { id: order.id },
      data: { customerId },
    });
    count += 1;
  }

  return count;
}
