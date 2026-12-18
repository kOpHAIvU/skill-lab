import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Icon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@vulh/dsys';
import { faArrowUpRightFromSquare } from '@fortawesome/free-solid-svg-icons';
import { CopyField } from '@/components/copy-field';
import { PageIntro } from '@/components/page-intro';
import { RichText } from '@/components/rich-text';
import type { Locale } from '@/i18n/dictionaries';
import { submitText } from '@/i18n/submit-text';
import { pageDictionary } from '@/lib/page';
import { skillLabRepo, submitIssueUrl } from '@/lib/site';

const localCommands = `git clone ${skillLabRepo}.git && cd skill-lab && npm ci
npm run skill-lab -- check ../your-repo/.claude/skills/<name> --level 0 --fix-patch fixes.diff`;

const config = `# .skill-lab.yml, at your repo root
skills:
  - path: .claude/skills/write-spec
    category: write-spec        # optional; inferred when missing
goals: [trigger, quality]       # any of: trigger, quality, cost
level: 3                        # 0–4
budget:
  max_runs: 120                 # hard cap on Claude runs in one workflow run
  max_cost_usd: 5               # hard cap on the estimated cost
cases: [add-error-code, rename-field]  # L4: a subset of the category's cases
runs_per_case: 5                # L4: at most, per arm`;

export default async function SubmitPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = await pageDictionary(params);
  const s = submitText((await params).lang as Locale);
  return (
    <>
      <PageIntro title={t.submit.title} lead={t.submit.lead} />

      <section aria-labelledby="steps" className="flex flex-col gap-4">
        <h2 id="steps" className="text-xl font-semibold">
          {s.stepsTitle}
        </h2>
        <ol className="grid gap-3 lg:grid-cols-2">
          {s.steps.map((step, i) => (
            <li key={step.title}>
              <Card className="h-full gap-3 py-5">
                <CardHeader className="px-5">
                  <CardTitle className="flex items-baseline gap-2">
                    <span className="font-mono text-sm text-muted-foreground">{i + 1}.</span>
                    {step.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-5 text-sm">
                  <p>
                    <RichText text={step.body} />
                  </p>
                  {i === 0 ? (
                    <CopyField value={localCommands} label={step.title} copyLabel={s.copy} copiedLabel={s.copied} />
                  ) : null}
                  {i === 1 ? (
                    <Button asChild className="w-fit">
                      <a href={submitIssueUrl}>
                        {s.openIssue}
                        <Icon icon={faArrowUpRightFromSquare} />
                      </a>
                    </Button>
                  ) : null}
                  {'note' in step && step.note ? (
                    <p className="text-muted-foreground">
                      <RichText text={step.note} />
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="levels" className="flex flex-col gap-3">
        <h2 id="levels" className="text-xl font-semibold">
          {s.levelsTitle}
        </h2>
        <p className="max-w-3xl text-muted-foreground">{s.levelsLead}</p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{s.levelCols.level}</TableHead>
              <TableHead>{s.levelCols.does}</TableHead>
              <TableHead>{s.levelCols.calls}</TableHead>
              <TableHead>{s.levelCols.gets}</TableHead>
              <TableHead>{s.levelCols.gate}</TableHead>
              <TableHead>{s.levelCols.when}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.levels.map((l, i) => (
              <TableRow key={l.level}>
                <TableCell className="align-top font-medium whitespace-nowrap">{l.level}</TableCell>
                <TableCell className="min-w-56 align-top whitespace-normal">{l.does}</TableCell>
                <TableCell className="align-top whitespace-normal">{l.calls}</TableCell>
                <TableCell className="min-w-56 align-top whitespace-normal">{l.gets}</TableCell>
                <TableCell className="align-top whitespace-nowrap">{l.gate}</TableCell>
                <TableCell className="align-top">
                  <Badge variant={i === 0 ? 'success' : 'outline'}>{l.when}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section aria-labelledby="budget" className="flex flex-col gap-3">
        <h2 id="budget" className="text-xl font-semibold">
          {s.budgetTitle}
        </h2>
        <p className="max-w-3xl text-muted-foreground">
          <RichText text={s.budgetLead} />
        </p>
        <CopyField value={config} label={s.budgetTitle} copyLabel={s.copy} copiedLabel={s.copied} />
        <p className="text-sm text-muted-foreground">{s.budgetNote}</p>
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        {[
          [s.localTitle, s.localBody],
          [s.optOutTitle, s.optOutBody],
        ].map(([title, body]) => (
          <section key={title} aria-label={title}>
            <Card className="h-full gap-2 py-5">
              <CardHeader className="px-5">
                <CardTitle className="text-base">{title}</CardTitle>
              </CardHeader>
              <CardContent className="px-5 text-sm text-muted-foreground">
                <RichText text={body!} />
              </CardContent>
            </Card>
          </section>
        ))}
      </div>
    </>
  );
}
