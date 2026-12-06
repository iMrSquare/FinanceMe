import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  serverExternalPackages: ['better-sqlite3'],
  allowedDevOrigins: ['10.9.94.15'],
  experimental: {
    agentUpgrade: 'security',
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
  // Metadatos OAuth para conectar la IA (RFC 9728 y RFC 8414), también con el sufijo de la ruta /api/mcp
  async rewrites() {
    return [
      { source: '/.well-known/oauth-protected-resource', destination: '/api/oauth/metadata/recurso' },
      { source: '/.well-known/oauth-protected-resource/:path*', destination: '/api/oauth/metadata/recurso' },
      { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/metadata/servidor' },
      { source: '/.well-known/oauth-authorization-server/:path*', destination: '/api/oauth/metadata/servidor' },
      { source: '/.well-known/openid-configuration', destination: '/api/oauth/metadata/servidor' },
    ];
  },
  async redirects() {
    return [
      { source: '/hogar/registros', destination: '/hogar/modulos/registros', permanent: true },
      { source: '/hogar/ahorro', destination: '/hogar/modulos/ahorro', permanent: true },
      { source: '/personal/ahorro', destination: '/personal/modulos/ahorro', permanent: true },
      { source: '/personal/suscripciones', destination: '/personal/modulos/recurrentes', permanent: true },
    ];
  },
};

export default nextConfig;
