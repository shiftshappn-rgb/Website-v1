import type { Route } from "./+types/checkout";
import { tryDb } from "~/db.server";
import { getCustomer } from "~/lib/session.server";
import { isGoogleOAuthConfigured } from "~/lib/google-auth.server";
import { GoogleSignInButton } from "~/components/auth/GoogleSignInButton";
import { OrderLineGroups } from "~/components/storefront/OrderLineGroups";
import { buildMeta } from "~/lib/seo";
import { useCheckout } from "~/lib/checkout-context";
import { restoreCartAfterPersistHydration, useCart } from "~/lib/cart";
import { formatCurrency, cn } from "~/lib/utils";
import { useEffect, useRef, useState } from "react";
import { Link, useFetcher, useNavigate, useLoaderData, useRouteLoaderData } from "react-router";
import { Button } from "~/components/ui/shadcn-button";
import { Input as ShadInput } from "~/components/ui/shadcn-input";
import { Badge } from "~/components/ui/shadcn-badge";
import {
  maxRedeemablePoints,
  MIN_REDEEM_POINTS,
  GIFT_CARD_NO_POINTS_MESSAGE,
  pointsForOrderEarn,
  pointsToCad,
  redeemProgress,
} from "~/lib/loyalty";
import { computeTaxAmount, DEFAULT_TAX_RATE_PERCENT, taxLabel } from "~/lib/tax";

export function meta({}: Route.MetaArgs) {
  return buildMeta({
    title: "Checkout — shiftshappn",
    description: "Review your cart and choose how to check out.",
    path: "/checkout",
  });
}

export async function loader({ request }: Route.LoaderArgs) {
  const db = tryDb();
  const customer = db ? await getCustomer(request) : null;
  const loyaltyPoints = customer?.loyaltyPoints ?? 0;

  return {
    loyaltyPoints,
    dbAvailable: !!db,
    googleAuthEnabled: isGoogleOAuthConfigured(),
    customer: customer
      ? {
          id: customer.id,
          email: customer.email,
          name: customer.name,
          avatarUrl: customer.avatarUrl,
          addresses: customer.addresses.map((a) => ({
            id: a.id,
            label: a.label,
            line1: a.line1,
            line2: a.line2,
            city: a.city,
            province: a.province,
            postalCode: a.postalCode,
            country: a.country,
            isDefault: a.isDefault,
          })),
        }
      : null,
  };
}

