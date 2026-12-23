import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-23T00:00:00.000Z");

  return [
    {
      url: "https://3dprintyou.com",
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://3dprintyou.com/start",
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: "https://3dprintyou.com/contact",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: "https://3dprintyou.com/privacy-policy",
      lastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: "https://3dprintyou.com/terms-and-conditions",
      lastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
