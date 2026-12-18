import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@vulh/dsys';
import { CatalogBrowser } from '@/components/catalog-browser';
import { PageIntro } from '@/components/page-intro';
import { isLocale } from '@/i18n/dictionaries';
import { pageDictionary } from '@/lib/page';
import { shownVerdict } from '@/lib/bench';
import { loadIndex, loadPools } from '@/lib/registry';

export default async function CatalogPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  const { lang } = await params;
  const skills = loadIndex().skills.map((s) => ({ ...s, verdict: shownVerdict(s.verdict, loadPools(s.hash)) }));
  return (
    <>
      <PageIntro title={t.catalog.title} lead={t.catalog.lead} />
      {skills.length && isLocale(lang) ? (
        <CatalogBrowser skills={skills} lang={lang} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{t.catalog.emptyTitle}</EmptyTitle>
            <EmptyDescription>{t.catalog.emptyBody}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  );
}