// ── Order Summary Sidebar ──────────────────────────────────────────────────────
function OrderSummary({
  items,
  subtotal,
  discountAmount,
  giftCardAmount,
  loyaltyDiscountAmount,
  loyaltyPointsRedeemed,
  shipping,
  tax,
  taxRatePercent,
  total,
  discountCode,
  giftCardCode,
}: {
  items: Array<{
    variantId: string;
    productName: string;
    variantLabel: string;
    colorHex: string;
    price: number;
    quantity: number;
    kind?: string;
    packGroupId?: string;
    setGroupId?: string;
  }>;
  subtotal: number;
  discountAmount: number;
  giftCardAmount: number;
  loyaltyDiscountAmount: number;
  loyaltyPointsRedeemed: number;
  shipping: number;
  tax: number;
  taxRatePercent: number;
  total: number;
  discountCode: string;
  giftCardCode: string;
}) {
  const earnPoints = pointsForOrderEarn({
    subtotal,
    discountAmount,
    giftCardAmount,
    loyaltyDiscountAmount,
  });
  const summaryItems = items.map((item) => ({
    productName: item.productName,
    variantLabel: item.variantLabel,
    quantity: item.quantity,
    priceAtPurchase: item.price,
  }));

  return (
    <div className="rounded-2xl border border-[#e5e0d8] bg-white overflow-hidden">
      <div className="px-6 py-5 border-b border-[#e5e0d8]">
        <h2 className="font-serif text-base font-semibold text-[#1b2a4a]">Order Summary</h2>
      </div>

      <div className="px-6 py-4">
        <OrderLineGroups items={summaryItems} className="space-y-4" />
      </div>

      {/* Totals */}
      <div className="px-6 py-5 bg-[#faf8f5] space-y-2 text-sm border-t border-[#e5e0d8]">
        <div className="flex justify-between text-[#666]">
          <span>Subtotal</span>
          <span>{formatCurrency(subtotal)}</span>
        </div>
        {discountCode && discountAmount > 0 && (
          <div className="flex justify-between text-emerald-600">
            <span className="flex items-center gap-1.5">
              Discount
              <span className="text-xs bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-mono">{discountCode}</span>
            </span>
            <span>−{formatCurrency(discountAmount)}</span>
          </div>
        )}
        {giftCardCode && giftCardAmount > 0 && (
          <div className="flex justify-between text-emerald-600">
            <span className="flex items-center gap-1.5">
              Gift card
              <span className="text-xs bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-mono">
                {giftCardCode}
              </span>
            </span>
            <span>−{formatCurrency(giftCardAmount)}</span>
          </div>
        )}
        {loyaltyDiscountAmount > 0 && (
          <div className="flex justify-between text-emerald-600">
            <span className="flex items-center gap-1.5">
              Rewards
              <span className="text-xs bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-mono">
                {loyaltyPointsRedeemed} pts
              </span>
            </span>
            <span>−{formatCurrency(loyaltyDiscountAmount)}</span>
          </div>
        )}
        <div className="flex justify-between text-[#666]">
          <span>Shipping</span>
          <span>{shipping === 0 ? <span className="text-emerald-600 font-medium">Free</span> : formatCurrency(shipping)}</span>
        </div>
        {taxRatePercent > 0 ? (
          <div className="flex justify-between text-[#666]">
            <span>Est. {taxLabel(taxRatePercent)}</span>
            <span>{formatCurrency(tax)}</span>
          </div>
        ) : (
          <div className="flex justify-between text-[#666]">
            <span>Inclusive of tax</span>
            <span>—</span>
          </div>
        )}
        {earnPoints > 0 ? (
          <div className="flex justify-between text-[#1b2a4a]">
            <span>Points you&apos;ll earn</span>
            <span className="font-medium">+{earnPoints} pts</span>
          </div>
        ) : giftCardAmount > 0 ? (
          <div className="flex justify-between text-[#888]">
            <span>Points you&apos;ll earn</span>
            <span>0 pts</span>
          </div>
        ) : null}
        {giftCardAmount > 0 ? (
          <p className="text-xs text-[#888]" role="status">
            {GIFT_CARD_NO_POINTS_MESSAGE}
          </p>
        ) : null}
        <div className="flex justify-between font-bold text-[#1b2a4a] text-base border-t border-[#e5e0d8] pt-3 mt-1">
          <span>Estimated Total</span>
          <span>{formatCurrency(total)}</span>
        </div>
      </div>
    </div>
  );
}

