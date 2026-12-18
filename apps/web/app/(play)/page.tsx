import { getTranslations } from 'next-intl/server';
import type { ReactElement } from 'react';

/** Placeholder until T24 (player front). */
export default async function PlayPage(): Promise<ReactElement> {
  const t = await getTranslations('player');
  return (
    <section>
      <h1 className="text-2xl font-extrabold">{t('title')}</h1>
      <p className="text-muted-foreground">{t('newMatchHint')}</p>
    </section>
  );
}
