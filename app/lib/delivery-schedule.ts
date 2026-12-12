/** Hospital/clinic delivery date rules (America/Halifax). */

export const DELIVERY_TIMEZONE = "America/Halifax";
export const MIN_LEAD_HOURS = 24;
export const MAX_HORIZON_DAYS = 30;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type SlotTemplate = {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  label: string;
  maxOrders?: number | null;
};

/** Calendar date YYYY-MM-DD in America/Halifax for an instant. */
export function halifaxDateString(instant: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DELIVERY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** JS weekday 0=Sun…6=Sat for a YYYY-MM-DD calendar date in Halifax. */
export function weekdayForIsoDate(isoDate: string): number | null {
  if (!ISO_DATE_RE.test(isoDate)) return null;
  // Noon UTC avoids DST edge ambiguity for pure calendar dates.
  const probe = new Date(`${isoDate}T12:00:00.000Z`);
  if (Number.isNaN(probe.getTime())) return null;
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: DELIVERY_TIMEZONE,
    weekday: "short",
  }).format(probe);
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[weekday] ?? null;
}

/**
 * Instant for slot start on a calendar date in Halifax.
 * `startTime` is "HH:MM" or "HH:MM:SS" (24h).
 */
export function slotStartInstant(
  isoDate: string,
  startTime: string
): Date | null {
  if (!ISO_DATE_RE.test(isoDate)) return null;
  const timeParts = startTime.trim().split(":").map(Number);
  if (timeParts.length < 2 || timeParts.some((n) => Number.isNaN(n))) return null;
  const [hour, minute, second = 0] = timeParts;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const desiredAsUtcComponents = Date.UTC(year, month - 1, day, hour, minute, second);

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: DELIVERY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  let guessMs = desiredAsUtcComponents;
  for (let i = 0; i < 8; i++) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(guessMs))
        .filter((p) => p.type !== "literal")
        .map((p) => [p.type, p.value])
    );
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );
    const diff = desiredAsUtcComponents - asUtc;
    guessMs += diff;
    if (diff === 0) break;
  }

  const verify = Object.fromEntries(
    formatter
      .formatToParts(new Date(guessMs))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value])
  );
  if (
    verify.year !== isoDate.slice(0, 4) ||
    verify.month !== isoDate.slice(5, 7) ||
    verify.day !== isoDate.slice(8, 10) ||
    Number(verify.hour) !== hour ||
    Number(verify.minute) !== minute
  ) {
    return null;
  }
  return new Date(guessMs);
}

export function addCalendarDays(isoDate: string, days: number): string | null {
  if (!ISO_DATE_RE.test(isoDate)) return null;
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + days);
  const next = new Date(utc);
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

export function compareIsoDates(a: string, b: string): number {
  return a.localeCompare(b);
}

export function minLeadCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() + MIN_LEAD_HOURS * 3600_000);
}

export function horizonEndDate(now: Date = new Date()): string {
  const today = halifaxDateString(now);
  return addCalendarDays(today, MAX_HORIZON_DAYS) ?? today;
}

export function isSlotStartAllowed(
  isoDate: string,
  startTime: string,
  now: Date = new Date()
): boolean {
  const start = slotStartInstant(isoDate, startTime);
  if (!start) return false;
  return start.getTime() >= minLeadCutoff(now).getTime();
}

export function isDateInHorizon(
  isoDate: string,
  now: Date = new Date()
): boolean {
  if (!ISO_DATE_RE.test(isoDate)) return false;
  const today = halifaxDateString(now);
  const max = horizonEndDate(now);
  return compareIsoDates(isoDate, today) >= 0 && compareIsoDates(isoDate, max) <= 0;
}

export function validateDeliveryDateForSlot(
  isoDate: string,
  slot: Pick<SlotTemplate, "dayOfWeek" | "startTime">,
  now: Date = new Date()
): { ok: true } | { ok: false; error: string } {
  if (!ISO_DATE_RE.test(isoDate)) {
    return { ok: false, error: "Choose a delivery date." };
  }
  const today = halifaxDateString(now);
  if (compareIsoDates(isoDate, today) < 0) {
    return { ok: false, error: "Delivery date can’t be in the past." };
  }
  const max = horizonEndDate(now);
  if (compareIsoDates(isoDate, max) > 0) {
    return {
      ok: false,
      error: `Choose a date within the next ${MAX_HORIZON_DAYS} days.`,
    };
  }
  const weekday = weekdayForIsoDate(isoDate);
  if (weekday == null || weekday !== slot.dayOfWeek) {
    return {
      ok: false,
      error: "That time slot isn’t available on the selected date.",
    };
  }
  if (!isSlotStartAllowed(isoDate, slot.startTime, now)) {
    return {
      ok: false,
      error: `Delivery must be at least ${MIN_LEAD_HOURS} hours from now.`,
    };
  }
  return { ok: true };
}

/** Dates in horizon that have at least one bookable slot for the location. */
export function eligibleDeliveryDates(
  slots: SlotTemplate[],
  now: Date = new Date()
): string[] {
  const today = halifaxDateString(now);
  const max = horizonEndDate(now);
  const dates: string[] = [];
  let cursor: string | null = today;
  while (cursor && compareIsoDates(cursor, max) <= 0) {
    const weekday = weekdayForIsoDate(cursor);
    if (weekday != null) {
      const bookable = slots.some(
        (slot) =>
          slot.dayOfWeek === weekday &&
          isSlotStartAllowed(cursor!, slot.startTime, now)
      );
      if (bookable) dates.push(cursor);
    }
    cursor = addCalendarDays(cursor, 1);
  }
  return dates;
}

export function slotsForDate(
  slots: SlotTemplate[],
  isoDate: string,
  now: Date = new Date()
): SlotTemplate[] {
  const weekday = weekdayForIsoDate(isoDate);
  if (weekday == null) return [];
  return slots
    .filter(
      (slot) =>
        slot.dayOfWeek === weekday &&
        isSlotStartAllowed(isoDate, slot.startTime, now)
    )
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export function earliestEligibleDate(
  slots: SlotTemplate[],
  now: Date = new Date()
): string | null {
  return eligibleDeliveryDates(slots, now)[0] ?? null;
}

export function formatDeliveryDateLabel(isoDate: string): string {
  if (!ISO_DATE_RE.test(isoDate)) return isoDate;
  const probe = new Date(`${isoDate}T12:00:00.000Z`);
  return probe.toLocaleDateString("en-CA", {
    timeZone: DELIVERY_TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Parse YYYY-MM-DD to a Date at UTC midnight for Prisma @db.Date. */
export function isoDateToPrismaDate(isoDate: string): Date | null {
  if (!ISO_DATE_RE.test(isoDate)) return null;
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function prismaDateToIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}
