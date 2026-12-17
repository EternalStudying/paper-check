import type { NextConfig } from "next";

const headers=[
  {key:"X-Content-Type-Options",value:"nosniff"},
  {key:"X-Frame-Options",value:"DENY"},
  {key:"Referrer-Policy",value:"no-referrer"},
  {key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=(), payment=()"},
  {key:"Cross-Origin-Opener-Policy",value:"same-origin"},
];
if (process.env.NODE_ENV==="production") headers.push({
  key:"Content-Security-Policy",
  value:[
    "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
    "form-action 'self' https://www.overleaf.com", "img-src 'self' data: blob:",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
    "worker-src 'self' blob:", "connect-src 'self'"
  ].join("; ")
});

const config: NextConfig = {
  devIndicators:false, poweredByHeader:false,
  ...(process.env.PAPER_STANDALONE==="1" ? {output:"standalone" as const} : {}),
  async headers() {
    return [
      {source:"/:path*",headers},
      {source:"/api/:path*",headers:[{key:"Cache-Control",value:"private, no-store"},{key:"X-Robots-Tag",value:"noindex"}]},
      {source:"/art/:path*",headers:[{key:"Cache-Control",value:"public, max-age=86400, stale-while-revalidate=604800"}]},
      {source:"/fonts/:path*",headers:[{key:"Cache-Control",value:"public, max-age=86400, stale-while-revalidate=604800"}]}
    ];
  }
};
export default config;
