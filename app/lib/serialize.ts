import { colorNameKey, type VariantImage } from "~/lib/utils";

export type ProductCardData = {
  id: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  basePrice: number;
  compareAtPrice: number | null;
  colors: Array<{ name: string; hex: string }>;
  imagePublicId?: string;
  imageAlt?: string;
  images?: Array<{ publicId: string; alt: string }>;
  href?: string;
};

export type SerializedVariant = {
  id: string;
  colorName: string;
  colorHex: string;
  size: string;
  sku: string;
  price: number;
  inventoryQty: number;
  images: VariantImage[];
};

export type SerializedProduct = {
  id: string;
  slug: string;
  name: string;
  description: string;
  shortDescription: string | null;
  basePrice: number;
  compareAtPrice: number | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoImage: string | null;
  fitSummary: string | null;
  careInstructions: string | null;
  lengthGuide: string | null;
  offerLengths: boolean;
  showFitTab: boolean;
  showFabricTab: boolean;
  category: {
    id: string;
    name: string;
    slug: string;
    parent: { name: string; slug: string } | null;
  } | null;
  fabricType: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
  } | null;
  variants: SerializedVariant[];
};

export function getProductColors(
  product: SerializedProduct | { variants: Array<{ colorName: string; colorHex: string }> }
) {
  const seen = new Set<string>();
  return product.variants.filter((v) => {
    const key = colorNameKey(v.colorName);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getProductPrimaryImage(product: SerializedProduct) {
  for (const variant of product.variants) {
    const images = variant.images;
    if (images.length > 0) {
      return images[0];
    }
  }
  return null;
}
