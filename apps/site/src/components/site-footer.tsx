import type { Dictionary } from '@/i18n/dictionaries';

export function SiteFooter({ t }: { t: Dictionary }) {
  return (
    <footer className="border-t">
      <p className="mx-auto w-full max-w-6xl px-4 py-6 text-sm text-muted-foreground sm:px-8">{t.footer}</p>
    </footer>
  );
}
