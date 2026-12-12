import { useNavigate, useLoaderData, Link } from "react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Route } from "./+types/checkout-shipping";
import { useCheckout } from "~/lib/checkout-context";
import { cn, formatCurrency } from "~/lib/utils";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/shadcn-badge";
import { Button } from "~/components/ui/shadcn-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "~/components/ui/field";
import { Input } from "~/components/ui/shadcn-input";
import {
  NativeSelect,
  NativeSelectOption,
} from "~/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Separator } from "~/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { tryDb } from "~/db.server";
import {
  eligibleDeliveryDates,
  formatDeliveryDateLabel,
  slotsForDate,
} from "~/lib/delivery-schedule";
import { GIFT_CARD_NO_POINTS_MESSAGE, pointsForOrderEarn } from "~/lib/loyalty";
import { getCustomer } from "~/lib/session.server";
import type { LocationType } from "@prisma/client";
import { CA_PROVINCES } from "~/lib/validation";
import {
  ChevronDown,
  CircleAlert,
  Hospital,
  Lock,
  Mail,
  Package,
  Phone,
  RotateCcw,
  Search,
} from "lucide-react";

type DeliveryLocationData = {
  id: string;
  name: string;
  type: LocationType;
  freeDelivery: boolean;
  line1: string;
  line2: string | null;
  city: string;
  province: string;
  postalCode: string;
  timeSlots: Array<{
    id: string;
    label: string;
    startTime: string;
    endTime: string;
    dayOfWeek: number;
    maxOrders: number | null;
  }>;
};

function formatTimeRange(start: string, end: string) {
  const fmt = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const hour = h % 12 || 12;
    return `${hour}:${String(m).padStart(2, "0")} ${period}`;
  };
  return `${fmt(start)} – ${fmt(end)}`;
}

export async function loader({ request }: Route.LoaderArgs) {
  const db = tryDb();
  const customer = db ? await getCustomer(request) : null;

  const locations = db
    ? await db.deliveryLocation.findMany({
        where: { isActive: true },
        include: {
          timeSlots: {
            where: { isActive: true },
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
            select: {
              id: true,
              label: true,
              startTime: true,
              endTime: true,
              dayOfWeek: true,
              maxOrders: true,
            },
          },
        },
        orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
      })
    : [];

  return {
    locations,
    savedAddresses:
      customer?.addresses.map((a) => ({
        id: a.id,
        label: a.label,
        line1: a.line1,
        line2: a.line2,
        city: a.city,
        province: a.province,
        postalCode: a.postalCode,
        country: a.country,
        isDefault: a.isDefault,
      })) ?? [],
    customerName: customer?.name ?? "",
  };
}

function LocationOption({ location }: { location: DeliveryLocationData }) {
  return (
    <FieldLabel className="rounded-xl border border-input p-3.5 has-data-checked:border-primary has-data-checked:bg-primary/5">
      <Field orientation="horizontal" className="items-start">
        <RadioGroupItem value={location.id} className="mt-0.5" />
        <FieldContent className="min-w-0">
          <FieldTitle className="text-primary">{location.name}</FieldTitle>
          <FieldDescription>
            {location.line1}
            {location.line2 ? `, ${location.line2}` : ""}
            {location.city ? `, ${location.city}` : ""}
            {location.postalCode ? ` ${location.postalCode}` : ""}
          </FieldDescription>
          {location.freeDelivery ? (
            <Badge variant="secondary" className="mt-2 w-fit">
              Free Shift Drop
            </Badge>
          ) : null}
        </FieldContent>
      </Field>
    </FieldLabel>
  );
}

function SectionCardHeader({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: typeof Hospital;
  title: string;
  subtitle?: string;
}) {
  return (
    <CardHeader className="border-b">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-primary">
          <Icon strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0">
          <CardTitle className="font-semibold text-primary">{title}</CardTitle>
          {subtitle ? <CardDescription>{subtitle}</CardDescription> : null}
        </div>
      </div>
    </CardHeader>
  );
}

