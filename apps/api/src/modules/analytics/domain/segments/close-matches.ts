/** Python's difflib.get_close_matches (SequenceMatcher ratio, Ratcliff/Obershelp), ported from analytics-core: a
 *  rejected name gets "did you mean" suggestions. Strings are compared by code point. */

interface Match {
  readonly i: number;
  readonly j: number;
  readonly size: number;
}

class SequenceMatcher {
  private b: string[] = [];
  private a: string[] = [];
  private b2j = new Map<string, number[]>();
  private fullbcount: Map<string, number> | null = null;

  setB(b: string): void {
    this.b = Array.from(b);
    this.fullbcount = null;
    this.b2j = new Map();
    this.b.forEach((ch, j) => {
      const list = this.b2j.get(ch);
      if (list) list.push(j);
      else this.b2j.set(ch, [j]);
    });
    // autojunk: in a sequence of 200+ items, items making up over 1% of it are not indexed
    const n = this.b.length;
    if (n >= 200) {
      const limit = Math.floor(n / 100) + 1;
      for (const [ch, idxs] of [...this.b2j]) if (idxs.length > limit) this.b2j.delete(ch);
    }
  }

  setA(a: string): void {
    this.a = Array.from(a);
  }

  private longest(alo: number, ahi: number, blo: number, bhi: number): Match {
    const { a, b } = this;
    let besti = alo;
    let bestj = blo;
    let bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (const j of this.b2j.get(a[i]!) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > bestsize) {
          besti = i - k + 1;
          bestj = j - k + 1;
          bestsize = k;
        }
      }
      j2len = next;
    }
    // no junk is configured: extend over equal items an index left out
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) {
      besti -= 1;
      bestj -= 1;
      bestsize += 1;
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) bestsize += 1;
    return { i: besti, j: bestj, size: bestsize };
  }

  private matched(): number {
    const queue: [number, number, number, number][] = [[0, this.a.length, 0, this.b.length]];
    let total = 0;
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop()!;
      const { i, j, size } = this.longest(alo, ahi, blo, bhi);
      if (!size) continue;
      total += size;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + size < ahi && j + size < bhi) queue.push([i + size, ahi, j + size, bhi]);
    }
    return total;
  }

  private score(matches: number): number {
    const length = this.a.length + this.b.length;
    return length ? (2 * matches) / length : 1;
  }

  ratio(): number {
    return this.score(this.matched());
  }

  quickRatio(): number {
    if (!this.fullbcount) {
      this.fullbcount = new Map();
      for (const ch of this.b) this.fullbcount.set(ch, (this.fullbcount.get(ch) ?? 0) + 1);
    }
    const avail = new Map<string, number>();
    let matches = 0;
    for (const ch of this.a) {
      const left = avail.has(ch) ? avail.get(ch)! : (this.fullbcount.get(ch) ?? 0);
      avail.set(ch, left - 1);
      if (left > 0) matches += 1;
    }
    return this.score(matches);
  }

  realQuickRatio(): number {
    return this.score(Math.min(this.a.length, this.b.length));
  }
}

/** The best "good enough" matches of `word` among `possibilities`, best first (ties: the later string first, as
 *  Python's heapq.nlargest orders (score, string) pairs). */
export function closeMatches(word: string, possibilities: Iterable<string>, n = 3, cutoff = 0.6): string[] {
  const s = new SequenceMatcher();
  s.setB(word);
  const found: [number, string][] = [];
  for (const x of possibilities) {
    s.setA(x);
    if (s.realQuickRatio() >= cutoff && s.quickRatio() >= cutoff) {
      const r = s.ratio();
      if (r >= cutoff) found.push([r, x]);
    }
  }
  found.sort((p, q) => q[0] - p[0] || (q[1] > p[1] ? 1 : q[1] < p[1] ? -1 : 0));
  return found.slice(0, n).map(([, x]) => x);
}
