import { getDictionary, isLocale, type Dictionary } from '@/i18n/dictionaries';
import { notFound } from 'next/navigation';

export async function pageDictionary(params: Promise<{ lang: string }>): Promise<Dictionary> {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return getDictionary(lang);
}
