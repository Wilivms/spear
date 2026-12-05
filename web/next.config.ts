import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const web = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: join(web, ".."),
    resolveAlias: { zod: "./node_modules/zod" },
  },
  async rewrites() {
    return [
      { source: "/agents/:label/.well-known/agent-card.json", destination: "/api/agents/:label/card" },
      { source: "/agents/:label/.well-known/agent.json", destination: "/api/agents/:label/card" },
    ];
  },
};

export default nextConfig;
