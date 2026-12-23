import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/react";
import type { Route } from "./+types/root";
import { ErrorPage } from "~/components/ErrorPage";
import { NotFoundPage } from "~/components/storefront/NotFoundPage";
import "./app.css";

// Cache-bust so browsers don't keep an old React Router / Vite default tab icon.
const FAVICON = "/favicon.png?v=3";

export const links: Route.LinksFunction = () => [
  // Declare the brand icon explicitly. Without this, some navigations/assets fall
  // back to whatever the browser last cached as /favicon.ico (often the RR default).
  { rel: "icon", href: FAVICON, type: "image/png" },
  { rel: "shortcut icon", href: FAVICON, type: "image/png" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=3" },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  {
    rel: "preconnect",
    href: "https://fonts.gstatic.com",
    crossOrigin: "anonymous",
  },
  { rel: "preconnect", href: "https://res.cloudinary.com" },
  {
    rel: "stylesheet",
    // Subset to weights actually used — cuts render-blocking font CSS/bytes.
    href: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&display=swap",
  },
];

export function meta(): Route.MetaDescriptors {
  return [
    { title: "shiftshappn — Premium Canadian Medical Scrubs" },
    {
      name: "description",
      content:
        "Soft, stretch scrubs with pockets that actually hold what you carry. Canadian owned. Free Shift Drop in Halifax.",
    },
    { name: "theme-color", content: "#1d4e78" },
  ];
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* Hardcoded early so the brand icon wins before route links hydrate. */}
        <link rel="icon" href={FAVICON} type="image/png" />
        <Meta />
        <Links />
      </head>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

// Keep staff traffic out of the visitor numbers.
function skipAdminPages(event: BeforeSendEvent) {
  return new URL(event.url).pathname.startsWith("/admin") ? null : event;
}

export default function App() {
  return (
    <>
      <Outlet />
      <Analytics beforeSend={skipAdminPages} />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <main id="main-content">
        <NotFoundPage />
      </main>
    );
  }

  return (
    <main id="main-content">
      <ErrorPage error={error} className="min-h-screen" />
    </main>
  );
}
