import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "www.themealdb.com", pathname: "/images/**" },
    { protocol: "https", hostname: "themealdb.com", pathname: "/images/**" },
    { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" }] },
  distDir: process.env.CRAVO_NEXT_DIST_DIR ?? ".next",
  async rewrites() {
    const origin = process.env.CRAVO_API_URL ?? "http://127.0.0.1:8000";
    return [{ source: "/api/:path*", destination: origin + "/:path*" }];
  },
};

export default config;
