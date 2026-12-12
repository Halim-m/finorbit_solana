export interface StoredRefreshToken {
  id: number;
  userId: number;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  rotatedAt: Date | null;
  graceUsedAt: Date | null;
}

export interface RefreshTokenRepository {
  insert(token: { userId: number; tokenHash: string; familyId: string; expiresAt: Date }): Promise<void>;
  /** Locks the row so two concurrent rotations of one token are serialised. */
  findByHashForUpdate(tokenHash: string): Promise<StoredRefreshToken | null>;
  markRotated(id: number, at: Date): Promise<void>;
  markGraceUsed(id: number, at: Date): Promise<void>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
  deleteForUser(userId: number): Promise<void>;
  /** Signs the person out of every device: all their refresh tokens stop working. */
  revokeAllForUser(userId: number, at: Date): Promise<void>;
}

export const REFRESH_TOKEN_REPOSITORY = Symbol('RefreshTokenRepository');
