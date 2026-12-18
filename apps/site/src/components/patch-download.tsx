'use client';

import { Button, Icon } from '@vulh/dsys';
import { faDownload } from '@fortawesome/free-solid-svg-icons';

/** Downloads the record's mechanical patch as <name>.diff; built in the browser, nothing is fetched. */
export function PatchDownload({ patch, name, label }: { patch: string; name: string; label: string }) {
  return (
    <Button
      onClick={() => {
        const url = URL.createObjectURL(new Blob([patch], { type: 'text/x-diff' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `${name}-skill-lab.diff`;
        a.click();
        URL.revokeObjectURL(url);
      }}
    >
      <Icon icon={faDownload} />
      {label}
    </Button>
  );
}
