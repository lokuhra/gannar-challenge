import { getTranslations } from 'next-intl/server';
import type { ReactElement } from 'react';

/** Placeholder until T26 (back office overview). */
export default async function OverviewPage(): Promise<ReactElement> {
  const t = await getTranslations('backoffice');
  return (
    <section>
      <h1 className="text-2xl font-extrabold">{t('title')}</h1>
      <h2 className="text-lg">{t('overview.title')}</h2>
    </section>
  );
}
