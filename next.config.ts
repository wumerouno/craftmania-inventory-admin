import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  serverExternalPackages: [],
  experimental: {},
  // Allow development access from local network
  allowedDevOrigins: ['192.168.1.188', 'localhost'],
};

export default nextConfig;
