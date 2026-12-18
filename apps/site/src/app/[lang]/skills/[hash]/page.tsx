import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@vulh/dsys';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CopyField } from '@/components/copy-field';
import { PatchDownload } from '@/components/patch-download';
import { FindingsTable, FixList, GateCards, Versions } from '@/components/report-sections';
import { BenchSection } from '@/components/bench-section';
import { TriggerSection } from '@/components/trigger-section';
import { VerdictBadge } from '@/components/verdict-badge';
import { getDictionary, isLocale, locales } from '@/i18n/dictionaries';
import { loadAllRecords, loadIndex, loadPools, loadRecord, versionsOf } from '@/lib/registry';
import { shownVerdict } from '@/lib/bench';
import { badgePath, githubTree, reportPath, siteUrl } from '@/lib/site';

type Params = Promise<{ lang: string; hash: string }>;

/** Placeholder so the route still exports while the registry is empty; it renders the 404 page. */
const EMPTY = 'none';

export function generateStaticParams() {
  const hashes = loadIndex().skills.map((s) => s.hash);
  return locales.flatMap((lang) => (hashes.length ? hashes : [EMPTY]).map((hash) => ({ lang, hash })));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { hash } = await params;
  const record = loadRecord(hash);
  return record ? { title: record.name, description: record.description.slice(0, 160) } : {};
}

export default async function ReportPage({ params }: { params: Params }) {
  const { lang, hash } = await params;
  if (!isLocale(lang)) notFound();
  const record = loadRecord(hash);
  if (!record) notFound();
  const t = getDictionary(lang);
  const at = record.locations[0]!;
  const pools = loadPools(record.hash);
  const verdict = shownVerdict(record.verdict, pools);
  const badge = `${siteUrl}${badgePath(at, record.name)}`;
  const report = `${siteUrl}${reportPath('en', record.hash)}`;
  const snippet = `[![Skill Lab: ${verdict}](${badge})](${report})`;
  const mechanical = record.fixes.filter((f) => f.confidence === 'mechanical').length;

  return (
    <>
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/${lang}/`}>{t.report.back}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{record.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{record.name}</h1>
          <VerdictBadge verdict={verdict} t={t} />
        </div>
        <p className="max-w-3xl text-muted-foreground">{record.description}</p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">{t.report.seenIn}</dt>
          <dd className="flex flex-col gap-0.5">
            {record.locations.map((l) => (
              <a
                key={`${l.owner}/${l.repo}/${l.path}`}
                href={githubTree(l)}
                className="font-mono text-xs underline-offset-4 hover:underline"
              >
                {l.owner}/{l.repo}@{l.sha.slice(0, 7)}:{l.path}
              </a>
            ))}
          </dd>
          <dt className="text-muted-foreground">{t.report.checked}</dt>
          <dd className="tabular-nums">
            {record.checked_at.slice(0, 10)} · {t.report.size(record.size.lines, record.size.tokens, record.size.files)}
          </dd>
          <dt className="text-muted-foreground">{t.report.license}</dt>
          <dd>{record.license ?? t.report.noLicense}</dd>
        </dl>
      </header>

      <section aria-labelledby="badge" className="flex flex-col gap-2">
        <h2 id="badge" className="text-sm font-semibold">
          {t.report.badge}
        </h2>
        <p className="text-sm text-muted-foreground">{t.report.badgeHelp}</p>
        <CopyField value={snippet} label={t.report.badge} copyLabel={t.report.copy} copiedLabel={t.report.copied} />
      </section>

      <GateCards record={record} pools={pools} t={t} />

      <Tabs defaultValue="overview" className="gap-6">
        <TabsList>
          <TabsTrigger value="overview">{t.report.tabs.overview}</TabsTrigger>
          <TabsTrigger value="trigger">{t.report.tabs.trigger}</TabsTrigger>
          <TabsTrigger value="bench">{t.report.tabs.bench}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" forceMount className="flex flex-col gap-8 data-[state=inactive]:hidden">
          <FixList
            record={record}
            at={at}
            t={t}
            actions={
              record.patch && mechanical ? (
                <div className="flex flex-col items-end gap-1">
                  <PatchDownload patch={record.patch} name={record.name} label={t.report.downloadPatch(mechanical)} />
                  <p className="max-w-xs text-right text-xs text-muted-foreground">{t.report.patchHelp}</p>
                </div>
              ) : undefined
            }
          />

          <FindingsTable record={record} at={at} t={t} />
        </TabsContent>
        <TabsContent value="trigger" forceMount className="data-[state=inactive]:hidden">
          <TriggerSection pools={pools} at={at} t={t} />
        </TabsContent>
        <TabsContent value="bench" forceMount className="data-[state=inactive]:hidden">
          <BenchSection pools={pools} t={t} />
        </TabsContent>
      </Tabs>
      <Versions record={record} versions={versionsOf(record, loadAllRecords())} lang={lang} t={t} />
    </>
  );
}
