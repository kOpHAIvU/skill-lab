import type { KnownSkill, Rule, Skill } from '../types.js';

/** Cosine similarity at or above this is reported (spec §8.3). */
export const OVERLAP_THRESHOLD = 0.6;

const STOPWORDS = new Set(
  'the and for with that this from your you use when into are can not but all any its our their them then than also its about which what will should would could have has had was were been being each other more most such only own same just over very'.split(
    ' ',
  ),
);

export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((t) => !STOPWORDS.has(t));
}

type Vector = Map<string, number>;

/** TF-IDF vectors for a set of documents, idf smoothed so a term in every document still counts a little. */
export function tfidf(docs: readonly string[]): Vector[] {
  const tokenized = docs.map(terms);
  const df = new Map<string, number>();
  for (const doc of tokenized) for (const t of new Set(doc)) df.set(t, (df.get(t) ?? 0) + 1);
  return tokenized.map((doc) => {
    const tf = new Map<string, number>();
    for (const t of doc) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v: Vector = new Map();
    for (const [t, n] of tf) v.set(t, n * (Math.log((docs.length + 1) / ((df.get(t) ?? 0) + 1)) + 1));
    return v;
  });
}

export function cosine(a: Vector, b: Vector): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [t, x] of a) {
    na += x * x;
    dot += x * (b.get(t) ?? 0);
  }
  for (const x of b.values()) nb += x * x;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const describe = (s: Skill) => {
  const d = s.frontmatter.data['description'];
  return typeof d === 'string' ? d : '';
};

/** Earliest known copy: by firstSeen, then by id. */
function earliest(copies: readonly KnownSkill[]): KnownSkill | undefined {
  return [...copies].sort(
    (a, b) => (a.firstSeen ?? '9999').localeCompare(b.firstSeen ?? '9999') || a.id.localeCompare(b.id),
  )[0];
}

export const identical: Rule = {
  id: 'dup/identical',
  severity: 'info',
  check(skill, repo) {
    // The caller leaves the skill itself out of `known` (spec §8.3); every other entry with the same hash is a copy.
    const copies = (repo.known ?? []).filter((k) => k.hash === skill.hash);
    const first = earliest(copies);
    if (!first) return [];
    return [
      {
        message: `Byte-identical to \`${first.id}\`${copies.length > 1 ? ` and ${copies.length - 1} other copies` : ''}. Link to the upstream copy.`,
        location: { file: `${skill.dir}/SKILL.md`, line: 1 },
        data: { upstream: first.id, copies: copies.map((c) => c.id) },
      },
    ];
  },
};

export const descriptionOverlap: Rule = {
  id: 'dup/description-overlap',
  severity: 'info',
  check(skill, repo) {
    const own = describe(skill);
    const others = (repo.known ?? []).filter((k) => k.hash !== skill.hash && k.description);
    if (!own || !others.length) return [];
    const [mine, ...vectors] = tfidf([own, ...others.map((k) => k.description)]);
    if (!mine) return [];
    return others.flatMap((other, i) => {
      const v = vectors[i];
      if (!v) return [];
      const score = cosine(mine, v);
      if (score < OVERLAP_THRESHOLD) return [];
      const shared = [...mine.keys()]
        .filter((t) => v.has(t))
        .sort((a, b) => (mine.get(b) ?? 0) * (v.get(b) ?? 0) - (mine.get(a) ?? 0) * (v.get(a) ?? 0))
        .slice(0, 8);
      return [
        {
          message: `Description is close to \`${other.id}\` (similarity ${score.toFixed(2)}); shared words: ${shared.join(', ')}. L2–L3 show whether one takes the other's prompts.`,
          location: { file: `${skill.dir}/SKILL.md`, line: skill.frontmatter.keyLines['description'] ?? 1 },
          data: { other: other.id, score: Number(score.toFixed(3)), shared },
        },
      ];
    });
  },
};
