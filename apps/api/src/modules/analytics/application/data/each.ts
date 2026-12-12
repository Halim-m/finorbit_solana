/** Runs `work` over `items` with at most `limit` at a time; stops taking new items once `stop()` says so. */
export async function eachLimit<T>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) {
      const index = next++;
      await work(items[index]!, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
