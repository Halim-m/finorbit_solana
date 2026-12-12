import { Inject, Injectable } from '@nestjs/common';
import { INSIGHTS_READER, type InsightsReader } from '../ports/insights-reader.js';

/** Read-only reporting over the product's data: the admin panel's pages, and the app accounts the analytics mirrors. */
@Injectable()
export class Insights {
  constructor(@Inject(INSIGHTS_READER) private readonly reader: InsightsReader) {}

  platform() { return this.reader.platform(); }
  campaign(id: number) { return this.reader.campaign(id); }
  users(query: string, page: number) { return this.reader.users(query, page); }
  walletOwners() { return this.reader.walletOwners(); }
  appAccounts() { return this.reader.appAccounts(); }
  setStatus(userId: number, status: 'active' | 'banned') { return this.reader.setStatus(userId, status); }
}
