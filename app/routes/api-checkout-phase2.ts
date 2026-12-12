import type { Route } from "./+types/api-checkout-phase2";
import { tryDb } from "~/db.server";
import { buildCheckoutQuote } from "~/lib/checkout-pricing.server";
import { assertSameOrigin } from "~/lib/checkout-security.server";
import { validatePhase2Fields } from "~/lib/checkout-validation";
import { getCustomer } from "~/lib/session.server";

function json(body: unknown, init?: { status?: number }) {
  return Response.json(body, init);
}

export async function action({ request }: Route.ActionArgs) {
  const origin = assertSameOrigin(request);
  if (!origin.ok) return json({ error: origin.error }, { status: 403 });

  const db = tryDb();
  if (!db) return json({ error: "Store unavailable" }, { status: 503 });

  const formData = await request.formData();
  const isGiftCardsOnly = String(formData.get("isGiftCardsOnly") ?? "") === "1";
  const deliveryLocationId = String(formData.get("deliveryLocationId") ?? "");
  const deliveryLocationType = String(formData.get("deliveryLocationType") ?? "");
  const deliveryLocationName = String(formData.get("deliveryLocationName") ?? "");
  const deliveryTimeSlotId = String(formData.get("deliveryTimeSlotId") ?? "");
  const deliveryTimeSlotLabel = String(formData.get("deliveryTimeSlotLabel") ?? "");
  const deliveryDate = String(formData.get("deliveryDate") ?? "").trim();
  const shippingMethod = String(formData.get("shippingMethod") ?? "standard");
  let cartItems: unknown = [];
  try {
    cartItems = JSON.parse(String(formData.get("cartItems") ?? "[]"));
  } catch {
    return json({ error: "Invalid cart data" }, { status: 400 });
  }
  const promoCode = String(formData.get("promoCode") ?? "") || undefined;
  const giftCardCode = String(formData.get("giftCardCode") ?? "") || undefined;
  const redeemLoyalty = String(formData.get("redeemLoyalty") ?? "") === "1";
  const email = String(formData.get("email") ?? "");
  const sessionCustomer = await getCustomer(request);

  let billingAddress: Record<string, string> = {};
  try {
    billingAddress = JSON.parse(String(formData.get("billingAddress") ?? "{}"));
  } catch {
    billingAddress = {};
  }

  const phase2Check = validatePhase2Fields({
    isGiftCardsOnly,
    deliveryLocationId,
    deliveryLocationType,
    deliveryTimeSlotId,
    deliveryDate,
    shippingMethod,
    billingAddress,
  });
  if (Object.keys(phase2Check.fieldErrors).length > 0) {
    return json(
      {
        error: Object.values(phase2Check.fieldErrors)[0],
        fieldErrors: phase2Check.fieldErrors,
      },
      { status: 400 }
    );
  }

  const billingWithPhone =
    phase2Check.phone && !phase2Check.address
      ? { ...billingAddress, phone: phase2Check.phone }
      : phase2Check.address ?? billingAddress;

  const quoted = await buildCheckoutQuote(db, {
    cartItems,
    promoCode,
    giftCardCode,
    redeemLoyalty: redeemLoyalty && Boolean(sessionCustomer?.id),
    customerId: sessionCustomer?.id ?? null,
    email,
    phase2: {
      deliveryLocationId,
      deliveryLocationType,
      deliveryTimeSlotId,
      deliveryDate: deliveryDate || undefined,
      shippingMethod,
      isGiftCardsOnly,
    },
  });
  if (!quoted.ok) {
    return json(
      { error: quoted.error, fieldErrors: quoted.fieldErrors },
      { status: 400 }
    );
  }

  return json({
    success: true,
    redirectTo: "/checkout/payment",
    giftCardCode: quoted.quote.giftCardCode ?? "",
    giftCardAmount: quoted.quote.giftCardAmount,
    giftCardBalance: quoted.quote.giftCardBalance,
    discountAmount: quoted.quote.discountAmount,
    promoCode: quoted.quote.promoCode ?? "",
    loyaltyPointsRedeemed: quoted.quote.loyaltyPointsRedeemed,
    loyaltyDiscountAmount: quoted.quote.loyaltyDiscountAmount,
    phase2Data: {
      deliveryLocationId: quoted.quote.deliveryLocationId ?? deliveryLocationId,
      deliveryTimeSlotId: quoted.quote.deliveryTimeSlotId ?? deliveryTimeSlotId,
      deliveryDate: quoted.quote.deliveryDate ?? (deliveryDate || undefined),
      shippingMethod: quoted.quote.shippingMethod,
      shippingCost: quoted.quote.shippingCost,
      billingAddress: billingWithPhone,
      deliveryLocationName: deliveryLocationName || undefined,
      deliveryLocationType: deliveryLocationType || undefined,
      deliveryTimeSlotLabel: deliveryTimeSlotLabel || undefined,
    },
  });
}
