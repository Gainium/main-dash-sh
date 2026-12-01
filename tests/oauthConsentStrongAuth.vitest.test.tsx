// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/stores/authStore", () => ({
  useAuthStore: () => ({
    isAuthenticated: true,
    isLoading: false,
    tokens: { accessToken: "t" },
  }),
}));

import OAuthConsent from "@/pages/OAuthConsent";

let strongAuth: boolean | "missing" = false;
let posted: Record<string, unknown> | null = null;

const reply = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

beforeEach(() => {
  posted = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/authorize/client"))
        return reply({ client_name: "TestApp" });
      if (url.includes("/authorize/strong-auth"))
        return strongAuth === "missing"
          ? reply({}, 404)
          : reply({ strong_auth: strongAuth });
      posted = JSON.parse(String(init?.body));
      return reply({ error: "x", error_description: "refused by server" }, 403);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async (scope = "read write") => {
  window.history.replaceState(
    {},
    "",
    `/oauth/consent?client_id=c&redirect_uri=${encodeURIComponent("https://x.test/cb")}&code_challenge=z&scope=${encodeURIComponent(scope)}`,
  );
  render(
    <MemoryRouter>
      <OAuthConsent />
    </MemoryRouter>,
  );
  await screen.findByText("TestApp");
};

const write = () => screen.getByLabelText("Trading (write) access");

describe("consent page: trading access needs 2FA or a passkey", () => {
  it("without it, the toggle is off and the reason links to setup", async () => {
    strongAuth = false;
    await open();
    const link = await screen.findByText("Set it up in a new tab");
    expect(link.getAttribute("href")).toBe("/settings/login-security");
    expect(write().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByText("Authorize"));
    await screen.findByText("refused by server");
    expect(posted?.["scope"]).toBe("read");
  });

  it("coming back after setting it up unlocks the toggle", async () => {
    strongAuth = false;
    await open();
    await screen.findByText("Set it up in a new tab");
    strongAuth = true;
    fireEvent.focus(window);
    await vi.waitFor(() =>
      expect(screen.queryByText("Set it up in a new tab")).toBeNull(),
    );
    fireEvent.click(write());
    fireEvent.click(screen.getByText("Authorize"));
    await screen.findByText("refused by server");
    expect(posted?.["scope"]).toBe("read write");
  });

  it("an older backend leaves the toggle usable; the server decides", async () => {
    strongAuth = "missing";
    await open();
    expect(write().hasAttribute("disabled")).toBe(false);
  });

  it("a read-only request shows none of it", async () => {
    strongAuth = false;
    await open("read");
    expect(screen.queryByText("Trading (write) access")).toBeNull();
    expect(screen.queryByText("Set it up in a new tab")).toBeNull();
  });
});
