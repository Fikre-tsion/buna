'use client';

import { AnimatePresence, MotionConfig, motion, useMotionValueEvent, useScroll } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useDataSaver } from '@/components/layout/DataSaverProvider';
import { LotImage } from '@/components/ui/LotImage';

const STORY_BEATS = [
  {
    id: 'terroir',
    title: 'Highland terroir under shade canopy',
    body: 'Every published harvest begins with a verified washing station or family estate between 1,920 and 2,320 meters across Gedeo, Sidama, and Guji. Native heirloom landraces dry slowly on raised beds to preserve floral density before export grading.',
    meta: '1,920–2,320 masl · Gedeb, Bensa & Hambela',
    stem: 'lot-sidama-canopy',
    alt: 'Ripe crimson Ethiopian coffee cherries on shade-grown Sidama highland canopy branch in morning mist',
    caption: 'Shade-grown canopy parcels logged before harvest delivery.',
  },
  {
    id: 'cupping',
    title: 'Directive 1106/2025 certified cupping',
    body: 'Before a lot can publish to buyers, our compliance gate verifies an active corporate exporter license with an ECTA-certified lab and Q-grader, or an ops-verified exemption for estates farming at least two hectares. Moisture, screen size, and defects stay permanently linked.',
    meta: '86.50–89.00 SCA · Moisture 11.00%–11.40%',
    stem: 'lot-guji-cupping',
    alt: 'Ethiopian specialty Q-grader cupping bowls and aged brass spoons arranged on warm stone table',
    caption: 'Calibrated Q-grader tables attach signed lab certificates per lot.',
  },
  {
    id: 'eudr',
    title: 'EUDR polygon passport at export',
    body: 'Each harvest carries a closed WGS84 GeoJSON ring validated against self-intersection and coordinate bounds—rendered here as a compact inline SVG instead of heavy map SDKs. Missing or invalid polygons block European dossier export with a clear HTTP 422 error.',
    meta: 'RFC 7946 Polygon · SHA-256 attested digest',
    stem: 'lot-gedeb-washed',
    alt: 'Grade-1 washed Ethiopian heirloom green coffee beans beside blank cotton parchment tag and brass spoon on wet basalt',
    caption: 'Specimen lot plate paired with its plot boundary and SHA-256 digest.',
  },
] as const;

/**
 * Single 1-track, 3-beat held-column editorial story.
 * ONLY component in the repository importing framer-motion so /checkout stays <=120KB gzip.
 * Collapses cleanly to a calm static stack on <768px, prefers-reduced-motion, or Data-Saver.
 */
export function ScrollOriginStory() {
  const { dataSaver } = useDataSaver();
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDesktop, setIsDesktop] = useState(false);
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    const mqDesktop = window.matchMedia('(min-width: 768px)');
    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setIsDesktop(mqDesktop.matches);
      setPrefersReduced(mqReduced.matches);
    };
    sync();
    mqDesktop.addEventListener('change', sync);
    mqReduced.addEventListener('change', sync);
    return () => {
      mqDesktop.removeEventListener('change', sync);
      mqReduced.removeEventListener('change', sync);
    };
  }, []);

  const interactive = isDesktop && !prefersReduced && !dataSaver;

  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ['start center', 'end center'],
  });

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    if (!interactive) return;
    if (latest < 0.34) setActiveIndex(0);
    else if (latest < 0.68) setActiveIndex(1);
    else setActiveIndex(2);
  });

  const current = STORY_BEATS[activeIndex] ?? STORY_BEATS[0];

  return (
    <MotionConfig reducedMotion="user">
      <section className="surface-inverse kf-section" aria-labelledby="origin-story-heading">
        <div className="kf-container">
          <div className="max-w-[60ch]">
            <h2 id="origin-story-heading" className="heading-chapter text-ink">
              From highland plot to verified export dossier
            </h2>
            <p className="mt-4 text-[1.0625rem] leading-[1.6] text-ink-secondary">
              Three checks govern every lot before it leaves Ethiopia: field origin,
              certified lab cupping, and a closed WGS84 plot boundary.
            </p>
          </div>

          {interactive ? (
            <div ref={trackRef} className="mt-14 grid gap-12 md:grid-cols-12 md:items-start">
              {/* Held visual specimen column (<=46% width) */}
              <div className="md:sticky md:top-24 md:col-span-5">
                <div className="relative aspect-[4/5] w-full overflow-hidden bg-surface">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={current.id}
                      initial={{ opacity: 0.25, scale: 1.02 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0.2, scale: 0.99 }}
                      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full w-full"
                    >
                      <LotImage
                        stem={current.stem}
                        alt={current.alt}
                        className="h-full w-full"
                        sizes="(min-width: 768px) 42vw, 100vw"
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>
                <p className="mt-3 text-[0.8125rem] text-ink-muted">{current.caption}</p>
                <div className="mt-4 flex gap-2" role="tablist" aria-label="Origin story stages">
                  {STORY_BEATS.map((beat, idx) => (
                    <button
                      key={beat.id}
                      type="button"
                      role="tab"
                      aria-selected={idx === activeIndex}
                      onClick={() => setActiveIndex(idx)}
                      className={`h-1.5 min-h-[12px] flex-1 cursor-pointer border-b-2 transition-colors ${
                        idx === activeIndex
                          ? 'border-[var(--color-accent-gold-fill)]'
                          : 'border-hairline hover:border-ink-muted'
                      }`}
                      aria-label={beat.title}
                    />
                  ))}
                </div>
              </div>

              {/* Flowing 3-beat prose column */}
              <div className="space-y-24 pb-10 md:col-span-7 md:pl-6">
                {STORY_BEATS.map((beat, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <article
                      key={beat.id}
                      className={`flex min-h-[42vh] flex-col justify-center border-t border-hairline pt-8 transition-opacity duration-300 ${
                        isActive ? 'opacity-100' : 'opacity-65'
                      }`}
                    >
                      <h3 className="font-display text-[clamp(1.65rem,2.8vw,2.35rem)] font-medium leading-[1.18] text-ink">
                        {beat.title}
                      </h3>
                      <p className="mt-4 max-w-[54ch] text-[1.0625rem] leading-[1.65] text-ink-secondary">
                        {beat.body}
                      </p>
                      <p className="data-mono mt-5 text-[0.875rem] text-gold-ink">
                        {beat.meta}
                      </p>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Static calm fallback for mobile <768px, reduced motion, or Addis Data-Saver */
            <div className="mt-12 space-y-12">
              {STORY_BEATS.map((beat) => (
                <article
                  key={beat.id}
                  className="grid gap-6 border-t border-hairline pt-8 md:grid-cols-12 md:items-center"
                >
                  <div className="aspect-[3/2] overflow-hidden bg-surface md:col-span-5">
                    <LotImage
                      stem={beat.stem}
                      alt={beat.alt}
                      className="h-full w-full"
                      sizes="(min-width: 768px) 40vw, 100vw"
                    />
                  </div>
                  <div className="md:col-span-7 md:pl-4">
                    <h3 className="font-display text-[1.75rem] font-medium leading-[1.2] text-ink">
                      {beat.title}
                    </h3>
                    <p className="mt-3 max-w-[56ch] text-[1rem] leading-[1.6] text-ink-secondary">
                      {beat.body}
                    </p>
                    <p className="data-mono mt-4 text-[0.875rem] text-gold-ink">
                      {beat.meta}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </MotionConfig>
  );
}
