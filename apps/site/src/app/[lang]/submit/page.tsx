import { ComingSoon } from '@/components/coming-soon';
import { PageIntro } from '@/components/page-intro';
import { pageDictionary } from '@/lib/page';

export default async function SubmitPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  return (
    <>
      <PageIntro title={t.submit.title} lead={t.submit.lead} />
      <ComingSoon text={t.comingSoon} />
    </>
  );
}
