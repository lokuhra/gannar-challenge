import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import type { ReactElement, ReactNode } from 'react';
import { HydrationFlag } from '../components/hydration-flag';
import { QueryProvider } from '../components/query-provider';
import './globals.css';

const montserrat = localFont({
  src: '../../../design/gannar/fonts/montserrat-latin-variable.woff2',
  variable: '--font-montserrat',
  display: 'swap',
});

/** Same GANNAR dark chrome colour on every host (the icons come from app/icon.svg, favicon.ico, apple-icon.png). */
export const viewport: Viewport = { themeColor: '#0f1329' };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return { title: t('appName'), description: t('appDescription') };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}): Promise<ReactElement> {
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);
  return (
    <html lang={locale} className={montserrat.variable}>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <HydrationFlag />
          <QueryProvider>{children}</QueryProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
