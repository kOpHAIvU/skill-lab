'use client';

import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@vulh/dsys';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { IndexEntry, Verdict } from '@skill-lab/registry';
import { getDictionary } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/dictionaries';
import { reportPath, verdictVariant } from '@/lib/site';

const VERDICTS: Verdict[] = ['Qualified', 'Validated', 'Inconclusive', 'Not qualified', 'Invalid', 'Unsafe'];
const NONE = '\u0000none';

const uniq = (values: (string | undefined)[]) =>
  [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b));

/** Search and filters run in the browser on index.json (spec §13). */
export function CatalogBrowser({ skills, lang }: { skills: IndexEntry[]; lang: Locale }) {
  // Loaded here, not passed from the server page: the dictionary holds functions, which props cannot carry.
  const t = getDictionary(lang);
  const [query, setQuery] = useState('');
  const [verdict, setVerdict] = useState('');
  const [category, setCategory] = useState('');
  const [repo, setRepo] = useState('');
  const [license, setLicense] = useState('');

  const options = useMemo(
    () => ({
      categories: uniq(skills.map((s) => s.category)),
      repos: uniq(skills.flatMap((s) => s.repos)),
      licenses: uniq(skills.map((s) => s.license)),
      counts: Object.fromEntries(VERDICTS.map((v) => [v, skills.filter((s) => s.verdict === v).length])),
    }),
    [skills],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter(
      (s) =>
        (!q || `${s.name} ${s.description} ${s.repos.join(' ')}`.toLowerCase().includes(q)) &&
        (!verdict || s.verdict === verdict) &&
        (!category || s.category === category) &&
        (!repo || s.repos.includes(repo)) &&
        (!license || (license === NONE ? !s.license : s.license === license)),
    );
  }, [skills, query, verdict, category, repo, license]);

  const filtered = query || verdict || category || repo || license;
  const clear = () => {
    setQuery('');
    setVerdict('');
    setCategory('');
    setRepo('');
    setLicense('');
  };

  return (
    <section className="flex flex-col gap-4" aria-label={t.nav.catalog}>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t.browse.allVerdicts}>
        {VERDICTS.filter((v) => options.counts[v]).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={verdict === v}
            onClick={() => setVerdict(verdict === v ? '' : v)}
            className="rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-pressed:ring-2 aria-pressed:ring-ring"
          >
            <Badge variant={verdictVariant[v]}>
              {t.verdicts[v]} · {options.counts[v]}
            </Badge>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-64 flex-1 flex-col gap-1.5 text-sm font-medium">
          {t.browse.search}
          <Input
            type="search"
            value={query}
            placeholder={t.browse.searchPlaceholder}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <NativeSelect aria-label={t.browse.allVerdicts} value={verdict} onChange={(e) => setVerdict(e.target.value)}>
          <NativeSelectOption value="">{t.browse.allVerdicts}</NativeSelectOption>
          {VERDICTS.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {t.verdicts[v]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {options.categories.length ? (
          <NativeSelect
            aria-label={t.browse.allCategories}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <NativeSelectOption value="">{t.browse.allCategories}</NativeSelectOption>
            {options.categories.map((c) => (
              <NativeSelectOption key={c} value={c}>
                {c}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        <NativeSelect aria-label={t.browse.allRepos} value={repo} onChange={(e) => setRepo(e.target.value)}>
          <NativeSelectOption value="">{t.browse.allRepos}</NativeSelectOption>
          {options.repos.map((r) => (
            <NativeSelectOption key={r} value={r}>
              {r}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label={t.browse.allLicenses} value={license} onChange={(e) => setLicense(e.target.value)}>
          <NativeSelectOption value="">{t.browse.allLicenses}</NativeSelectOption>
          {options.licenses.map((l) => (
            <NativeSelectOption key={l} value={l}>
              {l}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={NONE}>{t.browse.noLicense}</NativeSelectOption>
        </NativeSelect>
      </div>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t.browse.count(shown.length, skills.length)}
      </p>

      {shown.length ? (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.browse.columns.skill}</TableHead>
                <TableHead>{t.browse.columns.repo}</TableHead>
                <TableHead>{t.browse.columns.verdict}</TableHead>
                <TableHead className="text-right">{t.browse.columns.issues}</TableHead>
                <TableHead className="text-right">{t.browse.columns.fixes}</TableHead>
                <TableHead>{t.browse.columns.checked}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((s) => (
                <TableRow key={s.hash}>
                  <TableCell className="max-w-md whitespace-normal">
                    <Link
                      href={reportPath(lang, s.hash)}
                      className="font-medium underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {s.name}
                    </Link>
                    <p className="line-clamp-2 text-sm text-muted-foreground">{s.description}</p>
                  </TableCell>
                  <TableCell className="text-sm">{s.repos.join(', ')}</TableCell>
                  <TableCell>
                    <Badge variant={verdictVariant[s.verdict]}>{t.verdicts[s.verdict]}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.errors} · {s.warnings}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{s.fixes}</TableCell>
                  <TableCell className="text-sm text-muted-foreground tabular-nums">
                    {s.checked_at.slice(0, 10)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{t.browse.noMatch}</EmptyTitle>
            <EmptyDescription>
              {filtered ? (
                <Button variant="outline" size="sm" onClick={clear}>
                  {t.browse.clear}
                </Button>
              ) : null}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </section>
  );
}
