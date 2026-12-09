import { redirect } from "react-router";
import type { Route } from "./+types/auth-logout";
import { destroyCustomerSession } from "~/lib/session.server";

/** Logout only via POST so GET/prefetch cannot clear the session. */
export async function action({ request }: Route.ActionArgs) {
  return destroyCustomerSession(request);
}

export async function loader() {
  return redirect("/");
}
