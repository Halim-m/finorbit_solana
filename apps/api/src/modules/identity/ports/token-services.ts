export interface AccessTokenSigner {
  sign(userId: number): Promise<string>;
  /** Returns the user id, or throws DomainError('unauthenticated', 'invalid_token'). */
  verify(token: string): Promise<number>;
}

export interface RefreshTokenCodec {
  generate(): string;
  hash(raw: string): string;
}

export const ACCESS_TOKEN_SIGNER = Symbol('AccessTokenSigner');
export const REFRESH_TOKEN_CODEC = Symbol('RefreshTokenCodec');
