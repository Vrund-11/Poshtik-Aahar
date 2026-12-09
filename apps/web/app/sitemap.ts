import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_WEB_URL || 'https://foodmart.vercel.app';
  const routes = [
    '/',
    '/pricing',
    '/features',
    '/qr-menu-ordering',
    '/kot-software',
    '/restaurant-billing-software',
    '/cafe-billing-software',
    '/register',
    '/discover',
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: route === '/' ? 'weekly' : 'monthly',
    priority: route === '/' ? 1 : 0.8,
  }));
}
