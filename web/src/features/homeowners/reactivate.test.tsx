import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb, SEED_PASSWORDS } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { HomeownerDetail } from "./homeowner-detail";

const user = (id: string) => getDb().users.find((u) => u.id === id)!;

async function reactivate(id: string, asUser = "usr_admin") {
  const { access_token } = issueAccessToken(user(asUser));
  return fetch(apiUrl(`/admin/homeowners/${id}/reactivate`), {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}` },
  });
}

describe("reactivate account (UP-09, mock API)", () => {
  it("lets a deactivated Homeowner sign in again and audits it", async () => {
    expect((await reactivate("usr_sara")).status).toBe(200);
    expect(user("usr_sara").status).toBe("active");
    expect(getDb().audit[0]).toMatchObject({ action: "homeowner.reactivated", target_id: "usr_sara" });
    const login = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "sara@example.com", password: SEED_PASSWORDS.homeowner }),
    });
    expect(login.status).toBe(200);
  });

  it("returns to 'invited' if the Homeowner never set a password", async () => {
    user("usr_sara").password = null;
    await reactivate("usr_sara");
    expect(user("usr_sara").status).toBe("invited");
  });

  it("refuses accounts that are not deactivated, and non-Administrators", async () => {
    expect((await reactivate("usr_ayesha")).status).toBe(409);
    expect((await reactivate("usr_sara", "usr_ayesha")).status).toBe(403);
  });
});

describe("Reactivate button on the Homeowner page (UP-09)", () => {
  it("reactivates after confirmation", async () => {
    nav.params = { id: "usr_sara" };
    const { user: u } = await renderSignedIn("usr_admin", <HomeownerDetail />);
    await u.click(await screen.findByRole("button", { name: "Reactivate account" }));
    const dialog = screen.getByRole("dialog", { name: "Reactivate Sara Malik?" });
    await u.click(within(dialog).getByRole("button", { name: "Reactivate" }));
    expect(await screen.findByText("Account reactivated. The Homeowner can sign in again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deactivate account" })).toBeInTheDocument();
    expect(await screen.findByText("Reactivated account")).toBeInTheDocument();
  });

  it("is not offered for active accounts", async () => {
    nav.params = { id: "usr_ayesha" };
    await renderSignedIn("usr_admin", <HomeownerDetail />);
    await screen.findByRole("heading", { name: "Ayesha Khan" });
    expect(screen.queryByRole("button", { name: "Reactivate account" })).not.toBeInTheDocument();
  });
});
