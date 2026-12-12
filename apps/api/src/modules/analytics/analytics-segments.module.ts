import { Global, Module } from '@nestjs/common';
import { CAMPAIGN_AUDIENCE, CampaignsModule } from '../campaigns/index.js';
import { IdentityModule } from '../identity/index.js';
import { LeaderboardsModule } from '../leaderboards/index.js';
import { ProfileModule } from '../profile/index.js';
import { TasksModule } from '../tasks/index.js';
import { AnalyticsDataModule } from './analytics-data.module.js';
import { Audiences } from './application/segments/audience.js';
import { LeaderboardsJob, ProfilesJob, TasksJob } from './application/segments/feed-jobs.js';
import { SavedSegments } from './application/segments/saved-segments.js';
import { Segments } from './application/segments/segments.js';
import { AudienceController, SegmentsController } from './http/segments/segments.controller.js';
import { DrizzleSegmentRepository } from './infrastructure/segments/drizzle-segment-repository.js';
import { SqlPeopleStore } from './infrastructure/segments/sql-people-store.js';
import { PEOPLE_STORE } from './ports/segments/people-store.js';
import { SEGMENT_REPOSITORY } from './ports/segments/segment-repository.js';

/**
 * Segment side of the analytics (owner: segments work): catalog and rule language (text, plain English by AI),
 * people query/group/explain, saved segments, campaign audiences, and the jobs that feed the app (profile summaries,
 * metric leaderboards, task checks).
 *
 * Campaigns and analytics need each other: the profile suggestions read the campaigns (this module imports
 * CampaignsModule), and a segment campaign's publish asks the segment engine who is in. The campaigns module declares
 * that need as its CAMPAIGN_AUDIENCE port; this module is global and exports only that token, so the campaigns module
 * receives the engine without importing the analytics, and no module imports the other back.
 */
@Global()
@Module({
  imports: [AnalyticsDataModule, IdentityModule, CampaignsModule, ProfileModule, LeaderboardsModule, TasksModule],
  controllers: [SegmentsController, AudienceController],
  providers: [
    Segments,
    SavedSegments,
    Audiences,
    ProfilesJob,
    LeaderboardsJob,
    TasksJob,
    { provide: PEOPLE_STORE, useClass: SqlPeopleStore },
    { provide: SEGMENT_REPOSITORY, useClass: DrizzleSegmentRepository },
    { provide: CAMPAIGN_AUDIENCE, useExisting: Audiences },
  ],
  exports: [CAMPAIGN_AUDIENCE],
})
export class AnalyticsSegmentsModule {}
