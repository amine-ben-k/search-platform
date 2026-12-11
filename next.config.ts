import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg is a native binary: keep it out of the bundle and ship it with the function.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: {
    "/api/files/*/process": ["./node_modules/ffmpeg-static/ffmpeg"],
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
