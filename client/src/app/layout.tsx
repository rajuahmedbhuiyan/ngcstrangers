import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Bengali } from "next/font/google";
import { Suspense } from "react";
import { Analytics } from "@/components/Analytics";
import { PushSetup } from "@/components/PushSetup";
import { GA_ID, SITE_URL } from "@/lib/config";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Geist has no Bengali glyphs: Bangla text falls back to Noto Sans Bengali.
const bengali = Noto_Sans_Bengali({
  variable: "--font-bengali",
  subsets: ["bengali"],
  weight: ["400", "500", "600", "700"],
  preload: false, // only downloaded when there is Bangla on screen
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const description =
  "Chat anonymously with strangers from Noakhali Gov't College (NGC). Free, real time, no sign-up and no names. Say hi, have fun, skip whenever you want.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "NGC Strangers: Anonymous Chat for Noakhali Gov't College",
    template: "%s | NGC Strangers",
  },
  description,
  applicationName: "NGC Strangers",
  // What shared links look like on WhatsApp, Messenger, Facebook, X… The picture is app/opengraph-image.png.
  openGraph: {
    type: "website",
    siteName: "NGC Strangers",
    title: "Talk to a stranger from Noakhali Gov't College",
    description: "Anonymous chat. Free, no sign-up, no names. Say hi 👋",
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image" },
  appleWebApp: { title: "NGC Strangers", statusBarStyle: "black-translucent" },
  // A phone's browser shouldn't turn numbers in messages into call links.
  formatDetection: { telephone: false },
  // From Google Search Console; set GOOGLE_SITE_VERIFICATION on Vercel.
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION },
};

export const viewport: Viewport = {
  interactiveWidget: "resizes-content", // Android: the page shrinks for the keyboard (iOS keeps its own behaviour)
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0b14" },
    { media: "(prefers-color-scheme: light)", color: "#f5f4fa" },
  ],
};

// Applies the saved theme before first paint (no flash of the wrong theme).
const themeScript = `try{if(localStorage.getItem("ngc_theme")==="light")document.documentElement.classList.add("light");if(localStorage.getItem("ngc_stories")==="off")document.documentElement.classList.add("no-stories")}catch(e){}`;

// The home page's opening plays once. On a refresh it would only look like everything blinks away.
const openedScript = `try{if(sessionStorage.getItem("ngc_opened"))document.documentElement.classList.add("opened");sessionStorage.setItem("ngc_opened","1")}catch(e){}`;

// View transitions first take pictures of both pages, which is slow in mobile Safari and leaves the old page fading on top
// of the new one. Without the browser feature React changes pages directly, as it does in browsers that don't have it.
const noTransitionsScript = `if(matchMedia("(pointer: coarse), (max-width: 639px)").matches)document.startViewTransition=undefined`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${bengali.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: openedScript }} />
        <script dangerouslySetInnerHTML={{ __html: noTransitionsScript }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        {children}
        <PushSetup />
        {GA_ID && (
          <Suspense>
            <Analytics id={GA_ID} />
          </Suspense>
        )}
      </body>
    </html>
  );
}
