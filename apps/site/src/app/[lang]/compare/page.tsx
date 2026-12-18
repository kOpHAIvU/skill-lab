import { ComingSoon } from '@/components/coming-soon';
import { PageIntro } from '@/components/page-intro';
import { pageDictionary } from '@/lib/page';

export default async function ComparePage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  return (
    <>
      <PageIntro title={t.compare.title} lead={t.compare.lead} />
      <ComingSoon text={t.comingSoon} />
    </>
  );
}
