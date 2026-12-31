// Cloudflare Worker Entry Point — ClassPoll (2025 BAM)
// Routes /api/* to the Supabase API handler and serves static assets from /public.

import { onRequest } from './api.js';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'X-DNS-Prefetch-Control': 'on',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname.startsWith('/api/')) {
      const apiRes = await onRequest({ request, env, ctx });
      const apiHeaders = new Headers(apiRes.headers);
      apiHeaders.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(apiRes.body, {
        status: apiRes.status,
        statusText: apiRes.statusText,
        headers: apiHeaders
      });
    }

    if (url.pathname === '/robots.txt') {
      const body = [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        ''
      ].join('\n');
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    if (url.pathname === '/sitemap.xml') {
      const today = new Date().toISOString().slice(0, 10);
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
    <video:video>
      <video:thumbnail_loc>${origin}/icon-512.png</video:thumbnail_loc>
      <video:title>LostPoll Launch Film — by Zenithway Solutions</video:title>
      <video:description>Real-time classroom and team polling with isolated PostgreSQL tables, live polled and unpolled tracking, student invite links, and one-tap PDF reports.</video:description>
      <video:content_loc>${origin}/media/lostpoll-launch-film.mp4</video:content_loc>
    </video:video>
  </url>
</urlset>
`;
      return new Response(xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    const assetRes = await env.ASSETS.fetch(request);
    const headers = new Headers(assetRes.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      if (!headers.has(k)) headers.set(k, v);
    }

    // Dynamically inject canonical & absolute og:url for index HTML responses
    const ct = headers.get('Content-Type') || '';
    if (ct.includes('text/html') && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await assetRes.text();
      const canonicalTags = `  <link rel="canonical" href="${origin}/" />\n  <link rel="alternate" hreflang="en" href="${origin}/" />\n  <meta property="og:url" content="${origin}/" />\n</head>`;
      const patched = html.replace('</head>', canonicalTags);
      headers.delete('Content-Length');
      return new Response(patched, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers
      });
    }

    return new Response(assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers
    });
  }
};
