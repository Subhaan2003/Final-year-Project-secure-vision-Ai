import { redirect } from "next/navigation";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export default function AdministratorHome() {
  redirect("/admin/homeowners");
}
