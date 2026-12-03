import type { NextConfig } from "next";

// Configuración principal de Next.js optimizada para PWA, Vercel y Cloudflare Pages
const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  headers: async () => [
    {
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ],
    },
    {
      source: "/manifest.json",
      headers: [
        { key: "Content-Type", value: "application/manifest+json; charset=utf-8" },
      ],
    },
  ],
};

export default nextConfig;
