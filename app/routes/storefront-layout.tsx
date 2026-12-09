import { data, isRouteErrorResponse, Outlet, useNavigation } from "react-router";
import type { Route } from "./+types/storefront-layout";
import { ErrorPage } from "~/components/ErrorPage";
import { NavigationProgress } from "~/components/NavigationProgress";
import { NotFoundPage } from "~/components/storefront/NotFoundPage";
import { OfferBanner } from "~/components/storefront/OfferBanner";
import { Footer } from "~/components/storefront/Footer";
import { Navbar } from "~/components/storefront/Navbar";
import { tryDb } from "~/db.server";
import { getActiveMonthlyOffer } from "~/lib/commerce.server";
import { hasCustomerSessionCookie } from "~/lib/http-cache";
import { getCustomerNav } from "~/lib/session.server";
import { cn } from "~/lib/utils";

export function headers({ loaderHeaders }: Route.HeadersArgs) {
  return loaderHeaders;
}

export async function loader({ request }: Route.LoaderArgs) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME ?? null;
  const db = tryDb();

  const [customer, offer] = await Promise.all([
    getCustomerNav(request).catch(() => null),
    db
      ? getActiveMonthlyOffer(db).catch(() => null)
      : Promise.resolve(null),
  ]);

  const payload = {
    cloudName,
    customer: customer
      ? { id: customer.id, name: customer.name, email: customer.email }
      : null,
    offer: offer
      ? {
          title: offer.title,
          subtitle: offer.subtitle,
          ctaLabel: offer.ctaLabel,
          ctaHref: offer.ctaHref,
          discountCode: offer.discountCode,
        }
      : null,
  };

  // Keep logged-in HTML out of shared CDN caches (layout includes the Navbar customer).
  if (hasCustomerSessionCookie(request) || payload.customer) {
    return data(payload, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  return data(payload, {
    headers: { Vary: "Cookie" },
  });
}

export default function StorefrontLayout({ loaderData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const pending = navigation.state !== "idle";
  const offer = loaderData.offer;

  return (
    <div className="flex min-h-screen flex-col">
      <NavigationProgress />
      {offer && (
        <OfferBanner
          title={offer.title}
          subtitle={offer.subtitle}
          ctaLabel={offer.ctaLabel}
          ctaHref={offer.ctaHref}
          discountCode={offer.discountCode}
        />
      )}
      <Navbar cloudName={loaderData.cloudName} customer={loaderData.customer} />
      <main
        id="main-content"
        className={cn(
          "flex-1 transition-opacity duration-200",
          pending && "opacity-80"
        )}
      >
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main-content" className="flex-1">
        {notFound ? <NotFoundPage /> : <ErrorPage error={error} />}
      </main>
      <Footer />
    </div>
  );
}
