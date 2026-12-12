/** Runs the work in one database transaction; repositories join it automatically. */
export interface Transactor {
  run<T>(work: () => Promise<T>): Promise<T>;
}

export const TRANSACTOR = Symbol('Transactor');
