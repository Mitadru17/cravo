import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Cravo's local assets are pre-sized WebP files. Vercel Services' catch-all
  // rewrite can serve the web document instead of /_next/image; direct asset
  // requests are served correctly, so avoid that extra runtime dependency.
  images: { unoptimized: true, remotePatterns: [{ protocol: "https", hostname: "www.themealdb.com", pathname: "/images/**" },
    { protocol: "https", hostname: "themealdb.com", pathname: "/images/**" },
    { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
    { protocol: "https", hostname: "images.openfoodfacts.org", pathname: "/images/products/**" },
    { protocol: "https", hostname: "static.openfoodfacts.org", pathname: "/images/products/**" }] },
  outputFileTracingIncludes: { "/ocr/*": ["./node_modules/tesseract.js/dist/worker.min.js", "./node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "./node_modules/@tesseract.js-data/{eng,hin}/4.0.0_best_int/*.gz"] },
  distDir: process.env.CRAVO_NEXT_DIST_DIR ?? ".next",
  async rewrites() {
    // On Vercel Services, top-level vercel.json routes /api/* directly to the api service.
    if (process.env.VERCEL) return [];
    const origin = process.env.CRAVO_API_URL ?? "http://127.0.0.1:8000";
    return [{ source: "/api/:path*", destination: origin + "/:path*" }];
  },
};

export default config;
