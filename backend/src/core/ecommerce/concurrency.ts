/**
 * A small concurrency pool that also enforces a minimum spacing between
 * task starts (basic rate-limiting to reduce risk of being blocked).
 */
export interface PoolOptions {
  concurrency: number;
  minIntervalMs?: number;
}

export class TaskPool {
  private active = 0;
  private queue: Array<() => void> = [];
  private lastStart = 0;
  constructor(private opts: PoolOptions) {}

  run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const tryStart = async () => {
        if (this.active >= this.opts.concurrency) {
          this.queue.push(tryStart);
          return;
        }
        const wait = Math.max(0, (this.lastStart + (this.opts.minIntervalMs || 0)) - Date.now());
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        this.lastStart = Date.now();
        this.active++;
        try {
          resolve(await task());
        } catch (err) {
          reject(err);
        } finally {
          this.active--;
          const next = this.queue.shift();
          if (next) next();
        }
      };
      tryStart();
    });
  }
}

export function jitter(baseMs: number, spreadMs = 400): number {
  return baseMs + Math.floor(Math.random() * spreadMs);
}
