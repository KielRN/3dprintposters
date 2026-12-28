import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase", () => ({ getFirebaseClients: () => null }));

import { StoryfrontAccountNavView } from "./StoryfrontAccountNav";

const baseProps = {
  signInHref: "/start?auth=sign-in",
  createHref: "/start?auth=create",
  signInClassName: "sign-in",
  createClassName: "create",
  onSignOut: () => {},
};

describe("StoryfrontAccountNavView", () => {
  it("shows the account email and a Sign out button when signed in", () => {
    const html = renderToStaticMarkup(
      <StoryfrontAccountNavView
        {...baseProps}
        authState="signed-in"
        email="customer@example.com"
      />,
    );

    expect(html).toContain("customer@example.com");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Sign out<\/button>/);
    expect(html).not.toContain("Create account");
    expect(html).not.toContain(">Sign in<");
  });

  it("still shows Sign out when the account has no email", () => {
    const html = renderToStaticMarkup(
      <StoryfrontAccountNavView {...baseProps} authState="signed-in" email={null} />,
    );

    expect(html).toContain("Sign out");
    expect(html).not.toContain("title=");
  });

  it("shows Sign in and Create account when signed out", () => {
    const html = renderToStaticMarkup(
      <StoryfrontAccountNavView {...baseProps} authState="signed-out" email={null} />,
    );

    expect(html).toContain(">Sign in<");
    expect(html).toContain("Create account");
    expect(html).not.toContain("Sign out");
  });
});
