import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

/** This computer's addresses on the local network, so a phone on the same Wi-Fi can open the dev server. */
const lanAddresses = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a && a.family === "IPv4" && !a.internal)
  .map((a) => a!.address);

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Development only: lets a phone on the same Wi-Fi load the page's scripts (Next.js blocks other origins).
  allowedDevOrigins: lanAddresses,
  // Hide the floating "N" dev badge (errors still show up).
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
