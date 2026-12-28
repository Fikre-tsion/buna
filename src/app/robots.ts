import type { MetadataRoute } from 'next';
import { resolveAppUrl } from '@/lib/seo/schema';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveAppUrl(process.env.NEXT_PUBLIC_APP_URL);

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/lots', '/origins', '/compliance', '/roasters', '/checkout'],
        disallow: ['/api/', '/orders', '/login', '/register'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
