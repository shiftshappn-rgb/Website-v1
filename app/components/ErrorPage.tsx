import { isRouteErrorResponse, Link } from "react-router";

export type ErrorCopy = {
  status: number;
  title: string;
  message: string;
  /** Server-side or transient failure the visitor can retry. */
  retryable: boolean;
};

const STATUS_COPY: Record<number, { title: string; message: string }> = {
  400: {
    title: "That link looks incomplete",
    message: "Some information is missing from this page link. Please go back and try again.",
  },
  401: {
    title: "Please sign in",
    message: "You need to be signed in to see this page.",
  },
  403: {
    title: "You don't have access to this page",
    message: "If you think this is a mistake, sign in with the right account or contact us.",
  },
  404: {
    title: "We couldn't find that page",
    message: "It may have moved or is no longer available.",
  },
  405: {
    title: "That action isn't available here",
    message: "Please go back and try again.",
  },
  409: {
    title: "Something changed while you were here",
    message: "Please refresh the page and try again.",
  },
  429: {
    title: "Too many attempts",
    message: "Please wait a minute, then try again.",
  },
  503: {
    title: "We're having trouble connecting",
    message: "Our store is temporarily unavailable. Please try again in a moment.",
  },
};

const SERVER_ERROR = {
  title: "Something went wrong on our side",
  message: "This isn't your fault. Please try again in a moment.",
};

function readableData(data: unknown): string | null {
  if (typeof data === "string") return data.trim() || null;
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    for (const key of ["message", "error"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

export function describeRouteError(error: unknown): ErrorCopy {
  if (isRouteErrorResponse(error)) {
    const status = error.status;
    const base = STATUS_COPY[status] ?? (status >= 500 ? SERVER_ERROR : STATUS_COPY[400]);
    // Route messages for 4xx are written for shoppers; 5xx details stay in server logs.
    const detail = status < 500 ? readableData(error.data) : null;
    return {
      status,
      title: base.title,
      message: detail ?? base.message,
      retryable: status >= 500 || status === 429 || status === 409,
    };
  }

  return {
    status: 500,
    title: SERVER_ERROR.title,
    message:
      import.meta.env.DEV && error instanceof Error ? error.message : SERVER_ERROR.message,
    retryable: true,
  };
}

type ErrorPageProps = {
  error: unknown;
  homeHref?: string;
  homeLabel?: string;
  className?: string;
};

export function ErrorPage({
  error,
  homeHref = "/",
  homeLabel = "Back to home",
  className = "",
}: ErrorPageProps) {
  const copy = describeRouteError(error);

  return (
    <div
      role="alert"
      className={`flex min-h-[70vh] flex-col items-center justify-center bg-white px-6 py-20 text-center ${className}`}
    >
      <p
        className="font-sans text-[clamp(3rem,10vw,5.5rem)] font-semibold leading-none tracking-tight text-charcoal/25"
        aria-hidden
      >
        {copy.status}
      </p>
      <h1 className="mt-5 max-w-xl font-sans text-[clamp(1.5rem,4vw,2.25rem)] font-semibold leading-tight tracking-tight text-charcoal">
        {copy.title}
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-charcoal/60 sm:text-base">
        {copy.message}
      </p>
      <div className="mt-10 flex w-full max-w-sm flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center sm:gap-4">
        {copy.retryable ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-12 items-center justify-center rounded-full bg-charcoal px-8 text-sm font-semibold text-white transition-colors hover:bg-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            Try again
          </button>
        ) : null}
        <Link
          to={homeHref}
          className="inline-flex h-12 items-center justify-center rounded-full border border-charcoal px-8 text-sm font-semibold text-charcoal transition-colors hover:bg-charcoal hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          {homeLabel}
        </Link>
      </div>
    </div>
  );
}
