import { data } from "react-router";
import type Stripe from "stripe";
import type { Route } from "./+types/api-webhook";
import { tryDb } from "~/db.server";
import { generateGiftCardCode } from "~/lib/commerce.server";
import { sendGiftCardEmail } from "~/lib/email.server";
import { resolveGiftCardFromLabel } from "~/lib/gift-card.server";
import { awardOrderLoyaltyPoints } from "~/lib/loyalty.server";
import {
  applyOrderRefundSideEffects,
  deliverOrderConfirmation,
  recordPaidOrder,
} from "~/lib/paid-order.server";
import { normalizeEmail } from "~/lib/validation";
import { getStripe } from "~/lib/stripe.server";
import { formatCurrency, generateOrderNumber } from "~/lib/utils";

type ProductLine = {
  kind: "product";
  variantId: string;
  quantity: number;
  price: number;
  productName: string;
  variantLabel: string;
};

type GiftCardLine = {
  kind: "gift_card";
  amount: number;
  quantity: number;
  recipientEmail?: string;
  giftNote?: string;
};

type CheckoutLine = ProductLine | GiftCardLine;

type LegacyProductLine = {
  variantId: string;
  quantity: number;
  price: number;
  productName: string;
  variantLabel: string;
};

function normalizeCheckoutLine(
  item: CheckoutLine | LegacyProductLine
): CheckoutLine {
  if ("kind" in item && item.kind) return item;
  return {
    kind: "product",
    variantId: item.variantId,
    quantity: item.quantity,
    price: item.price,
    productName: item.productName,
    variantLabel: item.variantLabel,
  };
}

