import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@vulh/dsys';
import type { ReactNode } from 'react';
import { PageIntro } from '@/components/page-intro';
import { RichText } from '@/components/rich-text';
import { VerdictBadge } from '@/components/verdict-badge';
import type { Locale } from '@/i18n/dictionaries';
import { ruleTexts, standardText } from '@/i18n/standard-text';
import { pageDictionary } from '@/lib/page';
import { lintRules, loadTestSets, MAX_WARNINGS, safetyRows, type Effect, type Severity } from '@/lib/standard';

const VERDICTS = ['Unsafe', 'Invalid', 'Validated', 'Not qualified', 'Inconclusive', 'Qualified'] as const;
const effectVariant: Record<Effect, 'destructive' | 'warning' | 'secondary'> = {
  blocks: 'destructive',
  review: 'warning',
  info: 'secondary',
};
const severityVariant: Record<Severity, 'destructive' | 'warning' | 'secondary'> = {
  error: 'destructive',
  warning: 'warning',
  info: 'secondary',
};

function Section({ id, title, lead, children }: { id: string; title: string; lead?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-24 flex-col gap-3">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {title}
      </h2>
      {lead ? <p className="max-w-3xl text-muted-foreground">{lead}</p> : null}
      {children}
    </section>
  );
}

const ruleCell = 'font-mono text-xs whitespace-nowrap align-top';
const textCell = 'min-w-64 align-top whitespace-normal';

export default async function StandardPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  const lang = (await params).lang as Locale;
  const s = standardText(lang);
  const rt = ruleTexts(lang);
  const testSets = loadTestSets();
  const sections = ['gates', 'verdicts', 'safety', 'lint', 'scoring', 'testSets'] as const;

  return (
    <>
      <PageIntro title={t.standard.title} lead={t.standard.lead} />
      <div className="grid gap-10 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label={s.onThisPage} className="lg:sticky lg:top-24 lg:self-start">
          <p className="mb-2 text-sm font-medium">{s.onThisPage}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm lg:flex-col">
            {sections.map((id) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {s.nav[id]}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-12">
          <Section id="gates" title={s.nav.gates} lead={s.gatesLead}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{s.gateCols.gate}</TableHead>
                  <TableHead>{s.gateCols.question}</TableHead>
                  <TableHead>{s.gateCols.where}</TableHead>
                  <TableHead>{s.gateCols.passes}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.gates.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell className="align-top font-medium whitespace-nowrap">
                      {g.id} {g.name}
                    </TableCell>
                    <TableCell className={textCell}>{g.question}</TableCell>
                    <TableCell className="align-top whitespace-normal">{g.where}</TableCell>
                    <TableCell className="align-top whitespace-normal">
                      {typeof g.passes === 'function' ? g.passes(MAX_WARNINGS) : g.passes}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">{s.proposal}</p>
          </Section>

          <Section id="verdicts" title={s.nav.verdicts} lead={s.verdictsLead}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {VERDICTS.map((v) => (
                <li key={v}>
                  <Card className="h-full gap-2 py-4">
                    <CardHeader className="px-4">
                      <CardTitle>
                        <VerdictBadge verdict={v} t={t} />
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 text-sm text-muted-foreground">{s.verdictMeaning[v]}</CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="safety" title={s.nav.safety} lead={s.safetyLead}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{s.ruleCols.rule}</TableHead>
                  <TableHead>{s.ruleCols.effect}</TableHead>
                  <TableHead>{s.ruleCols.checks}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {safetyRows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className={ruleCell}>{r.id}</TableCell>
                    <TableCell className="align-top">
                      <Badge variant={effectVariant[r.effect]}>{s.effect[r.effect]}</Badge>
                    </TableCell>
                    <TableCell className={textCell}>
                      <RichText text={rt[r.id]?.checks ?? ''} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section id="lint" title={s.nav.lint} lead={s.lintLead(MAX_WARNINGS)}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{s.ruleCols.rule}</TableHead>
                  <TableHead>{s.ruleCols.severity}</TableHead>
                  <TableHead>{s.ruleCols.checks}</TableHead>
                  <TableHead>{s.ruleCols.fix}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lintRules.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className={ruleCell}>{r.id}</TableCell>
                    <TableCell className="align-top">
                      <div className="flex flex-col items-start gap-1">
                        <Badge variant={severityVariant[r.severity]}>{s.severity[r.severity]}</Badge>
                        {r.daily ? <Badge variant="outline">{s.daily}</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell className={textCell}>
                      <RichText text={rt[r.id]?.checks ?? ''} />
                    </TableCell>
                    <TableCell className="min-w-48 align-top whitespace-normal text-muted-foreground">
                      {rt[r.id]?.fix ? <RichText text={rt[r.id]!.fix!} /> : '–'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section id="scoring" title={s.nav.scoring} lead={s.scoringLead}>
            <ol className="flex max-w-3xl list-decimal flex-col gap-2 pl-5">
              {s.scoring.map((step) => (
                <li key={step.title}>
                  <span className="font-medium">{step.title}.</span> {step.body}
                </li>
              ))}
            </ol>
            <p className="max-w-3xl text-sm text-muted-foreground">{s.allRuns}</p>
          </Section>

          <Section id="testSets" title={s.nav.testSets} lead={s.testSetsLead}>
            {testSets.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{s.testSetCols.category}</TableHead>
                    <TableHead>{s.testSetCols.versions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {testSets.map((set) => (
                    <TableRow key={set.category}>
                      <TableCell className="font-mono text-xs">{set.category}</TableCell>
                      <TableCell>
                        {set.versions.length
                          ? set.versions.map((v) => `${set.category}@${v}`).join(', ')
                          : s.noVersions}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="max-w-3xl rounded-md border p-4 text-sm text-muted-foreground">{s.noTestSets}</p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
