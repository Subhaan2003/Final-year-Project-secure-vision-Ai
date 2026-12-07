import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb, SEED_PASSWORDS } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { HomeownerDetail } from "./homeowner-detail";

const bilal = () => getDb().users.find((u) => u.id === "usr_bilal")!;

async function reset(id: string, asUser = "usr_admin") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === asUser)!);
  return fetch(apiUrl(`/admin/homeowners/${id}/reset-2fa`), {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}` },
  });
}

describe("Administrator 2FA reset (UP-10 recovery, mock API)", () => {
  it("turns 2FA off, is audited, and sign-in no longer asks for a code", async () => {
    expect((await reset("usr_bilal")).status).toBe(200);
    expect(bilal()).toMatchObject({ totp_enabled: false, totp_secret: null });
    expect(getDb().audit[0]).toMatchObject({ action: "homeowner.2fa_reset", target_id: "usr_bilal", actor_id: "usr_admin" });
    const login = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bilal@example.com", password: SEED_PASSWORDS.homeowner }),
    });
    expect((await login.json()).status).toBe("ok");
  });

  it("refuses when 2FA is off, and for non-Administrators", async () => {
    expect((await reset("usr_ayesha")).status).toBe(409);
    expect((await reset("usr_bilal", "usr_ayesha")).status).toBe(403);
    expect(bilal().totp_enabled).toBe(true);
  });
});

describe("Reset 2FA on the Homeowner page", () => {
  it("is offered only when 2FA is on and needs confirmation", async () => {
    nav.params = { id: "usr_bilal" };
    const { user } = await renderSignedIn("usr_admin", <HomeownerDetail />);
    await user.click(await screen.findByRole("button", { name: "Reset two-factor authentication" }));
    const dialog = screen.getByRole("dialog", { name: /Reset two-factor authentication for Bilal Ahmed/ });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(bilal().totp_enabled).toBe(true);

    await user.click(screen.getByRole("button", { name: "Reset two-factor authentication" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset 2FA" }));
    expect(await screen.findByText(/Two-factor authentication has been reset/)).toBeInTheDocument();
    expect(bilal().totp_enabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Reset two-factor authentication" })).not.toBeInTheDocument();
    expect(await screen.findByText("Reset two-factor authentication")).toBeInTheDocument();
  });

  it("is not offered when 2FA is off", async () => {
    nav.params = { id: "usr_ayesha" };
    await renderSignedIn("usr_admin", <HomeownerDetail />);
    await screen.findByRole("heading", { name: "Ayesha Khan" });
    expect(screen.queryByRole("button", { name: "Reset two-factor authentication" })).not.toBeInTheDocument();
  });
});
