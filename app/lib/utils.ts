import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatCurrency(amount: number | string, currency = "CAD"): string {
  const value = typeof amount === "string" ? parseFloat(amount) : amount;
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency,
  }).format(value);
}

export function generateOrderNumber(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `SH-${timestamp}-${random}`;
}

export function getVariantPrice(
  basePrice: number,
  priceOverride?: number | null
): number {
  return priceOverride ?? basePrice;
}

/** Case-insensitive key so "Nightshift black" and "NightShift Black" pair as one colour. */
export function colorNameKey(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase();
}

export function colorsMatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const left = colorNameKey(a);
  return Boolean(left) && left === colorNameKey(b);
}

export function getVariantLabel(
  colorName: string,
  size: string,
  length?: string | null
): string {
  // Keep cart labels clean for the accessory default SKU.
  if (colorName === "Default" && size === "One Size") {
    return length ? `One Size / ${length}` : "One Size";
  }
  return length ? `${colorName} / ${size} / ${length}` : `${colorName} / ${size}`;
}

export type VariantImage = {
  publicId: string;
  altText: string;
  sortOrder: number;
};

export function parseVariantImages(images: unknown): VariantImage[] {
  if (!Array.isArray(images)) return [];
  const result: VariantImage[] = [];

  for (let index = 0; index < images.length; index++) {
    const img = images[index];
    if (typeof img !== "object" || img === null) continue;
    const record = img as Record<string, unknown>;
    if (typeof record.publicId !== "string" || !record.publicId.trim()) continue;

    result.push({
      publicId: record.publicId.trim(),
      altText: typeof record.altText === "string" ? record.altText : "",
      sortOrder: typeof record.sortOrder === "number" ? record.sortOrder : index,
    });
  }

  return result.sort((a, b) => a.sortOrder - b.sortOrder);
}

const CARD_IMAGE_LIMIT = 6;

/** Variants of the chosen colour that have photos; all variants when none do. */
export function variantsForColor<T extends { colorName: string; images: unknown }>(
  variants: T[],
  color: string | null | undefined
): T[] {
  if (!color) return variants;
  const match = variants.filter(
    (variant) =>
      colorsMatch(variant.colorName, color) &&
      parseVariantImages(variant.images).length > 0
  );
  return match.length > 0 ? match : variants;
}

export function collectCardImages(
  groups: Array<Array<{ images: unknown }>>,
  fallbackAlt: string,
  limit = CARD_IMAGE_LIMIT
) {
  const seen = new Set<string>();
  const images: Array<{ publicId: string; alt: string }> = [];

  function add(image: VariantImage) {
    if (images.length >= limit) return;
    if (seen.has(image.publicId)) return;
    seen.add(image.publicId);
    images.push({ publicId: image.publicId, alt: image.altText || fallbackAlt });
  }

  const parsed = groups.map((variants) => variants.map((variant) => parseVariantImages(variant.images)));
  for (const list of parsed) {
    for (const variantImages of list) {
      if (variantImages[0]) add(variantImages[0]);
      if (images.length >= limit) return images;
    }
  }
  for (const list of parsed) {
    for (const variantImages of list) {
      for (const image of variantImages.slice(1)) {
        add(image);
        if (images.length >= limit) return images;
      }
    }
  }
  return images;
}

export function normalizeVariantImages(
  images: unknown,
  fallbackAlt = ""
): { images: VariantImage[]; error?: string } {
  let parsed: unknown = images;

  if (typeof images === "string") {
    const trimmed = images.trim();
    if (!trimmed) return { images: [] };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { images: [], error: "Images must be valid JSON." };
    }
  }

  if (parsed == null) return { images: [] };

  if (!Array.isArray(parsed)) {
    return { images: [], error: "Images must be an array." };
  }

  const result: VariantImage[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const img = parsed[i];
    if (typeof img !== "object" || img === null) {
      return { images: [], error: "Each image needs a Cloudinary public ID." };
    }
    const record = img as Record<string, unknown>;
    if (typeof record.publicId !== "string" || !record.publicId.trim()) {
      return { images: [], error: "Each image needs a Cloudinary public ID." };
    }

    const altText =
      typeof record.altText === "string" && record.altText.trim()
        ? record.altText.trim()
        : fallbackAlt;

    result.push({
      publicId: record.publicId.trim(),
      altText,
      sortOrder: i,
    });
  }

  return { images: result };
}

/** CTA fill + text contrast from a product colour swatch hex. */
export function ctaFromHex(hex?: string | null): {
  backgroundColor: string;
  color: string;
} {
  /** Brand navy — used when the swatch is too light/grey to read as an active button. */
  const brand = "#1b2a4a";
  const raw = (hex ?? "").trim();
  const withHash = raw.startsWith("#") ? raw : raw ? `#${raw}` : brand;
  const digits = withHash.slice(1);
  const valid = /^[0-9a-fA-F]{6}$/.test(digits);
  if (!valid) {
    return { backgroundColor: brand, color: "#FFFFFF" };
  }

  const r = parseInt(digits.slice(0, 2), 16);
  const g = parseInt(digits.slice(2, 4), 16);
  const b = parseInt(digits.slice(4, 6), 16);
  const luminance = (r * 299 + g * 587 + b * 114) / 1000;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;

  // Pale / washed swatches look disabled as a CTA — use navy instead.
  if (luminance > 150 || saturation < 0.18) {
    return { backgroundColor: brand, color: "#FFFFFF" };
  }

  return {
    backgroundColor: `#${digits}`,
    color: luminance > 165 ? "#111A22" : "#FFFFFF",
  };
}
