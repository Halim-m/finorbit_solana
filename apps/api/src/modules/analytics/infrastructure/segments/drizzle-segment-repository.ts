import { Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import { DbContext } from '../../../../shared/db/transaction-context.js';
import type { SegmentFields, SegmentRecord, SegmentRepository } from '../../ports/segments/segment-repository.js';
import { analyticsSegments } from '../analytics.schema.js';

@Injectable()
export class DrizzleSegmentRepository implements SegmentRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  list(): Promise<SegmentRecord[]> {
    return this.db.select().from(analyticsSegments).orderBy(asc(analyticsSegments.name), asc(analyticsSegments.id));
  }

  async create(fields: SegmentFields): Promise<SegmentRecord> {
    const [row] = await this.db.insert(analyticsSegments).values(fields).returning();
    return row!;
  }

  async update(id: number, fields: SegmentFields): Promise<SegmentRecord | null> {
    const [row] = await this.db.update(analyticsSegments).set({ ...fields, updatedAt: sql`now()` }).where(eq(analyticsSegments.id, id)).returning();
    return row ?? null;
  }

  async remove(id: number): Promise<boolean> {
    const rows = await this.db.delete(analyticsSegments).where(eq(analyticsSegments.id, id)).returning({ id: analyticsSegments.id });
    return rows.length > 0;
  }
}
