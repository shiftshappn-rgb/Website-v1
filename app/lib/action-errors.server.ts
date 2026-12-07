import { data } from "react-router";

export const ACTION_UNAVAILABLE_MESSAGE =
  "We couldn't save that right now. Please try again in a moment.";

/** Optional keys keep `actionData.submitted` / `.fieldErrors` readable across the union. */
type ActionFailure = {
  error: string;
  submitted?: undefined;
  success?: undefined;
  fieldErrors?: undefined;
  values?: undefined;
};

function isIntentionalThrow(error: unknown) {
  if (error instanceof Response) return true;
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { type?: unknown }).type === "DataWithResponseInit"
  );
}

/**
 * Run a form action and turn unexpected failures into an inline `{ error }`
 * instead of the error page. Redirects and deliberate `throw data()` pass through.
 */
export async function guardAction<T>(
  label: string,
  run: () => Promise<T>,
  message = ACTION_UNAVAILABLE_MESSAGE
) {
  try {
    return await run();
  } catch (error) {
    if (isIntentionalThrow(error)) throw error;
    console.error(`[${label}] action failed:`, error);
    const fallback: ActionFailure = { error: message };
    return data(fallback, { status: 503 });
  }
}
