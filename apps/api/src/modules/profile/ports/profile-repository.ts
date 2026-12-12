import type { ProfileSummary } from '@finscope/contracts';

export interface ProfileRepository {
  get(userId: number): Promise<ProfileSummary | null>;
  upsertMany(items: { userId: number; summary: ProfileSummary }[]): Promise<void>;
  deleteForUser(userId: number): Promise<void>;
}

export const PROFILE_REPOSITORY = Symbol('ProfileRepository');