// ── Main Checkout Form ─────────────────────────────────────────────────────────
function CheckoutForm() {
  const {
    customer: loggedInCustomer,
    googleAuthEnabled,
    loyaltyPoints,
  } = useLoaderData<typeof loader>();
  const checkoutLayout = useRouteLoaderData("routes/checkout-layout") as
    | { taxRatePercent?: number }
    | undefined;
  const taxRatePercent = checkoutLayout?.taxRatePercent ?? DEFAULT_TAX_RATE_PERCENT;
  const { items: cartItems } = useCart();
  const { formData, updatePhase1, setCartItems, nextPhase } = useCheckout();
  const navigate = useNavigate();
  const logout = useFetcher();
  const [isHydrated, setIsHydrated] = useState(false);
  const isLoggedIn = !!loggedInCustomer;
  useEffect(() => {
    // Mid-checkout only: recover lines if the shop cart store was wiped.
    restoreCartAfterPersistHydration({ allowCheckoutRestore: true });
    setIsHydrated(true);
  }, []);

  // Prefer live cart; fall back to in-progress checkout copy if the store was wiped.
  const sourceCartItems =
    cartItems.length > 0 ? cartItems : formData.cartItems ?? [];

  // Restore session codes once on load. Later clears must update phase1 so
  // refresh doesn't bring a removed gift card / promo back.
  const restoredCodesRef = useRef(false);
  useEffect(() => {
    if (!formData.phase1 || restoredCodesRef.current) return;
    restoredCodesRef.current = true;
    const savedGift = (formData.phase1.giftCardCode ?? "").trim().toUpperCase();
    const savedPromo = (formData.phase1.promoCode ?? "").trim().toUpperCase();
    if (savedGift && (formData.phase1.giftCardAmount ?? 0) > 0) {
      setGiftCardCode(savedGift);
      setAppliedGiftCardCode(savedGift);
      setGiftCardAmount(formData.phase1.giftCardAmount ?? 0);
      setGiftCardMessage(
        `Gift card ${savedGift} applied −${formatCurrency(formData.phase1.giftCardAmount ?? 0)}. ${GIFT_CARD_NO_POINTS_MESSAGE}`
      );
    }
    if (savedPromo && (formData.phase1.discountAmount ?? 0) > 0) {
      setDiscountCode(savedPromo);
      setAppliedPromoCode(savedPromo);
      setDiscountAmount(formData.phase1.discountAmount ?? 0);
      setPromoMessage(
        `Promo applied −${formatCurrency(formData.phase1.discountAmount ?? 0)}`
      );
    }
    if (formData.phase1.redeemLoyalty && (formData.phase1.loyaltyDiscountAmount ?? 0) > 0) {
      setRedeemLoyalty(true);
      setLoyaltyPointsRedeemed(formData.phase1.loyaltyPointsRedeemed ?? 0);
      setLoyaltyDiscountAmount(formData.phase1.loyaltyDiscountAmount ?? 0);
    }
  }, [formData.phase1]);

  const typedCartItems = (isHydrated ? sourceCartItems : []).map((item) => ({
    variantId: item.variantId,
    productId: item.productId,
    productName: item.productName,
    variantLabel: item.variantLabel,
    colorHex: item.colorHex,
    price: item.price,
    quantity: item.quantity,
    imagePublicId: item.imagePublicId,
    imageAlt: item.imageAlt,
    kind: item.kind,
    giftAmount: item.giftAmount,
    recipientEmail: item.recipientEmail,
    giftNote: item.giftNote,
    setGroupId: item.setGroupId,
    packGroupId: item.packGroupId,
  }));

  const giftCardsOnly =
    isHydrated &&
    typedCartItems.length > 0 &&
    typedCartItems.every(
      (item) => item.kind === "gift_card" || item.productId === "gift-card"
    );

  const [discountCode, setDiscountCode] = useState("");
  const [giftCardCode, setGiftCardCode] = useState("");
  const [appliedPromoCode, setAppliedPromoCode] = useState("");
  const [appliedGiftCardCode, setAppliedGiftCardCode] = useState("");
  const [discountAmount, setDiscountAmount] = useState(0);
  const [giftCardAmount, setGiftCardAmount] = useState(0);
  const [promoMessage, setPromoMessage] = useState<string | null>(null);
  const [giftCardMessage, setGiftCardMessage] = useState<string | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isApplyingGiftCard, setIsApplyingGiftCard] = useState(false);
  const [redeemLoyalty, setRedeemLoyalty] = useState(false);
  const [loyaltyPointsRedeemed, setLoyaltyPointsRedeemed] = useState(0);
  const [loyaltyDiscountAmount, setLoyaltyDiscountAmount] = useState(0);
  const [loyaltyMessage, setLoyaltyMessage] = useState<string | null>(null);
  const [isApplyingLoyalty, setIsApplyingLoyalty] = useState(false);
  const [accountChoice, setAccountChoice] = useState<"guest" | "login" | "register">(
    isLoggedIn ? "login" : "guest"
  );
  const [email, setEmail] = useState(loggedInCustomer?.email ?? "");
  const [password, setPassword] = useState("");
  const [name, setName] = useState(loggedInCustomer?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  function clearAppliedPromo(opts?: { keepInput?: boolean }) {
    if (!opts?.keepInput) setDiscountCode("");
    setAppliedPromoCode("");
    setDiscountAmount(0);
    setPromoMessage(null);
    updatePhase1({
      promoCode: "",
      discountAmount: 0,
    });
  }

  function clearAppliedGiftCard(opts?: { keepInput?: boolean }) {
    if (!opts?.keepInput) setGiftCardCode("");
    setAppliedGiftCardCode("");
    setGiftCardAmount(0);
    setGiftCardMessage(null);
    updatePhase1({
      giftCardCode: "",
      giftCardAmount: 0,
      giftCardBalance: 0,
    });
  }

  function clearAppliedLoyalty() {
    setRedeemLoyalty(false);
    setLoyaltyPointsRedeemed(0);
    setLoyaltyDiscountAmount(0);
    setLoyaltyMessage(null);
    updatePhase1({
      redeemLoyalty: false,
      loyaltyPointsRedeemed: 0,
      loyaltyDiscountAmount: 0,
    });
  }

  const subtotal = typedCartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shipping = 0;
  const merchandise = Math.max(
    0,
    subtotal - discountAmount - loyaltyDiscountAmount - giftCardAmount
  );
  const tax = computeTaxAmount(merchandise + shipping, taxRatePercent);
  const total = Math.max(0, merchandise + shipping + tax);
  const loyaltyPreview = redeemProgress(loyaltyPoints);
  const previewRedeemPts = maxRedeemablePoints(
    loyaltyPoints,
    Math.max(0, subtotal - discountAmount) + shipping
  );

  async function quoteCodes(opts: {
    promo?: string;
    giftCard?: string;
    redeemLoyalty?: boolean;
  }): Promise<{
    ok: boolean;
    error?: string;
    fieldErrors?: Record<string, string>;
    discountAmount?: number;
    giftCardAmount?: number;
    promoCode?: string;
    giftCardCode?: string;
    loyaltyPointsRedeemed?: number;
    loyaltyDiscountAmount?: number;
  }> {
    const formData = new FormData();
    formData.append("cart", JSON.stringify(typedCartItems));
    formData.append("discountCode", opts.promo ?? "");
    formData.append("giftCardCode", opts.giftCard ?? "");
    if (opts.redeemLoyalty) formData.append("redeemLoyalty", "1");
    const response = await fetch("/api/checkout/quote", {
      method: "POST",
      body: formData,
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    let result: {
      success?: boolean;
      error?: string;
      fieldErrors?: Record<string, string>;
      discountAmount?: number;
      giftCardAmount?: number;
      promoCode?: string;
      giftCardCode?: string;
      loyaltyPointsRedeemed?: number;
      loyaltyDiscountAmount?: number;
    } | null = null;
    try {
      result = await response.json();
    } catch {
      result = null;
    }
    if (!result || !response.ok || !result.success) {
      return {
        ok: false,
        error: result?.error || "Could not apply that code.",
        fieldErrors: result?.fieldErrors,
      };
    }
    return {
      ok: true,
      discountAmount: result.discountAmount ?? 0,
      giftCardAmount: result.giftCardAmount ?? 0,
      promoCode: result.promoCode ?? "",
      giftCardCode: result.giftCardCode ?? "",
      loyaltyPointsRedeemed: result.loyaltyPointsRedeemed ?? 0,
      loyaltyDiscountAmount: result.loyaltyDiscountAmount ?? 0,
    };
  }

  async function handleApplyLoyalty() {
    if (!isLoggedIn) {
      setLoyaltyMessage("Sign in to use loyalty points.");
      return;
    }
    if (loyaltyPoints < MIN_REDEEM_POINTS) {
      setLoyaltyMessage(`Reach ${MIN_REDEEM_POINTS} points to unlock rewards.`);
      return;
    }
    setIsApplyingLoyalty(true);
    setLoyaltyMessage(null);
    setError(null);
    try {
      const result = await quoteCodes({
        promo: appliedGiftCardCode ? undefined : appliedPromoCode || undefined,
        giftCard: appliedPromoCode ? undefined : appliedGiftCardCode || undefined,
        redeemLoyalty: true,
      });
      if (!result.ok) {
        setRedeemLoyalty(false);
        setLoyaltyPointsRedeemed(0);
        setLoyaltyDiscountAmount(0);
        setLoyaltyMessage(
          result.fieldErrors?.loyalty || result.error || "Could not apply points."
        );
        return;
      }
      setRedeemLoyalty(true);
      setLoyaltyPointsRedeemed(result.loyaltyPointsRedeemed ?? 0);
      setLoyaltyDiscountAmount(result.loyaltyDiscountAmount ?? 0);
      setLoyaltyMessage(
        `Applied ${result.loyaltyPointsRedeemed ?? 0} pts (−${formatCurrency(result.loyaltyDiscountAmount ?? 0)})`
      );
    } catch {
      setLoyaltyMessage("Unable to apply points. Try again.");
    } finally {
      setIsApplyingLoyalty(false);
    }
  }

  async function handleApplyPromo() {
    const code = discountCode.trim().toUpperCase();
    if (!code) {
      setPromoMessage("Enter a promo code.");
      return;
    }
    if (appliedGiftCardCode && giftCardAmount > 0) {
      setPromoMessage("Remove the gift card before applying a promo code.");
      return;
    }
    setIsApplyingPromo(true);
    setPromoMessage(null);
    setError(null);
    try {
      const result = await quoteCodes({
        promo: code,
        redeemLoyalty,
      });
      if (!result.ok) {
        setDiscountAmount(0);
        setAppliedPromoCode("");
        setPromoMessage(result.fieldErrors?.promoCode || result.error || "Invalid promo code.");
        return;
      }
      if ((result.discountAmount ?? 0) <= 0 && code) {
        setDiscountAmount(0);
        setAppliedPromoCode("");
        setPromoMessage("That promo code does not change this order.");
        return;
      }
      setDiscountAmount(result.discountAmount ?? 0);
      setAppliedPromoCode(result.promoCode || code);
      clearAppliedGiftCard({ keepInput: true });
      setLoyaltyPointsRedeemed(result.loyaltyPointsRedeemed ?? 0);
      setLoyaltyDiscountAmount(result.loyaltyDiscountAmount ?? 0);
      updatePhase1({
        promoCode: result.promoCode || code,
        discountAmount: result.discountAmount ?? 0,
        giftCardCode: "",
        giftCardAmount: 0,
        giftCardBalance: 0,
      });
      setPromoMessage(`Promo applied −${formatCurrency(result.discountAmount ?? 0)}`);
    } catch {
      setPromoMessage("Unable to apply promo code. Try again.");
    } finally {
      setIsApplyingPromo(false);
    }
  }

  async function handleApplyGiftCard() {
    const code = giftCardCode.trim().toUpperCase();
    if (!code) {
      setGiftCardMessage("Enter a gift card code.");
      return;
    }
    if (appliedPromoCode && discountAmount > 0) {
      setGiftCardMessage("Remove the promo code before applying a gift card.");
      return;
    }
    setIsApplyingGiftCard(true);
    setGiftCardMessage(null);
    setError(null);
    try {
      const result = await quoteCodes({
        giftCard: code,
        redeemLoyalty,
      });
      if (!result.ok) {
        setGiftCardAmount(0);
        setAppliedGiftCardCode("");
        setGiftCardMessage(
          result.fieldErrors?.giftCardCode || result.error || "Invalid gift card."
        );
        return;
      }
      if ((result.giftCardAmount ?? 0) <= 0) {
        setGiftCardAmount(0);
        setAppliedGiftCardCode("");
        setGiftCardMessage("That gift card has no remaining balance for this order.");
        return;
      }
      setGiftCardAmount(result.giftCardAmount ?? 0);
      setAppliedGiftCardCode(result.giftCardCode || code);
      clearAppliedPromo({ keepInput: true });
      setLoyaltyPointsRedeemed(result.loyaltyPointsRedeemed ?? 0);
      setLoyaltyDiscountAmount(result.loyaltyDiscountAmount ?? 0);
      updatePhase1({
        giftCardCode: result.giftCardCode || code,
        giftCardAmount: result.giftCardAmount ?? 0,
        giftCardBalance: result.giftCardAmount ?? 0,
        promoCode: "",
        discountAmount: 0,
      });
      setGiftCardMessage(
        `Gift card ${result.giftCardCode || code} applied −${formatCurrency(result.giftCardAmount ?? 0)}. ${GIFT_CARD_NO_POINTS_MESSAGE}`
      );
    } catch {
      setGiftCardMessage("Unable to apply gift card. Try again.");
    } finally {
      setIsApplyingGiftCard(false);
    }
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("intent", "submit");
      formData.append("cart", JSON.stringify(typedCartItems));
      // Only send codes that were explicitly Applied — never the raw input.
      formData.append("discountCode", giftCardsOnly ? "" : appliedPromoCode);
      formData.append("giftCardCode", giftCardsOnly ? "" : appliedGiftCardCode);
      if (!giftCardsOnly && redeemLoyalty) {
        formData.append("redeemLoyalty", "1");
      }
      // Signed-in users already have a session cookie — never re-ask for password.
      // Use "guest" for field validation only; the API attaches customerId from the session.
      formData.append("accountChoice", isLoggedIn ? "guest" : accountChoice);
      formData.append("email", isLoggedIn ? loggedInCustomer!.email : email);
      formData.append("password", isLoggedIn ? "" : password);
      formData.append("name", name);

      const response = await fetch("/api/checkout/phase1", {
        method: "POST",
        body: formData,
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      let result: {
        success?: boolean;
        phase1Data?: Parameters<typeof updatePhase1>[0];
        redirectTo?: string;
        error?: string;
        fieldErrors?: Record<string, string>;
        lineItems?: unknown;
      } | null = null;
      try {
        result = await response.json();
      } catch {
        result = null;
      }

      if (result && response.ok && result.success && result.phase1Data) {
        updatePhase1(result.phase1Data);
        setCartItems(typedCartItems);
        nextPhase();
        navigate(result.redirectTo || "/checkout/shipping");
        return;
      }

      setFieldErrors(result?.fieldErrors ?? {});
      setError(
        result?.error ||
          (response.status === 503
            ? "Checkout is temporarily unavailable. Please try again shortly."
            : "Something went wrong. Please try again.")
      );
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isHydrated) {
    return (
      <div className="flex items-center justify-center py-24">
        <svg className="size-6 animate-spin text-[#1b2a4a]" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      </div>
    );
  }

  if (!typedCartItems.length) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="size-16 rounded-full bg-[#f0ece6] flex items-center justify-center mb-5">
          <svg className="size-8 text-[#aaa]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
          </svg>
        </div>
        <h2 className="font-serif text-xl text-[#1b2a4a] mb-2">Your cart is empty</h2>
        <p className="text-sm text-[#888] mb-6">Add some items before checking out.</p>
        <Button asChild className="bg-[#1b2a4a] hover:bg-[#2a3d6a] text-white rounded-full px-8">
          <Link to="/shop">Browse Shop</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="grid lg:grid-cols-[1fr_380px] gap-8 items-start">
        {/* ── Left Column ── */}
        <div className="space-y-6">

          {/* Contact / Account */}
          <section className="rounded-2xl border border-[#e5e0d8] bg-white overflow-hidden">
            <div className="px-6 py-5 border-b border-[#e5e0d8] flex items-center justify-between gap-4">
              <h2 className="font-serif text-base font-semibold text-[#1b2a4a]">Contact</h2>
              {isLoggedIn ? (
                <Link
                  to="/account/profile"
                  className="text-xs font-medium text-[#1b2a4a] hover:underline underline-offset-2"
                >
                  View profile
                </Link>
              ) : (
                <div className="flex gap-1 bg-[#f0ece6] p-1 rounded-full text-xs font-medium">
                  {(["guest", "login", "register"] as const).map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => setAccountChoice(choice)}
                      className={cn(
                        "px-3 py-1 rounded-full transition-all capitalize",
                        accountChoice === choice
                          ? "bg-white text-[#1b2a4a] shadow-sm font-semibold"
                          : "text-[#888] hover:text-[#1b2a4a]"
                      )}
                    >
                      {choice === "guest" ? "Guest" : choice === "login" ? "Sign In" : "Register"}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="px-6 py-5 space-y-4">
              {isLoggedIn ? (
                <div className="flex items-start gap-3 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3">
                  {loggedInCustomer.avatarUrl ? (
                    <img
                      src={loggedInCustomer.avatarUrl}
                      alt=""
                      className="size-8 rounded-full object-cover flex-shrink-0"
                    />
                  ) : (
                    <div className="size-8 rounded-full bg-emerald-600 text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                      {(loggedInCustomer.name || loggedInCustomer.email)[0]?.toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[#1b2a4a]">
                      Signed in as {loggedInCustomer.name || loggedInCustomer.email}
                    </p>
                    <p className="text-xs text-[#666] mt-0.5">{loggedInCustomer.email}</p>
                    <p className="text-xs text-[#888] mt-2">
                      Your order will be linked to your account.{" "}
                      <button
                        type="button"
                        disabled={logout.state !== "idle"}
                        onClick={() =>
                          logout.submit(null, { method: "post", action: "/auth/logout" })
                        }
                        className="text-[#1b2a4a] underline underline-offset-2 disabled:opacity-60"
                      >
                        Sign out
                      </button>
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {accountChoice === "guest" && (
                    <div className="space-y-3">
                      <p className="text-xs text-[#888] bg-[#faf8f5] rounded-lg px-4 py-2.5">
                        No account needed — you&apos;ll get a confirmation email.{" "}
                        <Link
                          to="/auth/login?redirectTo=/checkout"
                          className="text-[#1b2a4a] font-medium underline underline-offset-2"
                        >
                          Already have an account?
                        </Link>
                      </p>
                      {googleAuthEnabled && (
                        <GoogleSignInButton
                          redirectTo="/checkout"
                          className="rounded-xl border-[#d1ccc3] text-[#1b2a4a] hover:bg-[#f0ece6]"
                        />
                      )}
                    </div>
                  )}
                  <div>
                    <label
                      htmlFor="email"
                      className="block text-xs font-semibold text-[#555] uppercase tracking-wider mb-1.5"
                    >
                      Email address *
                    </label>
                    <ShadInput
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, email: undefined as unknown as string }));
                      }}
                      placeholder="you@example.com"
                      required
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                      className="border-[#d1ccc3] focus-visible:ring-[#1b2a4a] rounded-xl"
                    />
                    {fieldErrors.email ? (
                      <p className="mt-1.5 text-xs text-red-600" role="alert">
                        {fieldErrors.email}
                      </p>
                    ) : null}
                  </div>
                  {(accountChoice === "login" || accountChoice === "register") && (
                    <div>
                      <label
                        htmlFor="password"
                        className="block text-xs font-semibold text-[#555] uppercase tracking-wider mb-1.5"
                      >
                        Password *
                      </label>
                      <ShadInput
                        id="password"
                        type="password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setFieldErrors((prev) => {
                            const next = { ...prev };
                            delete next.password;
                            return next;
                          });
                        }}
                        placeholder={accountChoice === "register" ? "Min 8 characters" : "Your password"}
                        required
                        autoComplete={accountChoice === "login" ? "current-password" : "new-password"}
                        minLength={8}
                        aria-invalid={Boolean(fieldErrors.password)}
                        className="border-[#d1ccc3] focus-visible:ring-[#1b2a4a] rounded-xl"
                      />
                      {fieldErrors.password ? (
                        <p className="mt-1.5 text-xs text-red-600" role="alert">
                          {fieldErrors.password}
                        </p>
                      ) : null}
                    </div>
                  )}
                  {accountChoice === "register" && (
                    <div>
                      <label
                        htmlFor="name"
                        className="block text-xs font-semibold text-[#555] uppercase tracking-wider mb-1.5"
                      >
                        Full Name (optional)
                      </label>
                      <ShadInput
                        id="name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        autoComplete="name"
                        className="border-[#d1ccc3] focus-visible:ring-[#1b2a4a] rounded-xl"
                      />
                      {fieldErrors.name ? (
                        <p className="mt-1.5 text-xs text-red-600" role="alert">
                          {fieldErrors.name}
                        </p>
                      ) : null}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Promo & gift codes only apply to product orders */}
          {!giftCardsOnly ? (
            <section className="rounded-2xl border border-[#e5e0d8] bg-white overflow-hidden">
              <div className="px-6 py-5 border-b border-[#e5e0d8]">
                <h2 className="font-serif text-base font-semibold text-[#1b2a4a]">
                  Promo &amp; Gift Cards
                </h2>
              </div>
              <div className="px-6 py-5 space-y-4">
                <p className="text-xs text-[#888]">
                  Use a promo code or a gift card — not both on the same order.
                </p>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <ShadInput
                      placeholder="Promo code (e.g. SAVE10)"
                      value={discountCode}
                      onChange={(e) => {
                        const next = e.target.value.toUpperCase();
                        setDiscountCode(next);
                        if (appliedPromoCode && next !== appliedPromoCode) {
                          clearAppliedPromo({ keepInput: true });
                          setDiscountCode(next);
                        }
                      }}
                      className="border-[#d1ccc3] focus-visible:ring-[#1b2a4a] rounded-xl font-mono"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isApplyingPromo}
                      onClick={handleApplyPromo}
                      className="flex-shrink-0 rounded-xl border-[#d1ccc3] text-[#1b2a4a] hover:bg-[#f0ece6]"
                    >
                      {isApplyingPromo ? "…" : "Apply"}
                    </Button>
                  </div>
                  {promoMessage ? (
                    <p
                      className={`text-xs ${
                        appliedPromoCode && discountAmount > 0
                          ? "text-emerald-700"
                          : "text-red-600"
                      }`}
                      role="status"
                    >
                      {promoMessage}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <ShadInput
                      placeholder="Gift card code"
                      value={giftCardCode}
                      onChange={(e) => {
                        const next = e.target.value.toUpperCase();
                        setGiftCardCode(next);
                        if (appliedGiftCardCode && next !== appliedGiftCardCode) {
                          clearAppliedGiftCard({ keepInput: true });
                          setGiftCardCode(next);
                        }
                      }}
                      className="border-[#d1ccc3] focus-visible:ring-[#1b2a4a] rounded-xl font-mono"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isApplyingGiftCard}
                      onClick={handleApplyGiftCard}
                      className="flex-shrink-0 rounded-xl border-[#d1ccc3] text-[#1b2a4a] hover:bg-[#f0ece6]"
                    >
                      {isApplyingGiftCard ? "…" : "Apply"}
                    </Button>
                  </div>
                  {giftCardMessage ? (
                    <p
                      className={`text-xs ${
                        appliedGiftCardCode && giftCardAmount > 0
                          ? "text-emerald-700"
                          : "text-red-600"
                      }`}
                      role="status"
                    >
                      {giftCardMessage}
                    </p>
                  ) : null}
                </div>

                {isLoggedIn ? (
                  <div className="space-y-3 border-t border-[#e5e0d8] pt-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-medium text-[#1b2a4a]">
                        Loyalty points
                      </p>
                      <p className="text-sm tabular-nums text-[#666]">
                        {loyaltyPoints} pts
                      </p>
                    </div>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-[#e5e0d8]"
                      role="progressbar"
                      aria-valuenow={Math.round(loyaltyPreview.ratio * 100)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Progress toward redeemable rewards"
                    >
                      <div
                        className="h-full rounded-full bg-[#1b2a4a] transition-[width] duration-500 ease-out"
                        style={{ width: `${loyaltyPreview.ratio * 100}%` }}
                      />
                    </div>
                    <p className="text-xs text-[#888]">
                      {loyaltyPreview.unlocked
                        ? previewRedeemPts > 0
                          ? `Redeem up to ${previewRedeemPts} pts (−${formatCurrency(pointsToCad(previewRedeemPts))}) on this order.`
                          : "Points unlocked — nothing left on this order to cover."
                        : `${loyaltyPreview.remaining} pts to unlock rewards (${MIN_REDEEM_POINTS} min).`}
                    </p>
                    <div className="flex items-center gap-2">
                      {redeemLoyalty && loyaltyDiscountAmount > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={clearAppliedLoyalty}
                          className="rounded-xl border-[#d1ccc3] text-[#1b2a4a] hover:bg-[#f0ece6]"
                        >
                          Remove points
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={
                            isApplyingLoyalty ||
                            !loyaltyPreview.unlocked ||
                            previewRedeemPts <= 0
                          }
                          onClick={handleApplyLoyalty}
                          className="rounded-xl border-[#d1ccc3] text-[#1b2a4a] hover:bg-[#f0ece6] disabled:opacity-50"
                        >
                          {isApplyingLoyalty ? "…" : "Apply points"}
                        </Button>
                      )}
                    </div>
                    {loyaltyMessage ? (
                      <p
                        className={`text-xs ${
                          redeemLoyalty && loyaltyDiscountAmount > 0
                            ? "text-emerald-700"
                            : "text-red-600"
                        }`}
                        role="status"
                      >
                        {loyaltyMessage}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Error */}
          {error && (
            <div className="flex items-start gap-3 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700" role="alert">
              <svg className="size-4 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {error}
            </div>
          )}

          {/* CTA */}
          <Button
            type="submit"
            disabled={isSubmitting || (!isLoggedIn && !email)}
            className="w-full h-14 rounded-2xl bg-[#1b2a4a] hover:bg-[#2a3d6a] text-white text-base font-semibold transition-all disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-2">
                <svg className="size-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Processing…
              </span>
            ) : (
              <span className="flex items-center justify-between w-full px-2">
                <span>Continue to Delivery</span>
                <span className="flex items-center gap-1 opacity-80">
                  {formatCurrency(total)}
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                  </svg>
                </span>
              </span>
            )}
          </Button>

          <p className="text-center text-xs text-[#aaa] flex items-center justify-center gap-1.5">
            <svg className="size-3.5 text-emerald-500" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
            </svg>
            Secure SSL encryption · Your info is protected
          </p>
        </div>

        {/* ── Right Column: Order Summary ── */}
        <div className="lg:sticky lg:top-24">
          <OrderSummary
            items={typedCartItems}
            subtotal={subtotal}
            discountAmount={discountAmount}
            giftCardAmount={giftCardAmount}
            loyaltyDiscountAmount={loyaltyDiscountAmount}
            loyaltyPointsRedeemed={loyaltyPointsRedeemed}
            shipping={shipping}
            tax={tax}
            taxRatePercent={taxRatePercent}
            total={total}
            discountCode={appliedPromoCode}
            giftCardCode={appliedGiftCardCode}
          />
        </div>
      </div>
    </form>
  );
}

export default function CheckoutPhase1() {
  return <CheckoutForm />;
}