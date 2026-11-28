import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Locale files and voice clips are read from disk at runtime; make sure serverless
  // bundles (e.g. Vercel) include them.
  outputFileTracingIncludes: {
    "/**": ["./locales/**/*", "./public/audio/**/*"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
