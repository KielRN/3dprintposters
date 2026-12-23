import type { NextConfig } from "next";
import path from "node:path";

if (process.env.NODE_ENV === "development" && (
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== "app-3dprintyou-dev" ||
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET !== "app-3dprintyou-dev.firebasestorage.app" ||
  process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN !== "app-3dprintyou-dev.firebaseapp.com" ||
  (process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS !== "true" &&
    process.env.NEXT_PUBLIC_USE_FIREBASE_FUNCTIONS_EMULATOR !== "true")
)) {
  throw new Error("Local development requires app-3dprintyou-dev and local Functions. Check apps/web/.env.local.");
}

const noindexHeader = [
  {
    key: "X-Robots-Tag",
    value: "noindex, nofollow, noarchive",
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  async redirects() {
    return [
      {
        source: "/privacy",
        destination: "/privacy-policy",
        permanent: true,
      },
      {
        source: "/terms",
        destination: "/terms-and-conditions",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      // Keep the raw Railway service hostname unindexed so search engines only
      // index the canonical public domain 3dprintyou.com.
      {
        source: "/:path*",
        has: [
          {
            type: "host",
            value: "3dprintposters-production.up.railway.app",
          },
        ],
        headers: noindexHeader,
      },
      // Keep private customer jobs/orders, consoles, API routes, and email
      // unsubscribe out of search indexes on every host.
      {
        source: "/admin/:path*",
        headers: noindexHeader,
      },
      {
        source: "/operator/:path*",
        headers: noindexHeader,
      },
      {
        source: "/jobs/:path*",
        headers: noindexHeader,
      },
      {
        source: "/orders/:path*",
        headers: noindexHeader,
      },
      {
        source: "/api/:path*",
        headers: noindexHeader,
      },
      {
        source: "/unsubscribe",
        headers: noindexHeader,
      },
    ];
  },
};

export default nextConfig;
