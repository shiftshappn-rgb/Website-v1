import { Link, data } from "react-router";
import type { Route } from "./+types/checkout-success";
import { OrderLineGroups } from "~/components/storefront/OrderLineGroups";
import { tryDb } from "~/db.server";
import { verifyOrderAccessToken } from "~/lib/order-access.server";
import { resolveReviewTargetsFromOrder } from "~/lib/review-targets.server";
import { buildMeta } from "~/lib/seo";
import { getCustomer } from "~/lib/session.server";
import { formatCurrency } from "~/lib/utils";

export function meta({ loaderData }: Route.MetaArgs) {
  return buildMeta({
    title: loaderData?.missing
      ? "Order not found — shiftshappn"
      : "Order confirmed — shiftshappn",
    description: "Your shiftshappn order has been confirmed.",
    path: "/checkout/success",
  });
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id");
  const accessToken = url.searchParams.get("t");

  if (!sessionId) {
    return data(
      {
        order: null,
        sessionId: null,
        missing: true,
        reviewTargets: [] as Array<{ label: string; href: string }>,
      },
      { status: 404 }
    );
  }

  const empty = {
    order: null,
    sessionId,
    missing: false as const,
    reviewTargets: [] as Array<{ label: string; href: string }>,
  };

  const db = tryDb();
  if (!db) return empty;

  try {
    return await loadConfirmedOrder(db, request, sessionId, accessToken, empty);
  } catch (error) {
    console.error("[checkout-success] loading order failed:", error);
    return empty;
  }
}

async function loadConfirmedOrder(
  db: NonNullable<ReturnType<typeof tryDb>>,
  request: Request,
  sessionId: string,
  accessToken: string | null,
  empty: {
    order: null;
    sessionId: string;
    missing: false;
    reviewTargets: Array<{ label: string; href: string }>;
  }
) {

  // Stripe Checkout Session ids are unguessable — allow lookup by that alone.
  if (sessionId.startsWith("cs_")) {
    const order = await db.order.findFirst({
      where: { stripeSessionId: sessionId },
      include: { items: true },
    });
    if (!order) return empty;

    const reviewTargets = await resolveReviewTargetsFromOrder(db, order.items);
    return {
      order: serializeOrder(order),
      sessionId,
      missing: false,
      reviewTargets,
    };
  }

  // Order-number URLs require a signed access token or the owning customer session.
  const candidate = await db.order.findFirst({
    where: { orderNumber: sessionId },
    include: { items: true },
  });

  if (!candidate) return empty;

  const hasToken = verifyOrderAccessToken(candidate.orderNumber, accessToken);
  if (!hasToken) {
    const customer = await getCustomer(request);
    if (!customer || candidate.customerId !== customer.id) {
      return empty;
    }
  }

  const reviewTargets = await resolveReviewTargetsFromOrder(db, candidate.items);

  return {
    order: serializeOrder(candidate),
    sessionId,
    missing: false,
    reviewTargets,
  };
}

function serializeOrder(order: {
  orderNumber: string;
  email: string;
  total: { toString(): string } | number;
  status: string;
  deliveryCode?: string | null;
  items: Array<{
    lineType?: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    priceAtPurchase: { toString(): string } | number;
  }>;
}) {
  const isGiftCardsOnly =
    order.items.length > 0 &&
    order.items.every((item) => (item.lineType ?? "product") === "gift_card");

  return {
    orderNumber: order.orderNumber,
    email: order.email,
    total: Number(order.total),
    status: order.status,
    isGiftCardsOnly,
    deliveryCode: isGiftCardsOnly ? null : order.deliveryCode ?? null,
    items: order.items.map((item) => ({
      productName: item.productName,
      variantLabel: item.variantLabel,
      quantity: item.quantity,
      priceAtPurchase: Number(item.priceAtPurchase),
    })),
  };
}

