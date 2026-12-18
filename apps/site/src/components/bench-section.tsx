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
import type { PoolBenchScore, PoolFile } from '@skill-lab/registry';
import type { Dictionary } from '@/i18n/dictionaries';
import { benchVariant, pct, signed } from '@/lib/bench';

/** Minimum delta for "helps", in points (spec §9.2). */
const HELPS = 10;

function Stat({ label, value, help }: { label: string; value: string; help?: string | undefined }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
      {help ? <dd className="text-xs text-muted-foreground">{help}</dd> : null}
    </div>
  );
}

function CaseTable({ score, t }: { score: PoolBenchScore; t: Dictionary }) {
  const tb = t.report.bench;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{tb.columns.case}</TableHead>
          <TableHead className="text-right">{tb.columns.with}</TableHead>
          <TableHead className="text-right">{tb.columns.without}</TableHead>
          <TableHead className="text-right">{tb.columns.delta}</TableHead>
          <TableHead>{tb.columns.notes}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {score.cases.map((c) => (
          <TableRow key={c.name}>
            <TableCell className="font-mono text-xs">{c.name}</TableCell>
            <TableCell className="text-right tabular-nums">{tb.passed(c.with.passed, c.with.runs)}</TableCell>
            <TableCell className="text-right tabular-nums">
              {tb.passed(c.without.passed, c.without.runs)}
              {c.baseline_runs ? (
                <span className="block text-xs text-muted-foreground">{tb.shared(c.baseline_runs)}</span>
              ) : null}
            </TableCell>
            <TableCell className={`text-right tabular-nums ${c.worse ? 'text-destructive' : ''}`}>
              {c.delta === null ? '–' : signed(c.delta)}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {c.worse ? <Badge variant="destructive">{tb.worse}</Badge> : null}
                {c.stopped_at ? <Badge variant="secondary">{tb.stopped(c.stopped_at)}</Badge> : null}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function BenchCard({ pool, score, t }: { pool: PoolFile; score: PoolBenchScore; t: Dictionary }) {
  const tb = t.report.bench;
  const tt = t.report.trigger;
  const sources = new Set((pool.bench_runs ?? []).map((r) => r.source)).size;
  const id = `bench-${pool.model}-${pool.test_set}`.replace(/[^\w-]/g, '_');
  const ci = score.delta_ci90;
  return (
    <Card aria-labelledby={id} className="gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle id={id} className="font-mono text-base">
            {tt.gateDetail(pool.test_set, pool.model)}
          </CardTitle>
          <Badge variant={benchVariant[score.status]}>{tb.status[score.status]}</Badge>
          {pool.disputed ? <Badge variant="warning">{tt.disputed}</Badge> : null}
        </div>
        <CardDescription className="tabular-nums">
          {tt.runs((pool.bench_runs ?? []).length, sources)} · {tt.updated(pool.updated_at.slice(0, 10))}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {pool.disputed ? (
          <Alert variant="warning">
            <AlertTitle>{tt.disputed}</AlertTitle>
            <AlertDescription>{tt.disputedHelp(pool.deleted_runs ?? 0)}</AlertDescription>
          </Alert>
        ) : null}
        <dl className="grid gap-6 sm:grid-cols-3 lg:grid-cols-5">
          <Stat
            label={tb.withSkill}
            value={pct(score.with.passed, score.with.runs)}
            help={tb.passed(score.with.passed, score.with.runs)}
          />
          <Stat
            label={tb.withoutSkill}
            value={pct(score.without.passed, score.without.runs)}
            help={tb.passed(score.without.passed, score.without.runs)}
          />
          <Stat
            label={tb.delta}
            value={score.delta === null ? '–' : signed(score.delta)}
            help={
              ci
                ? `${tb.deltaHelp(signed(ci.low), signed(ci.high))} · ${score.p === null ? '' : tb.p(score.p.toFixed(3))}`
                : tb.needs(HELPS)
            }
          />
          <Stat
            label={tb.cost}
            value={score.cost_ratio === null ? '–' : `${Math.round(score.cost_ratio * 100)} %`}
            help={score.cost_ratio === null ? undefined : tb.ratio(score.cost_ratio)}
          />
          <Stat
            label={tb.time}
            value={score.duration_ratio === null ? '–' : `${Math.round(score.duration_ratio * 100)} %`}
            help={score.duration_ratio === null ? undefined : tb.ratio(score.duration_ratio)}
          />
        </dl>
        {score.runs_needed ? <p className="text-sm text-muted-foreground">{tb.runsNeeded(score.runs_needed)}</p> : null}
        {score.excluded ? <p className="text-sm text-muted-foreground">{tb.excluded(score.excluded)}</p> : null}
        {score.cases.length ? (
          <section className="flex flex-col gap-2">
            <h4 className="text-sm font-semibold">{tb.cases}</h4>
            <CaseTable score={score} t={t} />
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BenchSection({ pools, t }: { pools: PoolFile[]; t: Dictionary }) {
  const tb = t.report.bench;
  const scored = pools.filter((p) => p.bench_score);
  return (
    <section aria-labelledby="bench" className="flex flex-col gap-3">
      <h2 id="bench" className="text-lg font-semibold">
        {tb.title}
      </h2>
      <p className="max-w-3xl text-sm text-muted-foreground">{scored.length ? tb.lead : tb.none}</p>
      {scored.map((p) => (
        <BenchCard key={`${p.model}/${p.test_set}`} pool={p} score={p.bench_score!} t={t} />
      ))}
    </section>
  );
}
