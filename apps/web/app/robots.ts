import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/operator", "/jobs", "/orders", "/api"],
    },
    sitemap: "https://3dprintyou.com/sitemap.xml",
    host: "https://3dprintyou.com",
  };
}
