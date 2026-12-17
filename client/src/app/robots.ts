import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

/**
 * Opening /chat joins the queue, so search bots must stay out or real people could be matched with one.
 * Link preview bots only read the page's tags, so they may go anywhere.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: "/chat" },
      {
        userAgent: ["facebookexternalhit", "Twitterbot", "WhatsApp", "TelegramBot", "LinkedInBot", "Discordbot"],
        allow: "/",
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
