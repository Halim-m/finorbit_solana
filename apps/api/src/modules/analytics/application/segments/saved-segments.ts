import { Inject, Injectable } from '@nestjs/common';
import type { Segment, SegmentInput } from '@finscope/contracts';
import { DomainError } from '../../../../shared/kernel/domain-error.js';
import { formatRule } from '../../domain/segments/query-text.js';
import { parseRule } from '../../domain/segments/rule.js';
import { PEOPLE_STORE, type PeopleStore } from '../../ports/segments/people-store.js';
import { SEGMENT_REPOSITORY, type SegmentRecord, type SegmentRepository } from '../../ports/segments/segment-repository.js';
import { asContract, Segments } from './segments.js';

/** A stored rule that no longer validates (the catalog changed) is listed with no text. */
function textOf(rule: Record<string, unknown>): string {
  try {
    return formatRule(parseRule(rule));
  } catch {
    return '';
  }
}

const view = (s: SegmentRecord): Segment => ({
  id: s.id,
  name: s.name,
  rule: s.rule as unknown as Segment['rule'],
  text: textOf(s.rule),
  peopleCount: s.peopleCount,
  appUserCount: s.appUserCount,
  updatedAt: s.updatedAt.toISOString(),
});

/** Named, reusable rules; each keeps the sizes counted when it was saved. */
@Injectable()
export class SavedSegments {
  constructor(
    @Inject(SEGMENT_REPOSITORY) private readonly repository: SegmentRepository,
    @Inject(PEOPLE_STORE) private readonly store: PeopleStore,
    private readonly segments: Segments,
  ) {}

  async list(): Promise<{ segments: Segment[] }> {
    return { segments: (await this.repository.list()).map(view) };
  }

  /** id 0 creates; any other id replaces that segment (404 when there is none). */
  async save(id: number, input: SegmentInput): Promise<Segment> {
    const rule = this.segments.rule(input.rule);
    const counts = await this.store.count(rule);
    const fields = { name: input.name.trim(), rule: asContract(rule) as unknown as Record<string, unknown>, peopleCount: counts.people, appUserCount: counts.appUsers };
    const saved = id === 0 ? await this.repository.create(fields) : await this.repository.update(id, fields);
    if (!saved) throw new DomainError('not_found', 'segment_not_found');
    return view(saved);
  }

  async remove(id: number): Promise<void> {
    if (!(await this.repository.remove(id))) throw new DomainError('not_found', 'segment_not_found');
  }
}
