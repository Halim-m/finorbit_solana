export interface DatabaseProbe {
  isUp(): Promise<boolean>;
}

export const DATABASE_PROBE = Symbol('DatabaseProbe');
