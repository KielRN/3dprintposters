"use client";

import { getFirebaseClients } from "@/lib/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

export type AccountNavAuthState = "loading" | "signed-in" | "signed-out";

type StoryfrontAccountNavProps = {
  signInHref: string;
  createHref: string;
  signInClassName: string;
  createClassName: string;
  signedInHref?: string;
  signedInLabel?: string;
  // Shown beside Sign out so the customer can see which account is active.
  emailClassName?: string;
  className?: string;
};

export function StoryfrontAccountNav(props: StoryfrontAccountNavProps) {
  const firebaseClients = useMemo(() => getFirebaseClients(), []);
  const [authState, setAuthState] = useState<AccountNavAuthState>("loading");
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseClients) {
      setAuthState("signed-out");
      return;
    }

    return onAuthStateChanged(firebaseClients.auth, (user) => {
      const signedIn = Boolean(user && !user.isAnonymous);
      setAuthState(signedIn ? "signed-in" : "signed-out");
      setEmail(signedIn ? (user?.email ?? null) : null);
    });
  }, [firebaseClients]);

  return (
    <StoryfrontAccountNavView
      {...props}
      authState={authState}
      email={email}
      onSignOut={() => {
        if (firebaseClients) {
          void signOut(firebaseClients.auth);
        }
      }}
    />
  );
}

export function StoryfrontAccountNavView({
  authState,
  email,
  onSignOut,
  signInHref,
  createHref,
  signInClassName,
  createClassName,
  signedInHref,
  signedInLabel,
  emailClassName = "text-[var(--muted)]",
  className = "flex items-center gap-4 text-sm font-semibold",
}: StoryfrontAccountNavProps & {
  authState: AccountNavAuthState;
  email: string | null;
  onSignOut: () => void;
}) {
  if (authState === "loading") {
    return <div aria-hidden="true" className={className} />;
  }

  if (authState === "signed-in") {
    return (
      <nav className={className} aria-label="Account">
        {email ? (
          <span
            className={`hidden max-w-[16rem] truncate text-sm font-medium sm:inline ${emailClassName}`}
            title={email}
          >
            {email}
          </span>
        ) : null}
        {signedInHref && signedInLabel ? (
          <Link href={signedInHref} className={createClassName}>
            {signedInLabel}
          </Link>
        ) : null}
        {/* Inline font: globals.css sets button { font: inherit } unlayered,
            which overrides Tailwind font utilities on <button>. */}
        <button
          type="button"
          className={signInClassName}
          style={{ fontSize: "0.875rem", fontWeight: 600 }}
          onClick={onSignOut}
        >
          Sign out
        </button>
      </nav>
    );
  }

  return (
    <nav className={className} aria-label="Account">
      <Link href={signInHref} className={signInClassName}>
        Sign in
      </Link>
      <Link href={createHref} className={createClassName}>
        Create account
      </Link>
    </nav>
  );
}
