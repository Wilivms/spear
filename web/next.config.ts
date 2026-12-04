import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [
      { source: "/agents/:label/.well-known/agent-card.json", destination: "/api/agents/:label/card" },
      { source: "/agents/:label/.well-known/agent.json", destination: "/api/agents/:label/card" },
    ];
  },
};

export default nextConfig;
