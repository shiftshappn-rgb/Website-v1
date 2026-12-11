import type { Route } from "./+types/api-checkout-quote";
import { tryDb } from "~/db.server";
import { buildCheckoutQuote } from "~/lib/checkout-pricing.server";
import { assertSameOrigin, rateLimit } from "~/lib/checkout-security.server";
import { getCustomer } from "~/lib/session.server";

function json(body: unknown, init?: { status?: number }) {
  return Response.json(body, init);
}

/** Preview promo / gift-card / loyalty amounts for the checkout order summary. */
export async function action({ request }: Route.ActionArgs) {
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return json({ error: origin.error }, { status: 403 });
  }

  const db = tryDb();
  if (!db) return json({ error: "Store unavailable" }, { status: 503 });

  const limited = await rateLimit(request, "checkout-quote", {
    limit: 40,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return json({ error: limited.error }, { status: 429 });
  }

  const formData = await request.formData();
  let cartItems: unknown = [];
  try {
    cartItems = JSON.parse(String(formData.get("cart") ?? "[]"));
  } catch {
    return json({ error: "Invalid cart data" }, { status: 400 });
  }

  const promoCode = String(formData.get("discountCode") ?? "")
    .trim()
    .toUpperCase();
  const giftCardCode = String(formData.get("giftCardCode") ?? "")
    .trim()
    .toUpperCase();
  const redeemLoyalty = String(formData.get("redeemLoyalty") ?? "") === "1";

  const sessionCustomer = await getCustomer(request);

  if (!promoCode && !giftCardCode && !redeemLoyalty) {
    return json({ error: "Enter a promo, gift card, or apply loyalty points." }, { status: 400 });
  }

  const quoted = await buildCheckoutQuote(db, {
    cartItems,
    promoCode: promoCode || undefined,
    giftCardCode: giftCardCode || undefined,
    redeemLoyalty: redeemLoyalty && Boolean(sessionCustomer?.id),
    customerId: sessionCustomer?.id ?? null,
    phase2: null,
  });

  if (!quoted.ok) {
    return json(
      { error: quoted.error, fieldErrors: quoted.fieldErrors },
      { status: 400 }
    );
  }

  const quote = quoted.quote;
  return json({
    success: true,
    promoCode: quote.promoCode ?? "",
    discountAmount: quote.discountAmount,
    giftCardCode: quote.giftCardCode ?? "",
    giftCardAmount: quote.giftCardAmount,
    giftCardBalance: quote.giftCardBalance,
    loyaltyPointsRedeemed: quote.loyaltyPointsRedeemed,
    loyaltyDiscountAmount: quote.loyaltyDiscountAmount,
    loyaltyPointsBalance: quote.loyaltyPointsBalance,
    subtotal: quote.subtotal,
    tax: quote.tax,
    total: quote.total,
    taxRatePercent: quote.taxRatePercent,
  });
}
