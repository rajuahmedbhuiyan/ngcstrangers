import type { MetadataRoute } from "next";

/** Lets people add the site to their phone's home screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NGC Strangers",
    short_name: "NGC Strangers",
    description: "Anonymous chat with strangers from Noakhali Gov't College.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0b14",
    theme_color: "#0b0b14",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
