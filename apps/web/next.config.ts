import path from "node:path";
import { loadRootEnv } from "./root-env";
import type { NextConfig } from "next";

loadRootEnv();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The Prisma Client is TypeScript source in the @fss/db workspace.
  transpilePackages: ["@fss/db"],
  poweredByHeader: false,
  turbopack: {
    root: path.resolve(__dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
