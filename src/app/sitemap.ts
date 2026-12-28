import type { MetadataRoute } from 'next';
import { listPublishedLots } from '@/lib/queries/catalog';
import { resolveAppUrl } from '@/lib/seo/schema';

export const dynamic = 'force-dynamic';

const STATIC_CORE_ROUTES: ReadonlyArray<{
  path: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;
  priority: number;
}> = [
  { path: '/', changeFrequency: 'weekly', priority: 1.0 },
  { path: '/lots', changeFrequency: 'daily', priority: 0.9 },
  { path: '/origins', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/compliance', changeFrequency: 'daily', priority: 0.7 },
  { path: '/roasters', changeFrequency: 'weekly', priority: 0.7 },
  { path: '/checkout', changeFrequency: 'weekly', priority: 0.6 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  const now = new Date();

  const entries: MetadataRoute.Sitemap = STATIC_CORE_ROUTES.map((route) => ({
    url: `${baseUrl}${route.path}`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  try {
    const lots = await listPublishedLots();
    const seenRegions = new Set<string>();

    for (const lot of lots) {
      const regionKey = lot.originRegion.trim();
      if (regionKey && !seenRegions.has(regionKey.toLowerCase())) {
        seenRegions.add(regionKey.toLowerCase());
        entries.push({
          url: `${baseUrl}/origins/${encodeURIComponent(regionKey)}`,
          lastModified: now,
          changeFrequency: 'weekly',
          priority: 0.8,
        });
      }
      entries.push({
        url: `${baseUrl}/lots/${encodeURIComponent(lot.slug)}`,
        lastModified: now,
        changeFrequency: 'daily',
        priority: 0.9,
      });
    }
  } catch {
    // Graceful fallback when the database is unreachable at build time or during transient outages.
  }

  return entries;
}