export default function CheckoutSuccess({ loaderData }: Route.ComponentProps) {
  const { order, reviewTargets, missing } = loaderData;

  if (missing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sand px-4 py-16">
        <div className="w-full max-w-lg text-center">
          <h1 className="mb-3 font-serif text-3xl text-navy">We couldn&apos;t find that order</h1>
          <p className="mb-8 text-charcoal/70">
            This confirmation link is incomplete. If you placed an order, check your confirmation
            email for the order number. Signed-in customers can also find it under Orders.
          </p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              to="/account/orders"
              className="inline-flex items-center justify-center rounded-full bg-navy px-8 py-3 font-medium text-white transition-colors hover:bg-navy/90"
            >
              View my orders
            </Link>
            <Link
              to="/shop"
              className="inline-flex items-center justify-center rounded-full border border-navy px-8 py-3 font-medium text-navy transition-colors hover:bg-navy hover:text-white"
            >
              Continue shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-sand px-4 py-16">
      <div className="w-full max-w-lg text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-sage/30">
          <svg className="h-8 w-8 text-navy" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <h1 className="mb-2 font-serif text-3xl text-navy">Thank you!</h1>

        {order ? (
          <>
            <p className="mb-6 text-charcoal/70">
              Your order <strong>{order.orderNumber}</strong> has been confirmed. A confirmation
              email has been sent to {order.email}.
            </p>
            <p className="mb-8 text-2xl font-medium text-navy">{formatCurrency(order.total)}</p>
            {order.isGiftCardsOnly ? (
              <div className="mb-8 rounded-2xl border border-navy/10 bg-white p-6 text-center shadow-[0_14px_36px_rgba(17,26,34,0.05)]">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-navy/45">
                  Digital delivery
                </p>
                <p className="mt-3 text-sm text-charcoal/70">
                  Your e-gift card code(s) are on the way to{" "}
                  <strong>{order.email}</strong>. Check your inbox to redeem them at checkout.
                </p>
                <p className="mt-3 text-sm text-charcoal/55">
                  Create an account with that email to see gift cards under Account → Rewards.
                </p>
              </div>
            ) : order.deliveryCode ? (
              <div className="mb-8 rounded-2xl border border-navy/10 bg-white p-6 text-center shadow-[0_14px_36px_rgba(17,26,34,0.05)]">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-navy/45">
                  Delivery code
                </p>
                <p className="mt-2 font-mono text-3xl font-semibold tracking-[0.25em] text-navy">
                  {order.deliveryCode}
                </p>
                <p className="mt-3 text-sm text-charcoal/60">
                  Show this code when you receive your order so we can mark it fulfilled.
                </p>
                <p className="mt-3 text-sm text-charcoal/55">
                  Save this page or check your email for this code. Create an account with{" "}
                  <strong>{order.email}</strong> to see this order under Orders.
                </p>
              </div>
            ) : (
              <p className="mb-8 text-sm text-charcoal/55">
                Save this page or check your email for your order details. Create an account with{" "}
                <strong>{order.email}</strong> to see this order under Orders.
              </p>
            )}
            <div className="mb-8 rounded-xl border border-charcoal/10 bg-white p-6 text-left">
              <OrderLineGroups items={order.items} className="space-y-4" />
            </div>
          </>
        ) : (
          <p className="mb-8 text-charcoal/70">
            Your payment was successful. Order details will appear shortly.
          </p>
        )}

        {reviewTargets.length > 0 ? (
          <div className="mb-8 rounded-2xl border border-navy/10 bg-white/90 p-6 text-left shadow-[0_14px_36px_rgba(17,26,34,0.05)]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-navy/45">
              After your first shift
            </p>
            <h2 className="mt-2 font-serif text-2xl tracking-tight text-navy">
              Leave a review
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-charcoal/60">
              Tell us how the fit felt — reviews help the next nurse pick the right size. Orders
              placed while signed in earn a verified purchase badge.
            </p>
            <ul className="mt-5 space-y-2">
              {reviewTargets.map((target) => (
                <li key={target.href}>
                  <Link
                    to={target.href}
                    className="inline-flex min-h-11 items-center text-sm font-medium text-navy underline-offset-4 transition-colors hover:text-terracotta hover:underline"
                  >
                    Review {target.label} →
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <Link
          to="/"
          className="inline-flex items-center justify-center rounded-full bg-navy px-8 py-3 font-medium text-white transition-colors hover:bg-navy/90"
        >
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
