import { ComingSoon } from '@/components/coming-soon';
import { PageIntro } from '@/components/page-intro';
import { pageDictionary } from '@/lib/page';

export default async function StandardPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  return (
    <>
      <PageIntro title={t.standard.title} lead={t.standard.lead} />
      <ComingSoon text={t.comingSoon} />
    </>
  );
}
