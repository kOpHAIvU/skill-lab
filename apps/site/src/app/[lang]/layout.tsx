import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { getDictionary, isLocale, locales } from '@/i18n/dictionaries';
import '../globals.css';

export const metadata: Metadata = {
  title: { default: 'Skill Lab', template: '%s · Skill Lab' },
  description: 'Independent checks, benchmarks and fix lists for Claude skills published on GitHub.',
};

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export const dynamicParams = false;

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  return (
    <html lang={lang}>
      <body className="flex min-h-screen flex-col">
        <SiteHeader lang={lang} t={t} />
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-8">{children}</main>
        <SiteFooter t={t} />
      </body>
    </html>
  );
}
