import { redirect } from "@remix-run/node";
import type { LoaderFunction } from "@remix-run/node";

// The old Breakout page was a 2025 placeholder: "Start Trading" only flipped a flag and nothing traded.
// Paper Trading runs the strategy on live data, so old links land there.
export const loader: LoaderFunction = () => redirect("/dashboard/paper");

export default function Breakout() {
  return null;
}
