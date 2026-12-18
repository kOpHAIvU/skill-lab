import { Badge } from '@vulh/dsys';
import type { Verdict } from '@skill-lab/registry';
import type { Dictionary } from '@/i18n/dictionaries';
import { verdictVariant } from '@/lib/site';

export function VerdictBadge({ verdict, t }: { verdict: Verdict; t: Dictionary }) {
  return <Badge variant={verdictVariant[verdict]}>{t.verdicts[verdict]}</Badge>;
}
