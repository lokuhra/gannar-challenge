'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { MatchCard } from './match-card';
import { featuredMatches } from './model';

const SCROLL =
  'grid size-8 shrink-0 place-items-center rounded-full bg-card text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring max-md:hidden';
/** Smallest scroll step, so the arrows move even before the row is measured. */
const MIN_STEP = 240;

/** One horizontal row of match cards, scrolled by the arrow buttons or by swiping on a phone. */
export function FeaturedCarousel({
  matches,
}: {
  matches: readonly DemoMatch[];
}): ReactElement | null {
  const t = useTranslations('sportsbook');
  const track = useRef<HTMLUListElement>(null);
  const featured = featuredMatches(matches);
  if (featured.length === 0) return null;
  const scroll = (direction: 1 | -1): void => {
    const element = track.current;
    if (element === null) return;
    element.scrollBy({
      left: direction * Math.max(element.clientWidth * 0.8, MIN_STEP),
      behavior: 'smooth',
    });
  };
  return (
    <section aria-label={t('featured')} className="flex items-center gap-2">
      <button
        type="button"
        aria-label={t('previousMatches')}
        className={SCROLL}
        onClick={() => {
          scroll(-1);
        }}
      >
        <ChevronLeft aria-hidden={true} className="size-5" />
      </button>
      <ul
        ref={track}
        // Keyboard users scroll the row with the arrow keys once it is focused.
        tabIndex={0}
        className="flex min-w-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 outline-none [scrollbar-width:none] focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring motion-reduce:scroll-auto [&::-webkit-scrollbar]:hidden"
      >
        {featured.map((match) => (
          <li
            key={match.matchId}
            className="w-[max(11.5rem,calc((100%-2.25rem)/4))] shrink-0 snap-start max-md:w-[78%]"
          >
            <MatchCard match={match} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        aria-label={t('nextMatches')}
        className={SCROLL}
        onClick={() => {
          scroll(1);
        }}
      >
        <ChevronRight aria-hidden={true} className="size-5" />
      </button>
    </section>
  );
}
