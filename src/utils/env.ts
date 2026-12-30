/* eslint-disable @typescript-eslint/no-explicit-any */
import type { QueueProgress } from '../types';

declare const unsafeWindow: (Window & typeof globalThis & Record<string, any>) | undefined;
declare const GM_xmlhttpRequest:
  | ((details: {
      method: 'GET' | 'POST';
      url: string;
      headers?: Record<string, string>;
      timeout?: number;
      onload?: (res: { status: number; responseText: string }) => void;
      onerror?: (err: unknown) => void;
      ontimeout?: () => void;
    }) => void)
  | undefined;

export function getPageWindow(): Window & typeof globalThis & Record<string, any> {
  try {
    if (typeof unsafeWindow !== 'undefined' && unsafeWindow) {
      return unsafeWindow;
    }
  } catch {
    // Ignore ReferenceError in bookmarklet or strict browser context.
  }
  return (typeof window !== 'undefined' ? window : globalThis) as Window &
    typeof globalThis &
    Record<string, any>;
}

export function injectStyles(id: string, css: string): HTMLStyleElement {
  const existing = document.getElementById(id) as HTMLStyleElement | null;
  if (existing) {
    existing.textContent = css;
    return existing;
  }
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
  return style;
}

export async function httpGetJson<T = unknown>(
  url: string,
  timeoutMs = 6000,
  extraHeaders?: Record<string, string>
): Promise<T | null> {
  try {
    if (typeof GM_xmlhttpRequest === 'function') {
      return await new Promise<T | null>((resolve) => {
        try {
          GM_xmlhttpRequest({
            method: 'GET',
            url,
            timeout: timeoutMs,
            headers: { Accept: 'application/json', ...(extraHeaders ?? {}) },
            onload: (res) => {
              if (res.status >= 200 && res.status < 300) {
                try {
                  resolve(JSON.parse(res.responseText) as T);
                } catch {
                  resolve(null);
                }
              } else {
                resolve(null);
              }
            },
            onerror: () => resolve(null),
            ontimeout: () => resolve(null),
          });
        } catch {
          resolve(null);
        }
      });
    }

    if (typeof fetch !== 'function') return null;
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : undefined;
    try {
      const safeHeaders: Record<string, string> = { Accept: 'application/json' };
      if (extraHeaders) {
        for (const [k, v] of Object.entries(extraHeaders)) {
          const low = k.toLowerCase();
          // Skip forbidden browser fetch headers (Origin/Referer/User-Agent)
          if (low === 'origin' || low === 'referer' || low === 'user-agent') continue;
          safeHeaders[k] = v;
        }
      }
      const res = await fetch(url, {
        method: 'GET',
        headers: safeHeaders,
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export interface ActionQueueOptions {
  minDelayMs?: number;
  maxDelayMs?: number;
  maxPerMinute?: number;
}

export interface QueuedTask<T = unknown> {
  label: string;
  run: () => Promise<T>;
}

const sleep = (ms: number) =>
  ms <= 0 ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms));

/**
 * Sequential anti-softban rate-limited queue.
 * Enforces randomized human-like spacing and a sliding 60-second ceiling.
 */
export class ActionQueue {
  private minDelayMs: number;
  private maxDelayMs: number;
  private maxPerMinute: number;
  private timestamps: number[] = [];
  private aborted = false;
  private running = false;

  constructor(options: ActionQueueOptions = {}) {
    this.minDelayMs = options.minDelayMs ?? 380;
    this.maxDelayMs = options.maxDelayMs ?? 760;
    this.maxPerMinute = options.maxPerMinute ?? 45;
  }

  public updateOptions(options: ActionQueueOptions): void {
    if (options.minDelayMs !== undefined) this.minDelayMs = Math.max(0, options.minDelayMs);
    if (options.maxDelayMs !== undefined)
      this.maxDelayMs = Math.max(this.minDelayMs, options.maxDelayMs);
    if (options.maxPerMinute !== undefined)
      this.maxPerMinute = Math.max(1, options.maxPerMinute);
  }

  public isRunning(): boolean {
    return this.running;
  }

  public abort(): void {
    this.aborted = true;
  }

  public async runBatch<T>(
    tasks: QueuedTask<T>[],
    onProgress?: (progress: QueueProgress) => void
  ): Promise<{ results: T[]; completed: number; aborted: boolean }> {
    this.aborted = false;
    this.running = true;
    const results: T[] = [];
    const total = tasks.length;

    try {
      for (let i = 0; i < total; i++) {
        if (this.aborted) {
          onProgress?.({
            done: i,
            total,
            currentLabel: '已取消執行',
            aborted: true,
          });
          return { results, completed: i, aborted: true };
        }

        const task = tasks[i];
        // Sliding 60s window throttle
        const now = Date.now();
        this.timestamps = this.timestamps.filter((t) => now - t < 60_000);
        if (this.timestamps.length >= this.maxPerMinute) {
          const oldest = this.timestamps[0];
          const waitMs = Math.max(0, 60_000 - (now - oldest) + 250);
          onProgress?.({
            done: i,
            total,
            currentLabel: `防 Softban 冷卻中 (${Math.ceil(waitMs / 1000)}s)...`,
            rateLimitedWaitMs: waitMs,
          });
          await sleep(waitMs);
          if (this.aborted) {
            return { results, completed: i, aborted: true };
          }
        }

        if (i > 0 && this.maxDelayMs > 0) {
          const delay =
            this.minDelayMs +
            Math.floor(Math.random() * Math.max(1, this.maxDelayMs - this.minDelayMs + 1));
          await sleep(delay);
          if (this.aborted) {
            return { results, completed: i, aborted: true };
          }
        }

        onProgress?.({ done: i, total, currentLabel: task.label });
        this.timestamps.push(Date.now());
        const res = await task.run();
        results.push(res);
      }

      onProgress?.({ done: total, total, currentLabel: '完成' });
      return { results, completed: total, aborted: false };
    } finally {
      this.running = false;
    }
  }
}

export function safeLocalStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function safeLocalStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Quota or sandbox restriction.
  }
}
