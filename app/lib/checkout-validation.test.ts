import { describe, expect, it } from "vitest";
import { validatePhase2Fields } from "~/lib/checkout-validation";

describe("validatePhase2Fields", () => {
  it("requires phone and delivery date for hospital drops", () => {
    const missing = validatePhase2Fields({
      isGiftCardsOnly: false,
      deliveryLocationId: "loc-1",
      deliveryLocationType: "hospital",
      deliveryTimeSlotId: "slot-1",
      shippingMethod: "hospital_free",
      billingAddress: {},
    });
    expect(missing.fieldErrors.phone).toBeTruthy();
    expect(missing.fieldErrors.deliveryDate).toBeTruthy();

    const ok = validatePhase2Fields({
      isGiftCardsOnly: false,
      deliveryLocationId: "loc-1",
      deliveryLocationType: "hospital",
      deliveryTimeSlotId: "slot-1",
      deliveryDate: "2026-12-14",
      shippingMethod: "hospital_free",
      billingAddress: { phone: "9025550100", country: "CA" },
    });
    expect(ok.fieldErrors.phone).toBeUndefined();
    expect(ok.fieldErrors.deliveryDate).toBeUndefined();
    expect(ok.phone).toBe("+19025550100");
  });

  it("requires phone on custom address", () => {
    const missing = validatePhase2Fields({
      isGiftCardsOnly: false,
      deliveryLocationId: "other-custom",
      deliveryLocationType: "other",
      shippingMethod: "standard",
      billingAddress: {
        name: "Alex",
        line1: "123 Spring Garden Rd",
        city: "Halifax",
        province: "NS",
        postalCode: "B3H 1A1",
        country: "CA",
      },
    });
    expect(missing.fieldErrors.phone).toBeTruthy();

    const ok = validatePhase2Fields({
      isGiftCardsOnly: false,
      deliveryLocationId: "other-custom",
      deliveryLocationType: "other",
      shippingMethod: "standard",
      billingAddress: {
        name: "Alex",
        line1: "123 Spring Garden Rd",
        city: "Halifax",
        province: "NS",
        postalCode: "B3H 1A1",
        country: "CA",
        phone: "(902) 555-0100",
      },
    });
    expect(Object.keys(ok.fieldErrors)).toHaveLength(0);
    expect(ok.address?.phone).toBe("+19025550100");
  });

  it("skips phone and date for gift-card-only", () => {
    const result = validatePhase2Fields({
      isGiftCardsOnly: true,
      shippingMethod: "standard",
    });
    expect(Object.keys(result.fieldErrors)).toHaveLength(0);
  });
});
