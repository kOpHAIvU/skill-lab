import {
  Alert,
  AlertDescription,
  AlertTitle,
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
import type { PoolFile, PoolPrompt, PoolScore, SeenAt } from '@skill-lab/registry';
import type { Dictionary } from '@/i18n/dictionaries';
import { scoreVariant } from '@/lib/trigger';
import { FixCard } from './report-sections';

const outcomeVariant = {
  hit: 'success',
  correct: 'success',
  miss: 'destructive',
  stolen: 'destructive',
  incomplete: 'secondary',
} as const;

const rate = (v: number | null) => (v === null ? '–' : v.toFixed(2));

function Metric({
  label,
  help,
  value,
  min,
  t,
}: {
  label: string;
  help: string;
  value: number | null;
  min: number;
  t: Dictionary;
}) {
  const ok = value !== null && value >= min;
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="flex items-baseline gap-2">
        <span className={`text-2xl font-semibold tabular-nums ${ok ? '' : 'text-destructive'}`}>{rate(value)}</span>
        <span className="text-xs text-muted-foreground">{t.report.trigger.atLeast(min.toFixed(2))}</span>
      </dd>
      <dd className="text-xs text-muted-foreground">{help}</dd>
    </div>
  );
}

function Confusion({ score, t }: { score: PoolScore; t: Dictionary }) {
  const c = t.report.trigger.confusionCols;
  return (
    <Table className="w-auto">
      <TableHeader>
        <TableRow>
          <TableHead />
          <TableHead className="text-right">{c.fired}</TableHead>
          <TableHead className="text-right">{c.notFired}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="tabular-nums">
        <TableRow>
          <TableHead scope="row">{c.should}</TableHead>
          <TableCell className="text-right">{score.tp}</TableCell>
          <TableCell className="text-right">{score.fn}</TableCell>
        </TableRow>
        <TableRow>
          <TableHead scope="row">{c.shouldNot}</TableHead>
          <TableCell className="text-right">{score.fp}</TableCell>
          <TableCell className="text-right">{score.tn}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

function PromptTable({ prompts, flaky, t }: { prompts: PoolPrompt[]; flaky: string[]; t: Dictionary }) {
  const tt = t.report.trigger;
  const flakySet = new Set(flaky);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{tt.columns.prompt}</TableHead>
          <TableHead>{tt.columns.kind}</TableHead>
          <TableHead className="text-right">{tt.columns.fired}</TableHead>
          <TableHead>{tt.columns.outcome}</TableHead>
          <TableHead>{tt.columns.instead}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {prompts.map((p) => (
          <TableRow key={p.id}>
            <TableCell className="max-w-md whitespace-normal">
              <span className="font-mono text-xs text-muted-foreground">{p.id}</span> {p.text}
            </TableCell>
            <TableCell className="text-muted-foreground">{p.should ? tt.kind.should : tt.kind.shouldNot}</TableCell>
            <TableCell className="text-right tabular-nums">
              {tt.fired(p.fired, p.runs)}
              {p.excluded ? (
                <span className="block text-xs text-muted-foreground">{tt.excluded(p.excluded)}</span>
              ) : null}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                <Badge variant={outcomeVariant[p.outcome]}>{tt.outcome[p.outcome]}</Badge>
                {flakySet.has(p.id) ? <Badge variant="warning">{tt.flakyBadge}</Badge> : null}
              </div>
            </TableCell>
            <TableCell className="font-mono text-xs">{p.instead ?? ''}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PoolCard({ pool, at, t }: { pool: PoolFile; at: SeenAt; t: Dictionary }) {
  const tt = t.report.trigger;
  const s = pool.score;
  const sources = new Set(pool.runs.map((r) => r.source)).size;
  const id = `pool-${pool.model}-${pool.test_set}`.replace(/[^\w-]/g, '_');
  return (
    <Card aria-labelledby={id} className="gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle id={id} className="font-mono text-base">
            {tt.gateDetail(pool.test_set, pool.model)}
          </CardTitle>
          <Badge variant={scoreVariant[s.status]}>{tt.status[s.status]}</Badge>
          {pool.disputed ? <Badge variant="warning">{tt.disputed}</Badge> : null}
        </div>
        <CardDescription className="tabular-nums">
          {tt.runs(pool.runs.length, sources)} · {tt.updated(pool.updated_at.slice(0, 10))}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {pool.disputed ? (
          <Alert variant="warning">
            <AlertTitle>{tt.disputed}</AlertTitle>
            <AlertDescription>{tt.disputedHelp(pool.deleted_runs ?? 0)}</AlertDescription>
          </Alert>
        ) : pool.deleted_runs ? (
          <p className="text-sm text-muted-foreground">{tt.deleted(pool.deleted_runs)}</p>
        ) : null}
        <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
          <dl className="grid gap-6 sm:grid-cols-2">
            <Metric label={tt.recall} help={tt.recallHelp} value={s.recall} min={s.thresholds.recall} t={t} />
            <Metric
              label={tt.precision}
              help={tt.precisionHelp}
              value={s.precision}
              min={s.thresholds.precision}
              t={t}
            />
          </dl>
          <section aria-label={tt.confusion}>
            <Confusion score={s} t={t} />
          </section>
        </div>
        {s.flaky.length ? <p className="text-sm text-muted-foreground">{tt.flaky(s.flaky.length)}</p> : null}
        {pool.quick_score && pool.quick.length ? (
          <p className="text-sm text-muted-foreground">
            {tt.quick}: {tt.recall} {rate(pool.quick_score.recall)} · {tt.precision} {rate(pool.quick_score.precision)}
          </p>
        ) : null}
        {pool.fixes.length ? (
          <section className="flex flex-col gap-2">
            <h4 className="text-sm font-semibold">{t.report.fixes}</h4>
            <ol className="flex flex-col gap-3">
              {pool.fixes.map((f, i) => (
                <li key={`${f.rule}-${i}`}>
                  <FixCard fix={f} n={i + 1} at={at} t={t} />
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {s.prompts?.length ? (
          <section className="flex flex-col gap-2">
            <h4 className="text-sm font-semibold">{tt.prompts}</h4>
            <PromptTable prompts={s.prompts} flaky={s.flaky} t={t} />
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function TriggerSection({ pools, at, t }: { pools: PoolFile[]; at: SeenAt; t: Dictionary }) {
  const tt = t.report.trigger;
  return (
    <section aria-labelledby="trigger" className="flex flex-col gap-3">
      <h2 id="trigger" className="text-lg font-semibold">
        {tt.title}
      </h2>
      <p className="max-w-3xl text-sm text-muted-foreground">{pools.length ? tt.lead : tt.none}</p>
      {pools.map((p) => (
        <PoolCard key={`${p.model}/${p.test_set}`} pool={p} at={at} t={t} />
      ))}
    </section>
  );
}
