/** CDN-friendly cache for anonymous catalog HTML. */
export const CATALOG_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

const CUSTOMER_SESSION_COOKIE = "__customer_session=";

/** True when the request carries a customer session cookie (logged-in HTML must not be CDN-cached). */
export function hasCustomerSessionCookie(request: Request) {
  const cookie = request.headers.get("Cookie") ?? "";
  return cookie.includes(CUSTOMER_SESSION_COOKIE);
}

export function catalogHeaders() {
  return {
    "Cache-Control": CATALOG_CACHE_CONTROL,
    Vary: "Cookie",
  };
}

/**
 * Leaf catalog routes override parent Cache-Control — keep private/no-store when
 * the storefront layout marked this response as logged-in.
 */
export function catalogHeadersRespectingParent(parentHeaders: Headers) {
  const parentCache = parentHeaders.get("Cache-Control") ?? "";
  if (parentCache.includes("private") || parentCache.includes("no-store")) {
    return { "Cache-Control": "private, no-store" };
  }
  return catalogHeaders();
}
