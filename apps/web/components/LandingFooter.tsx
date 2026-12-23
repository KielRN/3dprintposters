import Link from "next/link";

export function LandingFooter() {
  return (
    <footer className="bg-[var(--ink)] text-[var(--cream)]">
      <div className="mx-auto max-w-7xl px-5 py-12 sm:px-7 lg:px-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link href="/" className="display text-2xl tracking-tight">
              3DPrintYou
            </Link>
            <p className="mt-1 text-sm text-[var(--cream)]/65">
              Custom 3D printed figurines from photos.
            </p>
          </div>

          <div className="flex flex-col gap-4 sm:items-end">
            <nav
              className="flex flex-wrap items-center gap-x-7 gap-y-3 text-sm font-semibold"
              aria-label="Site navigation"
            >
              <Link
                href="/start"
                className="text-[var(--cream)]/85 transition-colors hover:text-[var(--ember)]"
              >
                Start
              </Link>
              <Link
                href="/contact"
                className="text-[var(--cream)]/85 transition-colors hover:text-[var(--ember)]"
              >
                Contact
              </Link>
              <Link
                href="/privacy-policy"
                className="text-[var(--cream)]/85 transition-colors hover:text-[var(--ember)]"
              >
                Privacy Policy
              </Link>
              <Link
                href="/terms-and-conditions"
                className="text-[var(--cream)]/85 transition-colors hover:text-[var(--ember)]"
              >
                Terms and Conditions
              </Link>
            </nav>

            <nav
              className="flex items-center gap-4"
              aria-label="Social pages"
            >
              <a
                href="https://www.instagram.com/3d.printyou/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="text-[var(--cream)]/80 transition-colors hover:text-[var(--ember)]"
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                </svg>
              </a>
              <a
                href="https://www.facebook.com/profile.php?id=61591961126456"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="text-[var(--cream)]/80 transition-colors hover:text-[var(--ember)]"
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                </svg>
              </a>
            </nav>
          </div>
        </div>

        <div className="mt-8 border-t border-[var(--cream)]/10 pt-6 text-center text-sm text-[var(--cream)]/60">
          <p>
            &copy; {new Date().getFullYear()}{" "}
            <a
              href="https://texasaiconsulting.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[var(--cream)]/85 transition-colors hover:text-[var(--ember)]"
            >
              Texas AI Consulting, LLC
            </a>
            . All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
