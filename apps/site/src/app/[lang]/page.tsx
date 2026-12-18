import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@vulh/dsys';
import { PageIntro } from '@/components/page-intro';
import { pageDictionary } from '@/lib/page';

export default async function CatalogPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  return (
    <>
      <PageIntro title={t.catalog.title} lead={t.catalog.lead} />
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>{t.catalog.emptyTitle}</EmptyTitle>
          <EmptyDescription>{t.catalog.emptyBody}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </>
  );
}
