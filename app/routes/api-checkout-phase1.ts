import type { Route } from "./+types/api-checkout-phase1";
import { tryDb } from "~/db.server";
import { validatePasswordStrength } from "~/lib/auth-validation";
import { buildCheckoutQuote } from "~/lib/checkout-pricing.server";
import { assertSameOrigin, rateLimit } from "~/lib/checkout-security.server";
import {
  hasFieldErrors,
  validatePhase1Fields,
} from "~/lib/checkout-validation";
import {
  commitCustomerSessionCookie,
  getCustomer,
  hashPassword,
  verifyPassword,
} from "~/lib/session.server";

function json(
  body: unknown,
  init?: { status?: number; headers?: HeadersInit }
) {
  return Response.json(body, init);
}

export async function action({ request }: Route.ActionArgs) {
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return json({ error: origin.error }, { status: 403 });
  }

  const db = tryDb();
  if (!db) return json({ error: "Store unavailable" }, { status: 503 });

  const formData = await request.formData();
  const cartJson = String(formData.get("cart") ?? "[]");
  let cartItems: unknown = [];
  try {
    cartItems = JSON.parse(cartJson);
  } catch {
    return json({ error: "Invalid cart data" }, { status: 400 });
  }

  const accountChoice = String(formData.get("accountChoice") ?? "guest");
  const emailFromForm = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const discountCodeRaw = String(formData.get("discountCode") ?? "")
    .trim()
    .toUpperCase();
  const giftCardCodeRaw = String(formData.get("giftCardCode") ?? "")
    .trim()
    .toUpperCase();
  const redeemLoyalty = String(formData.get("redeemLoyalty") ?? "") === "1";

  // Resolve session before validation so signed-in shoppers are not asked for a password.
  const sessionCustomer = await getCustomer(request);

  const phase1Check = validatePhase1Fields({
    accountChoice: sessionCustomer ? "login" : accountChoice,
    email: sessionCustomer?.email ?? emailFromForm,
    password,
    name,
    cartItems,
    sessionAuthenticated: Boolean(sessionCustomer),
  });
  if (hasFieldErrors(phase1Check.fieldErrors)) {
    return json(
      {
        error: Object.values(phase1Check.fieldErrors)[0],
        fieldErrors: phase1Check.fieldErrors,
      },
      { status: 400 }
    );
  }

  if (discountCodeRaw || giftCardCodeRaw || redeemLoyalty) {
    const limited = await rateLimit(request, "checkout-promo", {
      limit: 30,
      windowMs: 60_000,
    });
    if (!limited.ok) {
      return json({ error: limited.error }, { status: 429 });
    }
  }

  let customerId: string | undefined;
  let email = phase1Check.email;
  let resolvedAccountChoice = phase1Check.accountChoice ?? "guest";
  let shouldSetSession = false;

  if (sessionCustomer) {
    customerId = sessionCustomer.id;
    email = sessionCustomer.email;
    resolvedAccountChoice = "login";
  } else if (phase1Check.accountChoice === "login") {
    const limited = await rateLimit(request, "checkout-login", {
      limit: 10,
      windowMs: 60_000,
    });
    if (!limited.ok) {
      return json({ error: limited.error }, { status: 429 });
    }
    const customer = await db.customer.findUnique({ where: { email } });
    if (!customer?.passwordHash) {
      return json(
        {
          error: "Invalid email or password.",
          fieldErrors: { password: "Invalid email or password." },
        },
        { status: 401 }
      );
    }
    const valid = await verifyPassword(password, customer.passwordHash);
    if (!valid) {
      return json(
        {
          error: "Invalid email or password.",
          fieldErrors: { password: "Invalid email or password." },
        },
        { status: 401 }
      );
    }
    customerId = customer.id;
    shouldSetSession = true;
  } else if (phase1Check.accountChoice === "register") {
    const limited = await rateLimit(request, "checkout-register", {
      limit: 5,
      windowMs: 60_000,
    });
    if (!limited.ok) {
      return json({ error: limited.error }, { status: 429 });
    }
    const strength = validatePasswordStrength(password);
    if (strength) {
      return json(
        { error: strength, fieldErrors: { password: strength } },
        { status: 400 }
      );
    }
    const existing = await db.customer.findUnique({ where: { email } });
    if (existing) {
      return json(
        {
          error: "An account with this email already exists.",
          fieldErrors: { email: "An account with this email already exists." },
        },
        { status: 409 }
      );
    }
    const passwordHash = await hashPassword(password);
    const customer = await db.customer.create({
      data: { email, name: name || null, passwordHash, marketingOptIn: false },
    });
    customerId = customer.id;
    shouldSetSession = true;
  }

  const quoted = await buildCheckoutQuote(db, {
    cartItems,
    promoCode: discountCodeRaw || undefined,
    giftCardCode: giftCardCodeRaw || undefined,
    redeemLoyalty: redeemLoyalty && Boolean(customerId),
    customerId: customerId ?? null,
    phase2: null,
    email,
  });
  if (!quoted.ok) {
    return json(
      { error: quoted.error, fieldErrors: quoted.fieldErrors },
      { status: 400 }
    );
  }
  const quote = quoted.quote;

  const headers: HeadersInit = {};
  if (shouldSetSession && customerId) {
    headers["Set-Cookie"] = await commitCustomerSessionCookie(customerId);
  }

  return json(
    {
      success: true,
      redirectTo: "/checkout/shipping",
      phase1Data: {
        accountChoice: resolvedAccountChoice,
        email,
        customerId,
        // Always send strings/zeros so the client can clear a prior session gift card/promo.
        promoCode: quote.promoCode ?? "",
        giftCardCode: quote.giftCardCode ?? "",
        discountAmount: quote.discountAmount,
        giftCardAmount: quote.giftCardAmount,
        giftCardBalance: quote.giftCardBalance,
        loyaltyPointsRedeemed: quote.loyaltyPointsRedeemed,
        loyaltyDiscountAmount: quote.loyaltyDiscountAmount,
        redeemLoyalty: redeemLoyalty && quote.loyaltyPointsRedeemed > 0,
        subtotal: quote.subtotal,
        hasGiftCards: quote.hasGiftCards,
        hasProducts: quote.hasProducts,
      },
      lineItems: quote.lines,
      loyaltyPointsBalance: quote.loyaltyPointsBalance,
    },
    { headers }
  );
}
