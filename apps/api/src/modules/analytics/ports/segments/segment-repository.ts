/** A saved segment as stored: a named rule and the sizes counted when it was saved. */
export interface SegmentRecord {
  readonly id: number;
  readonly name: string;
  readonly rule: Record<string, unknown>;
  readonly peopleCount: number | null;
  readonly appUserCount: number | null;
  readonly updatedAt: Date;
}

export interface SegmentFields {
  readonly name: string;
  readonly rule: Record<string, unknown>;
  readonly peopleCount: number;
  readonly appUserCount: number;
}

export interface SegmentRepository {
  list(): Promise<SegmentRecord[]>;
  create(fields: SegmentFields): Promise<SegmentRecord>;
  /** null when there is no such segment */
  update(id: number, fields: SegmentFields): Promise<SegmentRecord | null>;
  /** false when there was no such segment */
  remove(id: number): Promise<boolean>;
}

export const SEGMENT_REPOSITORY = Symbol('SegmentRepository');
