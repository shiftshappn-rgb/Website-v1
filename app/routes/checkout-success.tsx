import type { ReactNode } from "react";
import { Link, data } from "react-router";
import type { Route } from "./+types/checkout-success";
import { OrderLineGroups } from "~/components/storefront/OrderLineGroups";
import { tryDb } from "~/db.server";
import {
  formatDeliveryDateLabel,
  prismaDateToIso,
} from "~/lib/delivery-schedule";
import { verifyOrderAccessToken } from "~/lib/order-access.server";
import { resolveReviewTargetsFromOrder } from "~/lib/review-targets.server";
import { buildMeta } from "~/lib/seo";
import { getCustomer } from "~/lib/session.server";
import { formatCurrency } from "~/lib/utils";

function formatClockTime(time: string) {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const period = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${period}`;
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
  const parsed = {
    name: pick("name"),
    line1: pick("line1"),
    line2: pick("line2"),
    city: pick("city"),
    province: pick("province"),
    postalCode: pick("postalCode"),
    country: pick("country"),
    phone: pick("phone"),
  };
  if (!parsed.line1 && !parsed.name && !parsed.phone) return null;
  return parsed;
}

const orderDeliveryInclude = {
  items: true,
  deliveryLocation: { select: { name: true, type: true } },
  deliveryTimeSlot: {
    select: { label: true, startTime: true, endTime: true },
  },
} as const;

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
      include: orderDeliveryInclude,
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
    include: orderDeliveryInclude,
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
  deliveryDate?: Date | string | null;
  shippingMethod?: string | null;
  shippingAddress?: unknown;
  deliveryLocation?: { name: string; type: string } | null;
  deliveryTimeSlot?: {
    label: string;
    startTime: string;
    endTime: string;
  } | null;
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

  const deliveryDateIso = isGiftCardsOnly
    ? null
    : prismaDateToIso(order.deliveryDate ?? null);
  const shippingAddress = isGiftCardsOnly
    ? null
    : readShippingAddress(order.shippingAddress);

  return {
    orderNumber: order.orderNumber,
    email: order.email,
    total: Number(order.total),
    status: order.status,
    isGiftCardsOnly,
    deliveryCode: isGiftCardsOnly ? null : order.deliveryCode ?? null,
    delivery: isGiftCardsOnly
      ? null
      : {
          locationName: order.deliveryLocation?.name ?? null,
          locationType: order.deliveryLocation?.type ?? null,
          dateLabel: deliveryDateIso
            ? formatDeliveryDateLabel(deliveryDateIso)
            : null,
          timeSlotLabel: order.deliveryTimeSlot
            ? `${order.deliveryTimeSlot.label} (${formatClockTime(order.deliveryTimeSlot.startTime)} – ${formatClockTime(order.deliveryTimeSlot.endTime)})`
            : null,
          shippingMethod: shippingMethodLabel(order.shippingMethod),
          address: shippingAddress,
        },
    items: order.items.map((item) => ({
      productName: item.productName,
      variantLabel: item.variantLabel,
      quantity: item.quantity,
      priceAtPurchase: Number(item.priceAtPurchase),
    })),
  };
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-charcoal/10 py-3 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-xs font-semibold uppercase tracking-[0.14em] text-charcoal/45">
        {label}
      </dt>
      <dd className="min-w-0 text-sm font-medium leading-relaxed text-navy sm:text-right">
        {children}
      </dd>
    </div>
  );
}

export default function CheckoutSuccess({ loaderData }: Route.ComponentProps) {
  const { order, reviewTargets, missing } = loaderData;

  const hasDeliveryDetails = Boolean(
    order?.delivery &&
      (order.delivery.locationName ||
        order.delivery.dateLabel ||
        order.delivery.timeSlotLabel ||
        order.delivery.shippingMethod ||
        order.delivery.address)
  );

  if (missing) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-sand">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(29,78,120,0.08),_transparent_55%)]"
        />
        <div className="relative mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-16 sm:px-6">
          <Link
            to="/"
            className="mb-10 font-serif text-2xl font-semibold tracking-tight text-navy"
          >
            shiftshappn
          </Link>
          <h1 className="font-serif text-3xl tracking-tight text-navy sm:text-4xl">
            We couldn&apos;t find that order
          </h1>
          <p className="mt-4 text-base leading-relaxed text-charcoal/70">
            This confirmation link is incomplete. Check the email we sent for your order number,
            or open Orders if you&apos;re signed in.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/account/orders"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-navy px-7 text-sm font-medium text-white transition-colors hover:bg-navy/90"
            >
              View my orders
            </Link>
            <Link
              to="/shop"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-navy/20 bg-white/70 px-7 text-sm font-medium text-navy transition-colors hover:border-navy hover:bg-white"
            >
              Continue shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-sand">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,_rgba(29,78,120,0.12),_transparent_55%),radial-gradient(ellipse_60%_40%_at_100%_20%,_rgba(201,165,90,0.12),_transparent_50%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-cream/80 to-transparent"
      />

      <div className="relative mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:py-16">
        <header
          className="flex items-center justify-between"
          style={{ animation: "fadeInUp 0.7s cubic-bezier(0.22, 1, 0.36, 1) both" }}
        >
          <Link
            to="/"
            className="font-serif text-2xl font-semibold tracking-tight text-navy sm:text-[1.75rem]"
          >
            shiftshappn
          </Link>
          <Link
            to="/shop"
            className="text-sm font-medium text-navy/70 underline-offset-4 transition-colors hover:text-navy hover:underline"
          >
            Back to shop
          </Link>
        </header>

        {/* Thank-you hero */}
        <section className="mt-12 text-center sm:mt-16">
          <div
            className="mx-auto flex size-16 items-center justify-center rounded-full bg-navy text-white shadow-[0_12px_40px_rgba(29,78,120,0.25)] sm:size-[4.5rem]"
            style={{ animation: "iconPulse 0.85s cubic-bezier(0.22, 1, 0.36, 1) both" }}
          >
            <svg
              className="size-7 sm:size-8"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.25}
                d="M5 13l4 4L19 7"
              />
            </svg>
          </div>

          <p
            className="mt-8 text-[11px] font-semibold uppercase tracking-[0.22em] text-gold"
            style={{
              animation: "fadeInUp 0.7s cubic-bezier(0.22, 1, 0.36, 1) 0.08s both",
            }}
          >
            Order confirmed
          </p>

          <h1
            className="mt-3 font-serif text-4xl leading-[1.1] tracking-tight text-navy sm:text-5xl lg:text-[3.5rem]"
            style={{
              animation: "fadeInUp 0.75s cubic-bezier(0.22, 1, 0.36, 1) 0.14s both",
            }}
          >
            You&apos;re set for the next shift.
          </h1>

          {order ? (
            <p
              className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-charcoal/70 sm:text-lg"
              style={{
                animation: "fadeInUp 0.75s cubic-bezier(0.22, 1, 0.36, 1) 0.22s both",
              }}
            >
              Thanks for shopping with shiftshappn. Order{" "}
              <span className="font-semibold text-navy">{order.orderNumber}</span> is locked
              in, and we sent the receipt to{" "}
              <span className="font-medium text-navy">{order.email}</span>.
            </p>
          ) : (
            <p
              className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-charcoal/70 sm:text-lg"
              style={{
                animation: "fadeInUp 0.75s cubic-bezier(0.22, 1, 0.36, 1) 0.22s both",
              }}
            >
              Your payment went through. Order details will show here in a moment.
            </p>
          )}

          {order ? (
            <p
              className="mt-6 font-serif text-3xl tracking-tight text-navy tabular-nums sm:text-4xl"
              style={{
                animation: "fadeInUp 0.75s cubic-bezier(0.22, 1, 0.36, 1) 0.28s both",
              }}
            >
              {formatCurrency(order.total)}
            </p>
          ) : null}
        </section>

        {order ? (
          <div
            className="mt-12 grid gap-6 lg:mt-16 lg:grid-cols-5 lg:gap-8"
            style={{
              animation: "fadeInUp 0.8s cubic-bezier(0.22, 1, 0.36, 1) 0.34s both",
            }}
          >
            <div className="flex flex-col gap-6 lg:col-span-3">
              {order.isGiftCardsOnly ? (
                <section className="rounded-3xl border border-navy/10 bg-white/90 p-6 shadow-[0_18px_50px_rgba(17,26,34,0.06)] backdrop-blur-sm sm:p-8">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-navy/45">
                    Digital delivery
                  </p>
                  <h2 className="mt-3 font-serif text-2xl tracking-tight text-navy">
                    Gift cards are on the way
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-charcoal/65">
                    Codes land in <strong className="text-navy">{order.email}</strong>. Redeem
                    them at checkout anytime. Sign in with that email to find them under Account →
                    Rewards.
                  </p>
                </section>
              ) : order.deliveryCode ? (
                <section className="overflow-hidden rounded-3xl border border-navy/10 bg-navy text-white shadow-[0_18px_50px_rgba(29,78,120,0.28)]">
                  <div className="bg-[radial-gradient(ellipse_at_top_right,_rgba(201,165,90,0.22),_transparent_55%)] p-6 sm:p-8">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                      Delivery code
                    </p>
                    <p className="mt-4 font-mono text-4xl font-semibold tracking-[0.28em] sm:text-5xl">
                      {order.deliveryCode}
                    </p>
                    <p className="mt-4 max-w-md text-sm leading-relaxed text-white/75">
                      Show this code when your order arrives so we can mark it fulfilled. Keep
                      this page or your confirmation email handy.
                    </p>
                  </div>
                </section>
              ) : (
                <section className="rounded-3xl border border-navy/10 bg-white/90 p-6 shadow-[0_18px_50px_rgba(17,26,34,0.06)] sm:p-8">
                  <p className="text-sm leading-relaxed text-charcoal/65">
                    Save this page or check your email for the order details. Create an account
                    with <strong className="text-navy">{order.email}</strong> to find this order
                    under Orders.
                  </p>
                </section>
              )}

              {hasDeliveryDetails && order.delivery ? (
                <section className="rounded-3xl border border-navy/10 bg-white/90 p-6 shadow-[0_18px_50px_rgba(17,26,34,0.06)] backdrop-blur-sm sm:p-8">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-navy/45">
                    Delivery details
                  </p>
                  <h2 className="mt-2 font-serif text-2xl tracking-tight text-navy">
                    Where it&apos;s headed
                  </h2>
                  <dl className="mt-2">
                    {order.delivery.locationName ? (
                      <DetailRow label="Location">{order.delivery.locationName}</DetailRow>
                    ) : null}
                    {order.delivery.dateLabel ? (
                      <DetailRow label="Date">{order.delivery.dateLabel}</DetailRow>
                    ) : null}
                    {order.delivery.timeSlotLabel ? (
                      <DetailRow label="Time slot">{order.delivery.timeSlotLabel}</DetailRow>
                    ) : null}
                    {order.delivery.shippingMethod ? (
                      <DetailRow label="Method">{order.delivery.shippingMethod}</DetailRow>
                    ) : null}
                    {order.delivery.address ? (
                      <DetailRow label="Address">
                        <div className="flex flex-col gap-0.5">
                          {order.delivery.address.name ? (
                            <span>{order.delivery.address.name}</span>
                          ) : null}
                          {order.delivery.address.line1 ? (
                            <span>
                              {order.delivery.address.line1}
                              {order.delivery.address.line2
                                ? `, ${order.delivery.address.line2}`
                                : ""}
                            </span>
                          ) : null}
                          {order.delivery.address.city ||
                          order.delivery.address.province ||
                          order.delivery.address.postalCode ? (
                            <span>
                              {[
                                order.delivery.address.city,
                                order.delivery.address.province,
                                order.delivery.address.postalCode,
                              ]
                                .filter(Boolean)
                                .join(", ")}
                            </span>
                          ) : null}
                          {order.delivery.address.phone ? (
                            <span className="mt-1 font-normal text-charcoal/60">
                              {order.delivery.address.phone}
                            </span>
                          ) : null}
                        </div>
                      </DetailRow>
                    ) : null}
                  </dl>
                </section>
              ) : null}
            </div>

            <aside className="flex flex-col gap-6 lg:col-span-2">
              <section className="rounded-3xl border border-navy/10 bg-white/90 p-6 shadow-[0_18px_50px_rgba(17,26,34,0.06)] backdrop-blur-sm sm:p-7">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-navy/45">
                  Your order
                </p>
                <div className="mt-5">
                  <OrderLineGroups items={order.items} className="space-y-4" />
                </div>
                <div className="mt-6 flex items-center justify-between border-t border-charcoal/10 pt-4">
                  <span className="text-sm text-charcoal/55">Total paid</span>
                  <span className="font-serif text-xl tabular-nums text-navy">
                    {formatCurrency(order.total)}
                  </span>
                </div>
              </section>

              {reviewTargets.length > 0 ? (
                <section className="rounded-3xl border border-gold/30 bg-gradient-to-br from-white to-sand/80 p-6 shadow-[0_18px_50px_rgba(17,26,34,0.05)] sm:p-7">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                    After your first shift
                  </p>
                  <h2 className="mt-2 font-serif text-xl tracking-tight text-navy">
                    How&apos;s the fit?
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-charcoal/60">
                    A quick review helps the next nurse pick the right size.
                  </p>
                  <ul className="mt-4 flex flex-col gap-2">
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
                </section>
              ) : null}
            </aside>
          </div>
        ) : null}

        <div
          className="mt-10 flex flex-col items-center justify-center gap-3 sm:mt-14 sm:flex-row"
          style={{
            animation: "fadeInUp 0.75s cubic-bezier(0.22, 1, 0.36, 1) 0.42s both",
          }}
        >
          <Link
            to="/shop"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-navy px-8 text-sm font-medium text-white transition-colors hover:bg-navy/90 sm:w-auto"
          >
            Continue shopping
          </Link>
          <Link
            to="/account/orders"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-navy/15 bg-white/80 px-8 text-sm font-medium text-navy transition-colors hover:border-navy/40 hover:bg-white sm:w-auto"
          >
            View my orders
          </Link>
        </div>
      </div>
    </div>
  );
}
