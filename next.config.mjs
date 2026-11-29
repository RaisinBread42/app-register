/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    optimizePackageImports: ['@astryxdesign/core'],
    // The dependency import sends a package-lock.json (up to DEPENDENCY_IMPORT_MAX_BYTES, 5 MB) through a server action.
    serverActions: {bodySizeLimit: '6mb'},
  },
  // [59] The page that approves an AI agent is never shown inside another site's frame, so no one can trick a click on Approve.
  async headers() {
    return [{source: '/connect', headers: [{key: 'X-Frame-Options', value: 'DENY'}, {key: 'Content-Security-Policy', value: "frame-ancestors 'none'"}]}];
  },
};

export default nextConfig;
