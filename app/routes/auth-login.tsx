import { Form, Link, redirect, data } from "react-router";
import type { Route } from "./+types/auth-login";
import { AuthDivider, AuthError, AuthShell } from "~/components/auth/AuthShell";
import { GoogleSignInButton } from "~/components/auth/GoogleSignInButton";
import { PasswordField } from "~/components/auth/PasswordField";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { db } from "~/db.server";
import {
  hasFieldErrors,
  validateLoginFields,
} from "~/lib/auth-validation";
import { claimGuestOrdersByEmail } from "~/lib/claim-orders.server";
import { isGoogleOAuthConfigured, safeRedirectPath } from "~/lib/google-auth.server";
import { buildMeta } from "~/lib/seo";
import {
  createCustomerSession,
  getCustomer,
  verifyPassword,
} from "~/lib/session.server";

const GOOGLE_ERRORS: Record<string, string> = {
  google_not_configured: "Google sign-in is not configured yet.",
  google_denied: "Google sign-in was cancelled.",
  google_state: "Google sign-in expired. Please try again.",
  google_failed: "Google sign-in failed. Please try again.",
};

const SIGN_IN_UNAVAILABLE =
  "We couldn't sign you in right now. Please try again in a moment.";

export function meta({}: Route.MetaArgs) {
  return buildMeta({
    title: "Sign in — shiftshappn",
    description: "Sign in to your shiftshappn account.",
    path: "/auth/login",
  });
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const redirectTo = safeRedirectPath(url.searchParams.get("redirectTo"));
  const errorCode = url.searchParams.get("error");
  const customer = await getCustomer(request).catch((error) => {
    console.error("[auth-login] session lookup failed:", error);
    return null;
  });
  if (customer) {
    throw redirect(redirectTo);
  }
  return {
    redirectTo,
    googleAuthEnabled: isGoogleOAuthConfigured(),
    error: errorCode
      ? (GOOGLE_ERRORS[errorCode] ?? "Sign-in failed. Please try again.")
      : null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const { rateLimit } = await import("~/lib/checkout-security.server");
  const limited = await rateLimit(request, "auth-login", {
    limit: 15,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return data(
      { error: limited.error, fieldErrors: null, values: { email: "" } },
      { status: 429 }
    );
  }

  const formData = await request.formData();
  const email = (formData.get("email") as string)?.trim().toLowerCase();
  const password = formData.get("password") as string;
  const redirectTo = safeRedirectPath(
    (formData.get("redirectTo") as string) || "/account"
  );

  const fieldErrors = validateLoginFields({ email, password });
  if (hasFieldErrors(fieldErrors)) {
    return data(
      { error: null, fieldErrors, values: { email } },
      { status: 400 }
    );
  }

  let customer;
  try {
    customer = await db.customer.findUnique({ where: { email } });
  } catch (error) {
    console.error("[auth-login] customer lookup failed:", error);
    return data(
      { error: SIGN_IN_UNAVAILABLE, fieldErrors: null, values: { email } },
      { status: 503 }
    );
  }
  if (!customer?.passwordHash) {
    if (customer?.googleId) {
      return data(
        {
          error: "This account uses Google sign-in. Please continue with Google below.",
          fieldErrors: null,
          values: { email },
        },
        { status: 401 }
      );
    }
    return data(
      {
        error: "Invalid email or password.",
        fieldErrors: null,
        values: { email },
      },
      { status: 401 }
    );
  }

  const valid = await verifyPassword(password, customer.passwordHash).catch((error) => {
    console.error("[auth-login] password check failed:", error);
    return false;
  });
  if (!valid) {
    return data(
      {
        error: "Invalid email or password.",
        fieldErrors: null,
        values: { email },
      },
      { status: 401 }
    );
  }

  try {
    await claimGuestOrdersByEmail(db, customer.id, customer.email);
  } catch (error) {
    console.error("[auth-login] claiming guest orders failed:", error);
  }

  try {
    return await createCustomerSession(customer.id, redirectTo);
  } catch (error) {
    console.error("[auth-login] session creation failed:", error);
    return data(
      { error: SIGN_IN_UNAVAILABLE, fieldErrors: null, values: { email } },
      { status: 503 }
    );
  }
}

export default function AuthLogin({ loaderData, actionData }: Route.ComponentProps) {
  const redirectTo = loaderData?.redirectTo ?? "/account";
  const registerHref =
    redirectTo === "/account"
      ? "/auth/register"
      : `/auth/register?redirectTo=${encodeURIComponent(redirectTo)}`;
  const error = actionData ? actionData.error : loaderData?.error;
  const fieldErrors = actionData?.fieldErrors ?? null;
  const emailValue = actionData?.values?.email ?? "";

  return (
    <AuthShell
      title="Welcome back"
      subtitle={
        <>
          Sign in to track orders and check out faster. New here?{" "}
          <Link
            to={registerHref}
            className="font-medium text-navy underline underline-offset-4 transition-colors hover:text-terracotta"
          >
            Create an account
          </Link>
        </>
      }
      footer={
        <Link to="/shop" className="underline underline-offset-4 hover:text-navy">
          Continue shopping
        </Link>
      }
    >
      <div className="space-y-5">
        {error ? <AuthError message={error} /> : null}

        {loaderData?.googleAuthEnabled ? (
          <div className="space-y-4">
            <GoogleSignInButton redirectTo={redirectTo} className="min-h-11" />
            <AuthDivider />
          </div>
        ) : null}

        <Form method="post" className="space-y-4">
          <input type="hidden" name="redirectTo" value={redirectTo} />
          <Input
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            defaultValue={emailValue}
            error={fieldErrors?.email}
          />
          <div className="space-y-1">
            <PasswordField
              label="Password"
              name="password"
              autoComplete="current-password"
              error={fieldErrors?.password}
            />
            <div className="text-right">
              <Link
                to="/auth/forgot-password"
                className="text-sm font-medium text-navy underline-offset-4 hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          </div>
          <Button type="submit" variant="terracotta" size="lg" className="w-full">
            Sign in
          </Button>
        </Form>
      </div>
    </AuthShell>
  );
}
