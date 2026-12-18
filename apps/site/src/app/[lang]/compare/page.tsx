import {
  Badge,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@vulh/dsys';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageIntro } from '@/components/page-intro';
import { VerdictBadge } from '@/components/verdict-badge';
import { getDictionary, isLocale, type Dictionary, type Locale } from '@/i18n/dictionaries';
import { benchVariant, pct, signed } from '@/lib/bench';
import { compareGroups, type CompareGroup } from '@/lib/compare';
import { pageDictionary } from '@/lib/page';
import { loadAllRecords, loadPools } from '@/lib/registry';
import { reportPath } from '@/lib/site';
import { scoreVariant } from '@/lib/trigger';

const rate = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(2));
const ratio = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)} %`);

function Group({ group, lang, t }: { group: CompareGroup; lang: Locale; t: Dictionary }) {
  const tc = t.compare;
  const id = `group-${group.test_set}-${group.model}`.replace(/[^\w-]/g, '_');
  const rows: { label: string; cell: (e: CompareGroup['entries'][number]) => ReactNode }[] = [
    { label: tc.rows.verdict, cell: (e) => <VerdictBadge verdict={e.verdict} t={t} /> },
    {
      label: tc.rows.g2,
      cell: (e) =>
        e.pool.runs.length ? (
          <Badge variant={scoreVariant[e.pool.score.status]}>{t.report.trigger.status[e.pool.score.status]}</Badge>
        ) : (
          t.report.notRunShort
        ),
    },
    { label: tc.rows.recall, cell: (e) => (e.pool.runs.length ? rate(e.pool.score.recall) : '–') },
    { label: tc.rows.precision, cell: (e) => (e.pool.runs.length ? rate(e.pool.score.precision) : '–') },
    {
      label: tc.rows.g3,
      cell: (e) =>
        e.pool.bench_score ? (
          <Badge variant={benchVariant[e.pool.bench_score.status]}>
            {t.report.bench.status[e.pool.bench_score.status]}
          </Badge>
        ) : (
          t.report.notRunShort
        ),
    },
    {
      label: tc.rows.with,
      cell: (e) => (e.pool.bench_score ? pct(e.pool.bench_score.with.passed, e.pool.bench_score.with.runs) : '–'),
    },
    {
      label: tc.rows.without,
      cell: (e) => (e.pool.bench_score ? pct(e.pool.bench_score.without.passed, e.pool.bench_score.without.runs) : '–'),
    },
    {
      label: tc.rows.delta,
      cell: (e) => (e.pool.bench_score?.delta != null ? signed(e.pool.bench_score.delta) : '–'),
    },
    { label: tc.rows.cost, cell: (e) => ratio(e.pool.bench_score?.cost_ratio) },
    { label: tc.rows.time, cell: (e) => ratio(e.pool.bench_score?.duration_ratio) },
    { label: tc.rows.size, cell: (e) => tc.tokens(e.record.size.tokens) },
    { label: tc.rows.fixes, cell: (e) => e.record.fixes.length },
    { label: tc.rows.license, cell: (e) => e.record.license ?? t.report.noLicense },
  ];
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={id} className="font-mono text-lg font-semibold">
          {tc.group(group.test_set, group.model)}
        </h2>
        <span className="text-sm text-muted-foreground">{tc.skills(group.entries.length)}</span>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tc.metric}</TableHead>
            {group.entries.map((e) => (
              <TableHead key={e.record.hash}>
                <Link href={reportPath(lang, e.record.hash)} className="underline-offset-4 hover:underline">
                  {e.record.name}
                </Link>
                <span className="block font-mono text-xs font-normal text-muted-foreground">
                  {e.record.locations[0] ? `${e.record.locations[0].owner}/${e.record.locations[0].repo}` : ''}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className="tabular-nums">
          {rows.map((r) => (
            <TableRow key={r.label}>
              <TableHead scope="row">{r.label}</TableHead>
              {group.entries.map((e) => (
                <TableCell key={e.record.hash}>{r.cell(e)}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {group.cases.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{tc.casesTitle}</h3>
          <p className="text-sm text-muted-foreground">
            {tc.casesLead} {tc.stoppedMark} · {tc.worseMark}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.report.bench.columns.case}</TableHead>
                {group.entries.map((e) => (
                  <TableHead key={e.record.hash} className="text-right">
                    {e.record.name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              {group.cases.map((name) => (
                <TableRow key={name}>
                  <TableHead scope="row" className="font-mono text-xs">
                    {name}
                  </TableHead>
                  {group.entries.map((e) => {
                    const c = e.pool.bench_score?.cases.find((x) => x.name === name);
                    return (
                      <TableCell key={e.record.hash} className={`text-right ${c?.worse ? 'text-destructive' : ''}`}>
                        {c ? `${c.with.passed}/${c.with.runs}${c.stopped_at ? '*' : ''}${c.worse ? '!' : ''}` : '–'}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </section>
  );
}

export default async function ComparePage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  const { lang } = await params;
  const groups = compareGroups(loadAllRecords(), loadPools);
  return (
    <>
      <PageIntro title={t.compare.title} lead={t.compare.lead} />
      {groups.length && isLocale(lang) ? (
        groups.map((g) => <Group key={`${g.test_set}/${g.model}`} group={g} lang={lang} t={getDictionary(lang)} />)
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{t.compare.title}</EmptyTitle>
            <EmptyDescription>{t.compare.none}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  );
}