export default function CheckoutPhase2() {
  const { locations, savedAddresses, customerName } = useLoaderData<typeof loader>();
  const { updatePhase1, updatePhase2, formData, hydrated } = useCheckout();
  const { phase1, cartItems } = formData ?? {};
  const navigate = useNavigate();

  const hospitals = locations.filter((l) => l.type === "hospital");
  const clinics = locations.filter((l) => l.type === "clinic");
  const defaultAddress = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];

  const [deliveryMode, setDeliveryMode] = useState<"shift-drop" | "ship" | null>(null);
  const [browsingSites, setBrowsingSites] = useState(true);
  const [locationQuery, setLocationQuery] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [selectedDeliveryDate, setSelectedDeliveryDate] = useState<string>("");
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string | null>(null);
  const [shippingMethod, setShippingMethod] = useState<"standard" | "express">("standard");
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<string | null>(
    defaultAddress?.id ?? null
  );

  const [billingName, setBillingName] = useState(customerName);
  const [billingLine1, setBillingLine1] = useState(defaultAddress?.line1 ?? "");
  const [billingLine2, setBillingLine2] = useState(defaultAddress?.line2 ?? "");
  const [billingCity, setBillingCity] = useState(defaultAddress?.city ?? "Halifax");
  const [billingProvince, setBillingProvince] = useState(defaultAddress?.province ?? "NS");
  const [billingPostal, setBillingPostal] = useState(defaultAddress?.postalCode ?? "");
  const [billingPhone, setBillingPhone] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const selectedLocation = locations.find((l) => l.id === selectedLocationId);
  const isHospitalOrClinic =
    selectedLocation?.type === "hospital" || selectedLocation?.type === "clinic";
  const isOther = selectedLocationId === "other-custom";

  const locationNeedle = locationQuery.trim().toLowerCase();
  const filteredHospitals = useMemo(() => {
    if (!locationNeedle) return hospitals;
    return hospitals.filter(
      (loc) =>
        loc.name.toLowerCase().includes(locationNeedle) ||
        loc.city.toLowerCase().includes(locationNeedle) ||
        loc.line1.toLowerCase().includes(locationNeedle) ||
        (loc.postalCode ?? "").toLowerCase().includes(locationNeedle)
    );
  }, [hospitals, locationNeedle]);
  const filteredClinics = useMemo(() => {
    if (!locationNeedle) return clinics;
    return clinics.filter(
      (loc) =>
        loc.name.toLowerCase().includes(locationNeedle) ||
        loc.city.toLowerCase().includes(locationNeedle) ||
        loc.line1.toLowerCase().includes(locationNeedle) ||
        (loc.postalCode ?? "").toLowerCase().includes(locationNeedle)
    );
  }, [clinics, locationNeedle]);

  const eligibleDates = useMemo(
    () =>
      selectedLocation && isHospitalOrClinic
        ? eligibleDeliveryDates(selectedLocation.timeSlots)
        : [],
    [selectedLocation, isHospitalOrClinic]
  );
  const availableTimeSlots = useMemo(
    () =>
      selectedLocation && selectedDeliveryDate
        ? slotsForDate(selectedLocation.timeSlots, selectedDeliveryDate)
        : [],
    [selectedLocation, selectedDeliveryDate]
  );
  const formTopRef = useRef<HTMLDivElement>(null);
  const scheduleRef = useRef<HTMLDivElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);

  function selectLocation(id: string) {
    setSelectedLocationId(id);
    setSelectedTimeSlot(null);
    setFieldErrors({});
    setError(null);
    const loc = locations.find((l) => l.id === id);
    if (loc && (loc.type === "hospital" || loc.type === "clinic")) {
      const nextDates = eligibleDeliveryDates(loc.timeSlots);
      setSelectedDeliveryDate(nextDates[0] ?? "");
      setBrowsingSites(false);
      setDeliveryMode("shift-drop");
    } else {
      setSelectedDeliveryDate("");
      if (id === "other-custom") {
        setDeliveryMode("ship");
        setBrowsingSites(false);
      }
    }
  }

  function chooseDeliveryMode(mode: "shift-drop" | "ship") {
    setDeliveryMode(mode);
    setError(null);
    setFieldErrors({});
    setLocationQuery("");
    if (mode === "ship") {
      selectLocation("other-custom");
      return;
    }
    setSelectedLocationId(null);
    setSelectedDeliveryDate("");
    setSelectedTimeSlot(null);
    setBrowsingSites(true);
  }

  useEffect(() => {
    if (!isHospitalOrClinic || browsingSites) return;
    const id = window.setTimeout(() => {
      scheduleRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      phoneInputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(id);
  }, [isHospitalOrClinic, browsingSites, selectedLocationId]);

  useEffect(() => {
    if (!error && Object.keys(fieldErrors).length === 0) return;
    if (fieldErrors.phone) {
      phoneInputRef.current?.focus();
      return;
    }
    formTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [error, fieldErrors]);

  const checkoutCartItems = cartItems ?? [];
  const isGiftCardsOnly =
    Boolean(phase1?.hasGiftCards && !phase1?.hasProducts) ||
    (checkoutCartItems.length > 0 &&
      checkoutCartItems.every(
        (item) => item.kind === "gift_card" || item.productId === "gift-card"
      ));

  const shippingCost = isGiftCardsOnly
    ? 0
    : isHospitalOrClinic
      ? 0
      : shippingMethod === "express"
        ? 15
        : (phase1?.subtotal ?? 0) >= 100
          ? 0
          : 9.95;

  const discountAmount = phase1?.discountAmount ?? 0;
  const giftCardCode = (phase1?.giftCardCode ?? "").trim().toUpperCase();
  const giftCardBalance = Math.max(
    0,
    Number(phase1?.giftCardBalance ?? phase1?.giftCardAmount ?? 0)
  );
  const giftCardAmount =
    giftCardCode && giftCardBalance > 0
      ? Math.round(
          Math.min(
            giftCardBalance,
            Math.max(0, (phase1?.subtotal ?? 0) - discountAmount) + shippingCost
          ) * 100
        ) / 100
      : 0;
  const estimatedTotal = Math.max(
    0,
    (phase1?.subtotal ?? 0) - discountAmount - giftCardAmount + shippingCost
  );

  const canContinue = isGiftCardsOnly
    ? true
    : !!selectedLocationId &&
      !!billingPhone.trim() &&
      (isHospitalOrClinic
        ? !!selectedDeliveryDate && !!selectedTimeSlot
        : true) &&
      (!isOther ||
        (!!billingName && !!billingLine1 && !!billingCity && !!billingPostal));

  const handleContinue = async () => {
    if (!canContinue || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    setFieldErrors({});

    const selectedSlot = availableTimeSlots.find((s) => s.id === selectedTimeSlot);
    const billingAddress = isGiftCardsOnly
      ? {
          name: "",
          line1: "",
          line2: "",
          city: "",
          province: "",
          postalCode: "",
          country: "CA",
        }
      : isOther
        ? {
            name: billingName,
            line1: billingLine1,
            line2: billingLine2,
            city: billingCity,
            province: billingProvince,
            postalCode: billingPostal,
            country: "CA",
            phone: billingPhone,
          }
        : selectedLocation
          ? {
              name: billingName || "",
              line1: selectedLocation.line1,
              line2: selectedLocation.line2 ?? "",
              city: selectedLocation.city,
              province: selectedLocation.province,
              postalCode: selectedLocation.postalCode,
              country: "CA",
              phone: billingPhone,
            }
          : {
              name: "",
              line1: "",
              line2: "",
              city: "",
              province: "",
              postalCode: "",
              country: "CA",
              phone: billingPhone,
            };

    try {
      const formData = new FormData();
      formData.append("isGiftCardsOnly", isGiftCardsOnly ? "1" : "0");
      formData.append(
        "deliveryLocationId",
        isGiftCardsOnly ? "" : isOther ? "other-custom" : selectedLocationId ?? ""
      );
      formData.append(
        "deliveryLocationType",
        isGiftCardsOnly ? "other" : isOther ? "other" : selectedLocation?.type ?? "other"
      );
      formData.append(
        "deliveryLocationName",
        isGiftCardsOnly
          ? "Digital delivery"
          : isOther
            ? "Custom Address"
            : selectedLocation?.name ?? ""
      );
      formData.append("deliveryTimeSlotId", selectedTimeSlot ?? "");
      formData.append(
        "deliveryTimeSlotLabel",
        selectedSlot
          ? `${selectedSlot.label} (${formatTimeRange(selectedSlot.startTime, selectedSlot.endTime)})`
          : ""
      );
      formData.append(
        "deliveryDate",
        isHospitalOrClinic ? selectedDeliveryDate : ""
      );
      formData.append(
        "shippingMethod",
        isHospitalOrClinic ? "hospital_free" : shippingMethod
      );
      formData.append("billingAddress", JSON.stringify(billingAddress));
      formData.append("cartItems", JSON.stringify(checkoutCartItems));
      formData.append("promoCode", (phase1?.promoCode ?? "").trim());
      formData.append(
        "giftCardCode",
        (phase1?.giftCardAmount ?? 0) > 0 ? (phase1?.giftCardCode ?? "").trim() : ""
      );
      formData.append("email", phase1?.email ?? "");
      if (phase1?.redeemLoyalty) {
        formData.append("redeemLoyalty", "1");
      }

      const response = await fetch("/api/checkout/phase2", {
        method: "POST",
        body: formData,
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      let result: {
        success?: boolean;
        phase2Data?: Parameters<typeof updatePhase2>[0] & {
          billingAddress?: typeof billingAddress;
        };
        giftCardCode?: string;
        giftCardAmount?: number;
        giftCardBalance?: number;
        discountAmount?: number;
        promoCode?: string;
        loyaltyPointsRedeemed?: number;
        loyaltyDiscountAmount?: number;
        redirectTo?: string;
        error?: string;
        fieldErrors?: Record<string, string>;
      } | null = null;
      try {
        result = await response.json();
      } catch {
        result = null;
      }
      if (!result || !response.ok || !result.success || !result.phase2Data) {
        setFieldErrors(result?.fieldErrors ?? {});
        setError(result?.error || "Unable to save shipping details.");
        setIsSubmitting(false);
        return;
      }

      if (
        typeof result.giftCardAmount === "number" ||
        typeof result.giftCardBalance === "number" ||
        typeof result.discountAmount === "number" ||
        typeof result.loyaltyPointsRedeemed === "number" ||
        typeof result.loyaltyDiscountAmount === "number" ||
        typeof result.giftCardCode === "string" ||
        typeof result.promoCode === "string"
      ) {
        updatePhase1({
          ...(typeof result.giftCardCode === "string"
            ? { giftCardCode: result.giftCardCode }
            : {}),
          ...(typeof result.giftCardAmount === "number"
            ? { giftCardAmount: result.giftCardAmount }
            : {}),
          ...(typeof result.giftCardBalance === "number"
            ? { giftCardBalance: result.giftCardBalance }
            : {}),
          ...(typeof result.promoCode === "string"
            ? { promoCode: result.promoCode }
            : {}),
          ...(typeof result.discountAmount === "number"
            ? { discountAmount: result.discountAmount }
            : {}),
          ...(typeof result.loyaltyPointsRedeemed === "number"
            ? { loyaltyPointsRedeemed: result.loyaltyPointsRedeemed }
            : {}),
          ...(typeof result.loyaltyDiscountAmount === "number"
            ? { loyaltyDiscountAmount: result.loyaltyDiscountAmount }
            : {}),
          ...(typeof result.loyaltyPointsRedeemed === "number"
            ? { redeemLoyalty: result.loyaltyPointsRedeemed > 0 }
            : {}),
        });
      }

      updatePhase2({
        ...result.phase2Data,
        billingAddress: result.phase2Data.billingAddress ?? billingAddress,
      });
      navigate(result.redirectTo || "/checkout/payment");
    } catch {
      setError("Unable to reach the server. Please try again.");
      setIsSubmitting(false);
    }
  };

  if (!hydrated) {
    return (
      <div className="flex items-center justify-center py-24">
        <svg className="size-6 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      </div>
    );
  }

  if (!phase1) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-muted-foreground">Please complete the previous step first.</p>
        <Button asChild variant="default">
          <Link to="/checkout">Go to Cart</Link>
        </Button>
      </div>
    );
  }

  const lockedPhase1 = phase1;
  const shippingLabel =
    isGiftCardsOnly || isHospitalOrClinic || shippingCost === 0
      ? "Free"
      : shippingMethod === "express"
        ? "$15.00"
        : "$9.95";
  const shippingIsFree = isGiftCardsOnly || isHospitalOrClinic || shippingCost === 0;
  const earnPts = pointsForOrderEarn({
    subtotal: lockedPhase1.subtotal ?? 0,
    discountAmount,
    giftCardAmount,
    loyaltyDiscountAmount: lockedPhase1.loyaltyDiscountAmount ?? 0,
  });
  const selectedSlot = availableTimeSlots.find((s) => s.id === selectedTimeSlot);

  const shippingMethodOptions = [
    {
      id: "standard" as const,
      label: "Standard",
      price: (phase1.subtotal ?? 0) >= 100 ? "Free" : "$9.95",
      eta: "3–5 days",
    },
    {
      id: "express" as const,
      label: "Express",
      price: "$15.00",
      eta: "1–2 days",
    },
  ];

  function renderOrderSummary() {
    return (
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader className="border-b">
            <CardTitle className="font-serif font-semibold text-primary">
              Your Selection
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex justify-between text-muted-foreground">
              <span>Items</span>
              <span className="font-medium text-primary">
                {formatCurrency(lockedPhase1.subtotal ?? 0)}
              </span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between gap-3 text-muted-foreground">
                <span className="flex flex-wrap items-center gap-1.5">
                  Discount
                  {lockedPhase1.promoCode ? (
                    <Badge variant="secondary" className="font-mono">
                      {lockedPhase1.promoCode}
                    </Badge>
                  ) : null}
                </span>
                <span className="font-medium text-primary">
                  −{formatCurrency(discountAmount)}
                </span>
              </div>
            )}
            {giftCardAmount > 0 && (
              <div className="flex justify-between gap-3 text-muted-foreground">
                <span className="flex flex-wrap items-center gap-1.5">
                  Gift card
                  {giftCardCode ? (
                    <Badge variant="secondary" className="font-mono">
                      {giftCardCode}
                    </Badge>
                  ) : null}
                </span>
                <span className="font-medium text-primary">
                  −{formatCurrency(giftCardAmount)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Shipping</span>
              {shippingIsFree ? (
                <Badge variant="secondary">{shippingLabel}</Badge>
              ) : (
                <span className="font-medium text-primary">{shippingLabel}</span>
              )}
            </div>
            {earnPts > 0 ? (
              <div className="flex justify-between text-primary">
                <span>Points you&apos;ll earn</span>
                <span className="font-medium">+{earnPts} pts</span>
              </div>
            ) : giftCardAmount > 0 ? (
              <div className="flex justify-between text-muted-foreground">
                <span>Points you&apos;ll earn</span>
                <span>0 pts</span>
              </div>
            ) : null}
            {giftCardAmount > 0 ? (
              <p className="text-xs text-muted-foreground" role="status">
                {GIFT_CARD_NO_POINTS_MESSAGE}
              </p>
            ) : null}
            {selectedLocation ? (
              <>
                <Separator />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs text-muted-foreground">Delivering to:</p>
                  <p className="text-xs font-medium text-primary">{selectedLocation.name}</p>
                  {selectedDeliveryDate ? (
                    <p className="text-xs text-muted-foreground">
                      {formatDeliveryDateLabel(selectedDeliveryDate)}
                    </p>
                  ) : null}
                  {selectedSlot ? (
                    <p className="text-xs text-muted-foreground">
                      {selectedSlot.label} ·{" "}
                      {formatTimeRange(selectedSlot.startTime, selectedSlot.endTime)}
                    </p>
                  ) : null}
                </div>
              </>
            ) : isOther ? (
              <>
                <Separator />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs text-muted-foreground">Delivering to:</p>
                  <p className="text-xs font-medium text-primary">Custom address</p>
                </div>
              </>
            ) : null}
            <Separator />
            <div className="flex justify-between font-semibold text-primary">
              <span>Estimated total</span>
              <span className="tabular-nums">{formatCurrency(estimatedTotal)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-3">
            {[
              { Icon: Lock, text: "Secure checkout" },
              { Icon: RotateCcw, text: "Easy 30-day returns" },
              { Icon: Mail, text: "Email confirmation right away" },
            ].map(({ Icon, text }) => (
              <div
                key={text}
                className="flex items-center gap-2.5 text-xs text-muted-foreground"
              >
                <Icon className="size-4 shrink-0 text-primary/70" strokeWidth={1.75} aria-hidden />
                {text}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    );
  }

  const shiftDropSitesAvailable = hospitals.length > 0 || clinics.length > 0;

  const contactScheduleSection =
    isHospitalOrClinic && !browsingSites ? (
      <div ref={scheduleRef} className="scroll-mt-24">
        <Card className="min-w-0">
          <SectionCardHeader
            icon={Phone}
            title="Contact & schedule"
            subtitle="Phone is for delivery day only — not marketing."
          />
          <CardContent className="min-w-0">
            <FieldGroup>
              <Field data-invalid={Boolean(fieldErrors.phone)}>
                <FieldLabel htmlFor="delivery-phone">Phone *</FieldLabel>
                <Input
                  ref={phoneInputRef}
                  id="delivery-phone"
                  type="tel"
                  inputMode="tel"
                  value={billingPhone}
                  onChange={(e) => setBillingPhone(e.target.value)}
                  placeholder="(902) 555-0100"
                  autoComplete="tel"
                  className="w-full max-w-md"
                  required
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby="delivery-phone-hint"
                />
                <FieldDescription id="delivery-phone-hint">
                  So we can reach you if there&apos;s a delivery question.
                </FieldDescription>
                <FieldError>{fieldErrors.phone}</FieldError>
              </Field>

              <FieldSet className="min-w-0">
                <FieldLegend variant="label">Delivery date *</FieldLegend>
                <FieldDescription>
                  Available days only — at least 24 hours out, within 30 days (Atlantic).
                </FieldDescription>
                {eligibleDates.length === 0 ? (
                  <Alert>
                    <CircleAlert aria-hidden />
                    <AlertDescription>
                      No delivery dates are open for this location right now. Try another site.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={selectedDeliveryDate}
                    onValueChange={(v) => {
                      if (v) {
                        setSelectedDeliveryDate(v);
                        setSelectedTimeSlot(null);
                      }
                    }}
                    aria-label="Delivery date"
                    className="flex w-full max-w-full flex-wrap"
                  >
                    {eligibleDates.map((iso) => (
                      <ToggleGroupItem
                        key={iso}
                        value={iso}
                        className="h-auto min-h-11 min-w-0 px-3 py-2 text-left data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary/90 data-[state=on]:hover:text-primary-foreground"
                      >
                        {formatDeliveryDateLabel(iso)}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                )}
                <FieldError>{fieldErrors.deliveryDate}</FieldError>
              </FieldSet>

              {selectedDeliveryDate ? (
                <FieldSet className="min-w-0">
                  <FieldLegend variant="label">Time slot *</FieldLegend>
                  {availableTimeSlots.length === 0 ? (
                    <FieldDescription>No time slots on this date. Pick another day.</FieldDescription>
                  ) : (
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      value={selectedTimeSlot ?? undefined}
                      onValueChange={(v) => {
                        if (v) setSelectedTimeSlot(v);
                      }}
                      aria-label="Time slot"
                      className="grid w-full grid-cols-1 md:grid-cols-2"
                    >
                      {availableTimeSlots.map((slot) => (
                        <ToggleGroupItem
                          key={slot.id}
                          value={slot.id}
                          className="h-auto min-h-14 w-full min-w-0 flex-col whitespace-normal px-3 py-3 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary/90 data-[state=on]:hover:text-primary-foreground"
                        >
                          <span className="text-sm font-semibold break-words">{slot.label}</span>
                          <span className="text-xs font-normal break-words text-muted-foreground group-data-[state=on]/toggle:text-primary-foreground/75">
                            {formatTimeRange(slot.startTime, slot.endTime)}
                          </span>
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )}
                  <FieldError>{fieldErrors.deliveryTimeSlotId}</FieldError>
                </FieldSet>
              ) : null}
            </FieldGroup>
          </CardContent>
        </Card>
      </div>
    ) : null;

  const addressForm = (
    <FieldGroup>
      {savedAddresses.length > 0 && (
        <FieldSet>
          <FieldLegend variant="label">Saved addresses</FieldLegend>
          <div className="flex flex-col gap-2">
            {savedAddresses.map((addr) => (
              <button
                key={addr.id}
                type="button"
                aria-pressed={selectedSavedAddressId === addr.id}
                onClick={() => {
                  setSelectedSavedAddressId(addr.id);
                  setBillingLine1(addr.line1);
                  setBillingLine2(addr.line2 ?? "");
                  setBillingCity(addr.city);
                  setBillingProvince(addr.province);
                  setBillingPostal(addr.postalCode);
                }}
                className={cn(
                  "flex w-full flex-col gap-0.5 rounded-xl border p-3 text-left transition-colors hover:bg-muted/50",
                  selectedSavedAddressId === addr.id
                    ? "border-primary bg-primary/5"
                    : "border-border"
                )}
              >
                <span className="flex items-center gap-2 text-sm font-medium text-primary">
                  {addr.label || "Saved address"}
                  {addr.isDefault ? <Badge variant="secondary">Default</Badge> : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {addr.line1}
                  {addr.line2 ? `, ${addr.line2}` : ""}, {addr.city}, {addr.province}{" "}
                  {addr.postalCode}
                </span>
              </button>
            ))}
            <button
              type="button"
              aria-pressed={selectedSavedAddressId === null}
              onClick={() => setSelectedSavedAddressId(null)}
              className={cn(
                "w-full rounded-xl border p-3 text-left text-sm font-medium transition-colors hover:bg-muted/50",
                selectedSavedAddressId === null
                  ? "border-primary bg-primary/5 text-primary"
                  : "border-border text-muted-foreground"
              )}
            >
              Enter a new address
            </button>
          </div>
        </FieldSet>
      )}

      <FieldSet>
        <FieldLegend variant="label">Shipping method</FieldLegend>
        <ToggleGroup
          type="single"
          variant="outline"
          value={shippingMethod}
          onValueChange={(v) => {
            if (v) setShippingMethod(v as "standard" | "express");
          }}
          aria-label="Shipping method"
          className="grid w-full grid-cols-1 min-[400px]:grid-cols-2"
        >
          {shippingMethodOptions.map((method) => (
            <ToggleGroupItem
              key={method.id}
              value={method.id}
              className="h-auto w-full min-w-0 flex-col items-start justify-start gap-0.5 whitespace-normal p-3 text-left data-[state=on]:border-primary data-[state=on]:bg-primary/5 data-[state=on]:text-primary"
            >
              <span className="text-xs font-semibold">{method.label}</span>
              <span className="text-sm font-bold">{method.price}</span>
              <span className="text-xs font-normal text-muted-foreground">{method.eta}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </FieldSet>

      <Field>
        <FieldLabel htmlFor="ship-name">Full Name *</FieldLabel>
        <Input
          id="ship-name"
          value={billingName}
          onChange={(e) => setBillingName(e.target.value)}
          placeholder="Your name"
          autoComplete="name"
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="ship-line1">Address Line 1 *</FieldLabel>
        <Input
          id="ship-line1"
          value={billingLine1}
          onChange={(e) => setBillingLine1(e.target.value)}
          placeholder="123 Main St"
          autoComplete="address-line1"
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="ship-line2">Address Line 2</FieldLabel>
        <Input
          id="ship-line2"
          value={billingLine2}
          onChange={(e) => setBillingLine2(e.target.value)}
          placeholder="Apt, Suite, etc."
          autoComplete="address-line2"
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="ship-city">City *</FieldLabel>
          <Input
            id="ship-city"
            value={billingCity}
            onChange={(e) => setBillingCity(e.target.value)}
            placeholder="Halifax"
            autoComplete="address-level2"
            required
          />
        </Field>
        <Field data-invalid={Boolean(fieldErrors.province)}>
          <FieldLabel htmlFor="ship-province">Province *</FieldLabel>
          <NativeSelect
            id="ship-province"
            value={billingProvince}
            onChange={(e) => setBillingProvince(e.target.value)}
            className="w-full [&_select]:h-11"
            required
            aria-invalid={Boolean(fieldErrors.province)}
          >
            {CA_PROVINCES.map((code) => (
              <NativeSelectOption key={code} value={code}>
                {code}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldError>{fieldErrors.province}</FieldError>
        </Field>
        <Field data-invalid={Boolean(fieldErrors.postalCode)}>
          <FieldLabel htmlFor="ship-postal">Postal Code *</FieldLabel>
          <Input
            id="ship-postal"
            value={billingPostal}
            onChange={(e) => setBillingPostal(e.target.value)}
            placeholder="B3H 3A7"
            autoComplete="postal-code"
            required
            aria-invalid={Boolean(fieldErrors.postalCode)}
          />
          <FieldError>{fieldErrors.postalCode}</FieldError>
        </Field>
      </div>

      <Field data-invalid={Boolean(fieldErrors.phone)}>
        <FieldLabel htmlFor="ship-phone">Phone *</FieldLabel>
        <Input
          ref={phoneInputRef}
          id="ship-phone"
          type="tel"
          inputMode="tel"
          value={billingPhone}
          onChange={(e) => setBillingPhone(e.target.value)}
          placeholder="(902) 555-0100"
          autoComplete="tel"
          required
          aria-invalid={Boolean(fieldErrors.phone)}
          aria-describedby="ship-phone-hint"
        />
        <FieldDescription id="ship-phone-hint">
          So we can reach you on delivery day — not used for marketing.
        </FieldDescription>
        <FieldError>{fieldErrors.phone}</FieldError>
      </Field>
    </FieldGroup>
  );

  const noSiteMatches =
    filteredHospitals.length === 0 && filteredClinics.length === 0;

  return (
    <>
      <div className="grid min-w-0 items-start gap-8 pb-28 lg:grid-cols-[minmax(0,1fr)_380px] lg:pb-0">
        <div ref={formTopRef} className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-2xl tracking-tight text-primary">
              Where should we deliver?
            </h2>
            <p className="text-sm text-muted-foreground">
              {isGiftCardsOnly
                ? "Gift cards are digital — no address needed."
                : "Choose Shift Drop or home shipping, then finish the details."}
            </p>
          </div>

          {/* Mobile order summary — visible before the long form */}
          <Collapsible className="lg:hidden">
            <Card className="gap-0 py-0">
              <CollapsibleTrigger className="group/trigger flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left">
                <span className="text-sm font-semibold text-primary">Order summary</span>
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="font-medium tabular-nums text-primary">
                    {formatCurrency(estimatedTotal)}
                  </span>
                  <ChevronDown
                    className="size-4 transition-transform group-data-[state=open]/trigger:rotate-180"
                    aria-hidden
                  />
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="border-t border-border p-4">{renderOrderSummary()}</div>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          {!isGiftCardsOnly && phase1.hasProducts && (
            <>
              <Card>
                <SectionCardHeader
                  icon={Package}
                  title="How should we deliver?"
                  subtitle="Pick one — you can switch anytime."
                />
                <CardContent>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={deliveryMode ?? undefined}
                    onValueChange={(v) => {
                      if (v === "shift-drop" || v === "ship") chooseDeliveryMode(v);
                    }}
                    aria-label="Delivery method"
                    className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2"
                  >
                    {shiftDropSitesAvailable ? (
                      <ToggleGroupItem
                        value="shift-drop"
                        className="h-auto w-full min-w-0 flex-col items-start justify-start gap-1 whitespace-normal p-4 text-left data-[state=on]:border-primary data-[state=on]:bg-primary/5 data-[state=on]:text-primary"
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold">
                          <Hospital className="size-4" strokeWidth={1.75} aria-hidden />
                          Shift Drop
                        </span>
                        <span className="text-xs font-normal text-muted-foreground">
                          Free delivery to your hospital or clinic
                        </span>
                      </ToggleGroupItem>
                    ) : null}
                    <ToggleGroupItem
                      value="ship"
                      className="h-auto w-full min-w-0 flex-col items-start justify-start gap-1 whitespace-normal p-4 text-left data-[state=on]:border-primary data-[state=on]:bg-primary/5 data-[state=on]:text-primary"
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <Package className="size-4" strokeWidth={1.75} aria-hidden />
                        Ship to an address
                      </span>
                      <span className="text-xs font-normal text-muted-foreground">
                        Standard or express to your door
                      </span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                </CardContent>
              </Card>

              {deliveryMode === "shift-drop" && (
                <>
                  {selectedLocation && isHospitalOrClinic && !browsingSites ? (
                    <Card>
                      <CardContent className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-col gap-1">
                          <p className="text-xs text-muted-foreground">Delivering to</p>
                          <p className="text-sm font-semibold text-primary">
                            {selectedLocation.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {selectedLocation.line1}
                            {selectedLocation.line2 ? `, ${selectedLocation.line2}` : ""}
                            {selectedLocation.city ? `, ${selectedLocation.city}` : ""}
                            {selectedLocation.postalCode ? ` ${selectedLocation.postalCode}` : ""}
                          </p>
                          <Badge variant="secondary" className="w-fit">
                            Free Shift Drop
                          </Badge>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setBrowsingSites(true);
                            setLocationQuery("");
                          }}
                        >
                          Change site
                        </Button>
                      </CardContent>
                    </Card>
                  ) : (
                    <Card>
                      <SectionCardHeader
                        icon={Hospital}
                        title="Choose a Shift Drop site"
                        subtitle="Free delivery to hospitals and clinics"
                      />
                      <CardContent className="flex flex-col gap-4">
                        <div className="relative">
                          <Search
                            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                          />
                          <Input
                            type="search"
                            value={locationQuery}
                            onChange={(e) => setLocationQuery(e.target.value)}
                            placeholder="Search by name, city, or postal code"
                            aria-label="Search Shift Drop sites"
                            className="w-full pl-9"
                          />
                        </div>

                        <RadioGroup
                          value={selectedLocationId ?? undefined}
                          onValueChange={selectLocation}
                          className="flex max-h-[22rem] flex-col gap-4 overflow-y-auto pr-1"
                        >
                          {filteredHospitals.length > 0 && (
                            <div className="flex flex-col gap-2">
                              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                Hospitals
                              </p>
                              {filteredHospitals.map((loc) => (
                                <LocationOption key={loc.id} location={loc} />
                              ))}
                            </div>
                          )}
                          {filteredClinics.length > 0 && (
                            <div className="flex flex-col gap-2">
                              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                Clinics
                              </p>
                              {filteredClinics.map((loc) => (
                                <LocationOption key={loc.id} location={loc} />
                              ))}
                            </div>
                          )}
                        </RadioGroup>

                        {noSiteMatches ? (
                          <p className="text-sm text-muted-foreground" role="status">
                            No sites match &ldquo;{locationQuery.trim()}&rdquo;. Try a different
                            search.
                          </p>
                        ) : null}

                        <Button
                          type="button"
                          variant="link"
                          className="h-auto w-fit p-0"
                          onClick={() => chooseDeliveryMode("ship")}
                        >
                          Need home delivery instead?
                        </Button>
                      </CardContent>
                    </Card>
                  )}

                  {contactScheduleSection}
                </>
              )}

              {deliveryMode === "ship" && (
                <Card>
                  <SectionCardHeader
                    icon={Package}
                    title="Ship to an address"
                    subtitle="Standard or express rates apply"
                  />
                  <CardContent className="flex flex-col gap-4">
                    {addressForm}
                    {shiftDropSitesAvailable ? (
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto w-fit p-0"
                        onClick={() => chooseDeliveryMode("shift-drop")}
                      >
                        Prefer free Shift Drop to a hospital or clinic?
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              )}
            </>
          )}

          {isGiftCardsOnly && (
            <Card>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  Gift cards are delivered digitally — no shipping address needed. Shipping is
                  free.
                </p>
              </CardContent>
            </Card>
          )}

          {error && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="hidden gap-3 sm:flex">
            <Button asChild variant="outline" size="lg" className="h-14 px-6">
              <Link to="/checkout">Back</Link>
            </Button>
            <Button
              type="button"
              variant="default"
              size="lg"
              onClick={handleContinue}
              disabled={!canContinue || isSubmitting}
              className="h-14 flex-1 text-base font-semibold"
            >
              {isSubmitting ? (
                "Saving delivery…"
              ) : (
                <span className="flex w-full items-center justify-between px-2">
                  <span>Continue to Payment</span>
                  <span className="tabular-nums opacity-80">{formatCurrency(estimatedTotal)}</span>
                </span>
              )}
            </Button>
          </div>
        </div>

        <div className="hidden lg:sticky lg:top-24 lg:block">{renderOrderSummary()}</div>
      </div>

      {/* Mobile sticky CTA — outside the grid so column order stays correct */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:hidden">
        <div className="mx-auto flex max-w-6xl gap-2">
          <Button asChild variant="outline" className="shrink-0 px-4">
            <Link to="/checkout">Back</Link>
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={handleContinue}
            disabled={!canContinue || isSubmitting}
            className="flex-1 font-semibold"
          >
            {isSubmitting ? "Saving…" : `Continue · ${formatCurrency(estimatedTotal)}`}
          </Button>
        </div>
      </div>
    </>
  );
}
