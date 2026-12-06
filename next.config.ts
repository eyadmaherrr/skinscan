import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';
const originOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).origin : '';
  } catch {
    return '';
  }
};
const apiOrigin = originOf(process.env.NEXT_PUBLIC_API_BASE_URL);
// The assistant asks the clinic website's /api/assistant (its FAQ).
const clinicOrigin = originOf(process.env.NEXT_PUBLIC_CLINIC_URL || 'https://www.drmahermahmoud.com');
// PostHog (lib/posthog.ts), loaded only after analytics consent: the event API
// and its assets host (lazy-loaded extensions such as exception capture).
const posthogApi = originOf(process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com');
const posthogHosts = [posthogApi, posthogApi.replace(/:\/\/(eu|us)\.i\.posthog\.com$/, '://$1-assets.i.posthog.com')]
  .filter((h, i, all) => h && all.indexOf(h) === i)
  .join(' ');
// Google Analytics 4 (lib/google-analytics.ts), loaded only after analytics consent: gtag.js and its collection hosts.
const gaScript = 'https://www.googletagmanager.com';
const gaHosts = 'https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com';
// Vercel Web Analytics is served from this origin (/_vercel/insights), so 'self' covers it.

const csp = [
  "default-src 'self'",
  // wasm-unsafe-eval: the barcode reader (ZXing WebAssembly, served from /vendor) on browsers without BarcodeDetector.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${posthogHosts} ${gaScript}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: ${gaHosts}`,
  "font-src 'self'",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}${clinicOrigin ? ` ${clinicOrigin}` : ''} ${posthogHosts} ${gaHosts}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
  ...(isProd
    ? [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
      ]
    : []),
];

// ONNX Runtime ships native binaries for every platform (~200 MB). Only the
// build platform's binaries are traced into the server bundle.
const ortPlatforms = ['darwin/arm64', 'darwin/x64', 'linux/arm64', 'linux/x64', 'win32/arm64', 'win32/x64'];
const keep = `${process.platform}/${process.arch}`;
const ortExcludes = ortPlatforms
  .filter((p) => p !== keep)
  .map((p) => `./node_modules/onnxruntime-node/bin/napi-v6/${p}/**`);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Served as they are: the site is deployed as a Vercel service (vercel.json), where the
  // /_next/image optimizer is not routed (it fell through to the 404 page, so the logo broke).
  // The only local images are small, already-compressed WebP files.
  images: { unoptimized: true },
  // English (app/(en)) and Arabic (app/ar) each have their own root layout, so
  // unknown URLs use app/global-not-found.tsx.
  experimental: { globalNotFound: true },
  serverExternalPackages: ['onnxruntime-node', 'sharp'],
  // The models and ONNX Runtime's native library (loaded dynamically by its
  // Node binding, so not found by tracing) must ship with the API routes.
  outputFileTracingIncludes: {
    '/api/skin-scan': ['./models/**/*', `./node_modules/onnxruntime-node/bin/napi-v6/${keep}/**/*`],
    '/api/health': ['./models/**/*', `./node_modules/onnxruntime-node/bin/napi-v6/${keep}/**/*`],
  },
  outputFileTracingExcludes: {
    '/*': ortExcludes,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