export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") {
    throw data("Method not allowed", { status: 405 });
  }

  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error("[webhook] STRIPE_WEBHOOK_SECRET not configured");
    return data({ error: "Webhook not configured" }, { status: 500 });
  }

  const body = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return data({ error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err) {
    console.error("[webhook] Signature verification failed:", err);
    return data({ error: "Invalid signature" }, { status: 400 });
  }

  const db = tryDb();
  if (!db) {
    return data({ error: "Database unavailable" }, { status: 503 });
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      await handleCheckoutCompleted(db, session);
      break;
    }
    case "payment_intent.succeeded": {
      const paymentIntent = event.data.object as Stripe.PaymentIntent;
      await handlePaymentIntentSucceeded(db, paymentIntent);
      break;
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      await handleChargeRefunded(db, charge);
      break;
    }
    default:
      break;
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

async function handleCheckoutCompleted(
  db: NonNullable<ReturnType<typeof tryDb>>,
  session: Stripe.Checkout.Session
) {
  const existing = await db.order.findFirst({
    where: { stripeSessionId: session.id },
  });
  if (existing) return;

  const metadata = session.metadata ?? {};
  const lineItemsRaw = metadata.lineItems;
  if (!lineItemsRaw) {
    console.error("[webhook] Missing lineItems metadata");
    return;
  }

  const lineItems = (JSON.parse(lineItemsRaw) as Array<CheckoutLine | LegacyProductLine>).map(
    normalizeCheckoutLine
  );

  const email = session.customer_details?.email ?? session.customer_email ?? "";
  const shippingAddress = session.collected_information?.shipping_details?.address
    ? {
        line1: session.collected_information.shipping_details.address.line1 ?? "",
        line2: session.collected_information.shipping_details.address.line2 ?? "",
        city: session.collected_information.shipping_details.address.city ?? "",
        province: session.collected_information.shipping_details.address.state ?? "",
        postalCode:
          session.collected_information.shipping_details.address.postal_code ?? "",
        country: session.collected_information.shipping_details.address.country ?? "CA",
      }
    : {
        line1: "",
        city: "",
        province: "",
        postalCode: "",
        country: "CA",
      };

  const subtotal = parseFloat(metadata.subtotal ?? "0");
  const shipping = parseFloat(metadata.shipping ?? "0");
  const tax = parseFloat(metadata.tax ?? "0");
  const total = parseFloat(metadata.total ?? "0");

  const recorded = await recordPaidOrder(db, {
    orderNumber: generateOrderNumber(),
    email,
    subtotal,
    shipping,
    tax,
    total,
    stripeSessionId: session.id,
    stripePaymentIntentId:
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id,
    shippingAddress,
    items: lineItems.map((item) =>
      item.kind === "gift_card"
        ? {
            kind: "gift_card" as const,
            quantity: item.quantity,
            price: item.amount,
            productName: "ShiftsHappn e-gift card",
            variantLabel: item.recipientEmail
              ? `Digital · $${item.amount} · to ${item.recipientEmail}`
              : `Digital · $${item.amount}`,
          }
        : {
            kind: "product" as const,
            variantId: item.variantId,
            quantity: item.quantity,
            price: item.price,
            productName: item.productName,
            variantLabel: item.variantLabel,
          }
    ),
  });
  if (recorded.alreadyExisted) return;
  const order = recorded.order;

  const issuedCodes: Array<{
    code: string;
    amount: number;
    recipientEmail?: string;
    giftNote?: string;
  }> = [];

  for (const item of lineItems) {
    if (item.kind === "product") continue;

    for (let i = 0; i < item.quantity; i++) {
      const code = generateGiftCardCode();
      await db.giftCard.create({
        data: {
          code,
          initialAmount: item.amount,
          balance: item.amount,
          purchaserEmail: email || null,
          recipientEmail: item.recipientEmail ?? null,
          note: item.giftNote ?? null,
          source: "purchase",
          orderId: order.id,
        },
      });
      issuedCodes.push({
        code,
        amount: item.amount,
        recipientEmail: item.recipientEmail,
        giftNote: item.giftNote,
      });
    }
  }

  const discountCode = metadata.discountCode?.trim();
  if (discountCode) {
    const promo = await db.discountCode.findUnique({
      where: { code: discountCode },
      select: { id: true },
    });
    if (promo) {
      await db.discountCode.update({
        where: { id: promo.id },
        data: { usedCount: { increment: 1 } },
      });
    }
  }

  const giftCardCode = metadata.giftCardCode?.trim();
  const giftCardAmount = parseFloat(metadata.giftCardAmount ?? "0");
  if (giftCardCode && giftCardAmount > 0) {
    const card = await db.giftCard.findUnique({ where: { code: giftCardCode } });
    if (card) {
      const nextBalance = Math.max(0, Number(card.balance) - giftCardAmount);
      await db.giftCard.update({
        where: { id: card.id },
        data: {
          balance: nextBalance,
          ...(nextBalance <= 0 ? { status: "disabled" as const } : {}),
        },
      });
    }
  }

  // Earn points when the order email matches an account (idempotent vs checkout API).
  const loyaltyEmail = normalizeEmail(email ?? "");
  if (loyaltyEmail) {
    const customer = await db.customer.findUnique({
      where: { email: loyaltyEmail },
      select: { id: true },
    });
    if (customer) {
      if (!order.customerId) {
        await db.order.update({
          where: { id: order.id },
          data: { customerId: customer.id },
        });
      }
      await awardOrderLoyaltyPoints(db, {
        customerId: customer.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        subtotal,
      });
    }
  }

  if (email) {
    await deliverOrderConfirmation(db, order.id);
  }

  const giftFromLabel = await resolveGiftCardFromLabel(db, email);

  for (const issued of issuedCodes) {
    if (issued.recipientEmail) {
      await sendGiftCardEmail({
        to: issued.recipientEmail,
        code: issued.code,
        amount: formatCurrency(issued.amount),
        note: issued.giftNote,
        fromLabel: giftFromLabel,
        isRecipient: true,
        bcc: email || undefined,
      });
      if (email && email !== issued.recipientEmail) {
        await sendGiftCardEmail({
          to: email,
          code: issued.code,
          amount: formatCurrency(issued.amount),
          note: issued.giftNote,
          isRecipient: false,
        });
      }
    } else if (email) {
      await sendGiftCardEmail({
        to: email,
        code: issued.code,
        amount: formatCurrency(issued.amount),
        note: issued.giftNote,
        isRecipient: false,
      });
    }
  }
}

/** Idempotent backup — primary order creation is `/checkout/payment` place-order. */
async function handlePaymentIntentSucceeded(
  db: NonNullable<ReturnType<typeof tryDb>>,
  paymentIntent: Stripe.PaymentIntent
) {
  const existing = await db.order.findFirst({
    where: { stripePaymentIntentId: paymentIntent.id },
    select: { id: true, orderNumber: true },
  });
  if (existing) return;

  console.warn(
    `[webhook] payment_intent.succeeded with no matching order yet: ${paymentIntent.id}`
  );
}

async function handleChargeRefunded(
  db: NonNullable<ReturnType<typeof tryDb>>,
  charge: Stripe.Charge
) {
  const paymentIntentId =
    typeof charge.payment_intent === "string"
      ? charge.payment_intent
      : charge.payment_intent?.id;

  if (!paymentIntentId) return;

  const order = await db.order.findFirst({
    where: { stripePaymentIntentId: paymentIntentId },
    select: { id: true, status: true },
  });

  if (!order || order.status === "refunded") return;

  await applyOrderRefundSideEffects(db, order.id);
}
