import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_WEB_URL || 'https://foodmart.vercel.app';
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/pricing',
          '/features',
          '/qr-menu-ordering',
          '/kot-software',
          '/restaurant-billing-software',
          '/cafe-billing-software',
          '/register',
          '/discover',
        ],
        disallow: ['/api/', '/pos', '/manager', '/kitchen', '/owner', '/admin', '/bill/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
