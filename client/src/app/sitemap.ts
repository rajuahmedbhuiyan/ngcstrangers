import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

/** Only the home page: the rest is live chats and people's own saved ones. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: SITE_URL }];
}
