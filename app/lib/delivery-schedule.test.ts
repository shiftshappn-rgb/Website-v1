import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  eligibleDeliveryDates,
  halifaxDateString,
  isDateInHorizon,
  isSlotStartAllowed,
  slotsForDate,
  validateDeliveryDateForSlot,
  weekdayForIsoDate,
} from "~/lib/delivery-schedule";

const mondaySlots = [
  {
    id: "slot-mon-am",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "12:00",
    label: "Morning",
  },
  {
    id: "slot-mon-pm",
    dayOfWeek: 1,
    startTime: "16:00",
    endTime: "20:00",
    label: "Evening",
  },
];

describe("delivery-schedule", () => {
  it("parses weekdays for ISO dates in Halifax", () => {
    // 2026-12-14 is a Monday
    expect(weekdayForIsoDate("2026-12-14")).toBe(1);
    expect(weekdayForIsoDate("not-a-date")).toBeNull();
  });

  it("rejects past dates and dates beyond 30 days", () => {
    const now = new Date("2026-12-12T15:00:00.000Z");
    const today = halifaxDateString(now);
    const yesterday = addCalendarDays(today, -1)!;
    const tooFar = addCalendarDays(today, 31)!;

    expect(isDateInHorizon(yesterday, now)).toBe(false);
    expect(isDateInHorizon(tooFar, now)).toBe(false);
    expect(isDateInHorizon(addCalendarDays(today, 10)!, now)).toBe(true);

    const past = validateDeliveryDateForSlot(
      yesterday,
      { dayOfWeek: weekdayForIsoDate(yesterday) ?? 0, startTime: "08:00" },
      now
    );
    expect(past.ok).toBe(false);

    const far = validateDeliveryDateForSlot(
      tooFar,
      { dayOfWeek: weekdayForIsoDate(tooFar) ?? 0, startTime: "08:00" },
      now
    );
    expect(far.ok).toBe(false);
  });

  it("requires weekday match and 24h lead time", () => {
    // Friday Dec 11 2026 18:00 Halifax ≈ 22:00 UTC
    const now = new Date("2026-12-11T22:00:00.000Z");
    // Next Monday Dec 14 — morning 08:00 is >24h away
    const monday = "2026-12-14";
    expect(weekdayForIsoDate(monday)).toBe(1);

    const mismatch = validateDeliveryDateForSlot(
      monday,
      { dayOfWeek: 2, startTime: "08:00" },
      now
    );
    expect(mismatch.ok).toBe(false);

    const okMorning = validateDeliveryDateForSlot(
      monday,
      { dayOfWeek: 1, startTime: "08:00" },
      now
    );
    expect(okMorning.ok).toBe(true);

    // Same calendar day as now but slot start < 24h away should fail
    const today = halifaxDateString(now);
    const todayWeekday = weekdayForIsoDate(today)!;
    const soon = validateDeliveryDateForSlot(
      today,
      { dayOfWeek: todayWeekday, startTime: "23:00" },
      now
    );
    expect(soon.ok).toBe(false);
  });

  it("filters slots for a date and lists eligible dates", () => {
    const now = new Date("2026-12-11T22:00:00.000Z");
    const monday = "2026-12-14";
    const forMonday = slotsForDate(mondaySlots, monday, now);
    expect(forMonday.map((s) => s.id)).toEqual(["slot-mon-am", "slot-mon-pm"]);

    const tuesday = "2026-12-15";
    expect(slotsForDate(mondaySlots, tuesday, now)).toEqual([]);

    const dates = eligibleDeliveryDates(mondaySlots, now);
    expect(dates).toContain(monday);
    expect(dates.every((d) => weekdayForIsoDate(d) === 1)).toBe(true);
  });

  it("checks slot start against lead cutoff", () => {
    const now = new Date("2026-12-12T12:00:00.000Z");
    expect(isSlotStartAllowed("2026-12-14", "08:00", now)).toBe(true);
    expect(isSlotStartAllowed("2026-12-12", "08:00", now)).toBe(false);
  });
});
