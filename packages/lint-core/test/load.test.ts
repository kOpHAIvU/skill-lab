import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSkill } from '@skill-lab/lint-core';

describe('loadSkill', () => {
  it('reads every file in the folder with repo-relative paths', async () => {
    const root = await mkdtemp(join(tmpdir(), 'skill-lab-'));
    const dir = join(root, '.claude/skills/demo');
    await mkdir(join(dir, 'references'), { recursive: true });
    await writeFile(join(dir, 'SKILL.md'), '---\nname: demo\n---\n# Demo\n');
    await writeFile(join(dir, 'references/topology.md'), 'notes');
    const s = await loadSkill(root, '.claude/skills/demo');
    expect(s.dir).toBe('.claude/skills/demo');
    expect(s.folder).toBe('demo');
    expect(s.files.map((f) => f.path).sort()).toEqual(['SKILL.md', 'references/topology.md']);
    expect(s.frontmatter.data['name']).toBe('demo');
  });
});
