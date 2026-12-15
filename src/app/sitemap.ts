import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${getSiteUrl()}/login`,
      changeFrequency: "yearly",
      priority: 0.5,
    },
  ];
}
