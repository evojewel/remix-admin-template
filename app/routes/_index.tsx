import type { MetaFunction } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import type { LoaderFunction } from "@remix-run/node";

import Guide from "~/components/Guide";
import Logo from "~/components/Logo";
import { getSupabaseClient } from "~/utils/getSupabaseClient";

export const loader: LoaderFunction = () => {
  // Paper trading is the live page; the old Breakout page was a placeholder.
  return redirect("/dashboard/paper");
};

export const meta: MetaFunction = () => {
  return [
    { title: "New Remix App" },
    { name: "description", content: "Welcome to Remix!" },
  ];
};

export default function Index() {
  return null;
}
