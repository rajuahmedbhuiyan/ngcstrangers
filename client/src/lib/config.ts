/** The backend: Render for the live site, this computer while developing. NEXT_PUBLIC_SERVER_URL overrides both. */
export const SERVER_URL =
  process.env.NEXT_PUBLIC_SERVER_URL ??
  (process.env.NODE_ENV === "production" ? "https://ngcstrangers.onrender.com" : "http://localhost:4000");

/** The public address, used in link previews, the sitemap and for search engines. */
export const SITE_URL = "https://ngcstrangers.vercel.app";

/** Google Analytics measurement ID (G-…). Set NEXT_PUBLIC_GA_ID on Vercel; without it nothing is loaded. */
export const GA_ID = process.env.NEXT_PUBLIC_GA_ID;
