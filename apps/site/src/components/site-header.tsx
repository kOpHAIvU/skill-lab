import { Badge, Button } from '@vulh/dsys';
import Link from 'next/link';
import type { Dictionary, Locale } from '@/i18n/dictionaries';
import { locales } from '@/i18n/dictionaries';

type Section = 'catalog' | 'submit' | 'standard' | 'compare';

const sections: { key: Section; path: string; phase?: boolean }[] = [
  { key: 'catalog', path: '' },
  { key: 'submit', path: 'submit/' },
  { key: 'standard', path: 'standard/' },
  { key: 'compare', path: 'compare/', phase: true },
];

export function SiteHeader({ lang, t }: { lang: Locale; t: Dictionary }) {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex min-h-14 w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 sm:px-8">
        <Link href={`/${lang}/`} className="flex items-center gap-2.5 font-semibold">
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-lg bg-foreground text-xs font-bold text-background"
          >
            SL
          </span>
          {t.brand}
        </Link>
        <nav aria-label="Sections" className="flex flex-wrap gap-1 text-sm">
          {sections.map((s) => (
            <Link
              key={s.key}
              href={`/${lang}/${s.path}`}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {t.nav[s.key]}
              {s.phase ? <Badge variant="outline">{t.phaseBadge}</Badge> : null}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <nav aria-label={t.language} className="flex overflow-hidden rounded-md border text-sm">
            {locales.map((l) => (
              <Link
                key={l}
                href={`/${l}/`}
                lang={l}
                aria-current={l === lang ? 'true' : undefined}
                className="px-2.5 py-1 uppercase text-muted-foreground aria-[current=true]:bg-accent aria-[current=true]:font-medium aria-[current=true]:text-foreground"
              >
                {l}
              </Link>
            ))}
          </nav>
          <Button asChild size="sm">
            <Link href={`/${lang}/submit/`}>{t.submitCta}</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
