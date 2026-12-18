'use client';

import { Button, Icon } from '@vulh/dsys';
import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';
import { useState } from 'react';

/** A read-only snippet with a copy button. `copyLabel` and `copiedLabel` are translated by the caller. */
export function CopyField({
  value,
  label,
  copyLabel,
  copiedLabel,
}: {
  value: string;
  label: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-stretch gap-2">
      <code
        aria-label={label}
        className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-muted px-3 py-2 font-mono text-xs whitespace-pre"
      >
        {value}
      </code>
      <Button
        variant="outline"
        size="sm"
        className="h-auto"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <Icon icon={copied ? faCheck : faCopy} />
        <span aria-live="polite">{copied ? copiedLabel : copyLabel}</span>
      </Button>
    </div>
  );
}
