import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@smartprint/shared'],
  async headers() {
    return [
      {
        source: '/track/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex' },
        ],
      },
    ];
  },
};

export default nextConfig;
