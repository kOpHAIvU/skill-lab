import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isBinary, loadSkill } from '@skill-lab/lint-core';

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

describe('binary files', () => {
  it('keeps images in the hash but not as text', async () => {
    const root = await mkdtemp(join(tmpdir(), 'skill-lab-'));
    const dir = join(root, 'skills/demo');
    await mkdir(join(dir, 'refs'), { recursive: true });
    await writeFile(join(dir, 'SKILL.md'), '---\nname: demo\n---\n# Demo\n');
    const image = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0xef, 0x8c, 0xa2, 0x57, 0x45, 0x42, 0x50]);
    await writeFile(join(dir, 'refs/a.webp'), image);
    const first = await loadSkill(root, 'skills/demo');
    expect(first.files.find((f) => f.path === 'refs/a.webp')).toMatchObject({ content: '', binary: true });

    await writeFile(join(dir, 'refs/a.webp'), Buffer.concat([image, Buffer.from([1])]));
    expect((await loadSkill(root, 'skills/demo')).hash).not.toBe(first.hash);
  });

  it('treats invalid UTF-8 without NUL bytes as binary, and accented text as text', () => {
    expect(isBinary(Buffer.from([0xff, 0xfe, 0x41]))).toBe(true);
    expect(isBinary(Buffer.from('Tiếng Việt, café 🚀', 'utf8'))).toBe(false);
  });
});
