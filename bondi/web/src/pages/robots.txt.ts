import {PUBLIC_SITE_URL} from 'astro:env/client';

export function GET() {
  const body = `User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Disallow: /app?

Sitemap: ${PUBLIC_SITE_URL}/sitemap.xml
`;
  return new Response(body, {headers: {'content-type': 'text/plain; charset=utf-8'}});
}
