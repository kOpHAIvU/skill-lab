import type { NextConfig } from 'next';

const config: NextConfig = {
  // Static export for S3 + CloudFront (spec §13, §14). No server, no API routes.
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
};

export default config;
