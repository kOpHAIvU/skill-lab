import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@vulh/dsys';
import Link from 'next/link';
import type { PoolFile, RecordFix, SeenAt, SkillRecord } from '@skill-lab/registry';
import type { Dictionary, Locale } from '@/i18n/dictionaries';
import { githubBlob, reportPath } from '@/lib/site';
import { benchVariant, gatePools, shownVerdict } from '@/lib/bench';
import { loadPools } from '@/lib/registry';
import { scoreVariant } from '@/lib/trigger';
import { VerdictBadge } from './verdict-badge';

const where = (l: { file: string; line?: number }) => (l.line ? `${l.file}:${l.line}` : l.file);

function SourceLink({ at, loc }: { at: SeenAt; loc: { file: string; line?: number } }) {
  return (
    <a
      href={githubBlob(at, loc.file, loc.line)}
      className="font-mono text-xs underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {where(loc)}
    </a>
  );
}

export function GateCards({ record, pools, t }: { record: SkillRecord; pools: PoolFile[]; t: Dictionary }) {
  const { g2, g3 } = gatePools(pools);
  const g0 = record.g0;
  const g1 = record.g1;
  type BadgeVariant = 'success' | 'warning' | 'destructive' | 'secondary' | 'info';
  const gates: { key: string; title: string; status: string; detail?: string | undefined; variant: BadgeVariant }[] = [
    {
      key: 'g0',
      title: t.report.gate.g0,
      status: t.report.g0Status[g0.status],
      detail: g0.cleared_by ? t.report.g0Cleared(g0.cleared_by) : undefined,
      variant: g0.status === 'pass' ? 'success' : g0.status === 'review' ? 'warning' : 'destructive',
    },
    {
      key: 'g1',
      title: t.report.gate.g1,
      status: t.report.g1Status(g1.passed, g1.errors, g1.warnings),
      variant: g1.passed ? 'success' : 'warning',
    },
    g2
      ? {
          key: 'g2',
          title: t.report.gate.g2,
          status: t.report.trigger.status[g2.score.status],
          detail: t.report.trigger.gateDetail(g2.test_set, g2.model),
          variant: g2.disputed ? 'warning' : scoreVariant[g2.score.status],
        }
      : {
          key: 'g2',
          title: t.report.gate.g2,
          status: t.report.notRunShort,
          detail: t.report.notRun,
          variant: 'secondary',
        },
    g3?.bench_score
      ? {
          key: 'g3',
          title: t.report.gate.g3,
          status: t.report.bench.status[g3.bench_score.status],
          detail: t.report.trigger.gateDetail(g3.test_set, g3.model),
          variant: g3.disputed ? 'warning' : benchVariant[g3.bench_score.status],
        }
      : {
          key: 'g3',
          title: t.report.gate.g3,
          status: t.report.notRunShort,
          detail: t.report.notRun,
          variant: 'secondary',
        },
  ];
  return (
    <section aria-labelledby="gates" className="flex flex-col gap-3">
      <h2 id="gates" className="text-lg font-semibold">
        {t.report.gates}
      </h2>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {gates.map((g) => (
          <li key={g.key}>
            <Card className="h-full gap-2 py-4">
              <CardHeader className="px-4">
                <CardTitle className="text-sm">{g.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 px-4 text-sm">
                <Badge variant={g.variant} className="w-fit">
                  {g.status}
                </Badge>
                {g.detail ? <span className="text-muted-foreground">{g.detail}</span> : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
    </section>
  );
}

const confidenceVariant = { mechanical: 'success', likely: 'info', idea: 'secondary' } as const;

export function FixCard({ fix, n, at, t }: { fix: RecordFix; n: number; at: SeenAt; t: Dictionary }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{n}.</span>
          <CardTitle className="text-base">{fix.problem}</CardTitle>
        </div>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <code className="font-mono text-xs">{fix.rule}</code>
          <Badge variant={confidenceVariant[fix.confidence]}>{t.report.confidence[fix.confidence]}</Badge>
          <Badge variant="outline">{fix.source}</Badge>
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4">
        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="text-muted-foreground">{t.report.where}</dt>
          <dd>
            <SourceLink at={at} loc={fix.where} />
          </dd>
          <dt className="text-muted-foreground">{t.report.impact}</dt>
          <dd>{fix.impact}</dd>
          <dt className="text-muted-foreground">{t.report.evidence}</dt>
          <dd className="break-words">{fix.evidence}</dd>
          <dt className="text-muted-foreground">{t.report.suggestion}</dt>
          <dd className="font-medium whitespace-pre-wrap">{fix.suggestion}</dd>
        </dl>
      </CardContent>
    </Card>
  );
}

export function FixList({
  record,
  at,
  t,
  actions,
}: {
  record: SkillRecord;
  at: SeenAt;
  t: Dictionary;
  actions?: React.ReactNode;
}) {
  return (
    <section aria-labelledby="fixes" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="fixes" className="text-lg font-semibold">
            {t.report.fixes}
          </h2>
          <p className="text-sm text-muted-foreground">{record.fixes.length ? t.report.fixesLead : t.report.noFixes}</p>
        </div>
        {actions}
      </div>
      <ol className="flex flex-col gap-3">
        {record.fixes.map((fix, i) => (
          <li key={`${fix.rule}-${i}`}>
            <FixCard fix={fix} n={i + 1} at={at} t={t} />
          </li>
        ))}
      </ol>
    </section>
  );
}

const severityVariant = { error: 'destructive', warning: 'warning', info: 'secondary' } as const;

export function FindingsTable({ record, at, t }: { record: SkillRecord; at: SeenAt; t: Dictionary }) {
  if (!record.findings.length) return null;
  return (
    <section aria-labelledby="findings" className="flex flex-col gap-3">
      <h2 id="findings" className="text-lg font-semibold">
        {t.report.findings}
      </h2>
      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.report.columns.severity}</TableHead>
              <TableHead>{t.report.columns.rule}</TableHead>
              <TableHead>{t.report.columns.where}</TableHead>
              <TableHead>{t.report.columns.message}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {record.findings.map((f, i) => (
              <TableRow key={`${f.rule}-${i}`}>
                <TableCell>
                  <Badge variant={severityVariant[f.severity]}>{t.report.severity[f.severity]}</Badge>
                </TableCell>
                <TableCell>
                  <code className="font-mono text-xs">{f.rule}</code>
                </TableCell>
                <TableCell>
                  <SourceLink at={at} loc={f.location} />
                </TableCell>
                <TableCell className="max-w-xl whitespace-normal">
                  <p className="text-sm">{f.message}</p>
                  {f.excerpt ? (
                    <code className="mt-1 block overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs whitespace-pre">
                      {f.excerpt}
                    </code>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function Versions({
  record,
  versions,
  lang,
  t,
}: {
  record: SkillRecord;
  versions: SkillRecord[];
  lang: Locale;
  t: Dictionary;
}) {
  return (
    <section aria-labelledby="versions" className="flex flex-col gap-3">
      <div>
        <h2 id="versions" className="text-lg font-semibold">
          {t.report.versions}
        </h2>
        <p className="text-sm text-muted-foreground">{t.report.versionsLead}</p>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Hash</TableHead>
              <TableHead>{t.browse.columns.verdict}</TableHead>
              <TableHead>{t.report.firstSeen}</TableHead>
              <TableHead>{t.report.lastSeen}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((v) => {
              const first = v.locations.reduce((m, l) => (l.first_seen < m ? l.first_seen : m), '9999');
              const last = v.locations.reduce((m, l) => (l.last_seen > m ? l.last_seen : m), '');
              return (
                <TableRow key={v.hash} aria-current={v.hash === record.hash ? 'true' : undefined}>
                  <TableCell className="font-mono text-xs">
                    {v.hash === record.hash ? (
                      <span>
                        {v.hash.slice(0, 12)} <Badge variant="outline">{t.report.thisVersion}</Badge>
                      </span>
                    ) : (
                      <Link href={reportPath(lang, v.hash)} className="underline-offset-4 hover:underline">
                        {v.hash.slice(0, 12)}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>
                    <VerdictBadge verdict={shownVerdict(v.verdict, loadPools(v.hash))} t={t} />
                  </TableCell>
                  <TableCell className="tabular-nums">{first}</TableCell>
                  <TableCell className="tabular-nums">{last}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
