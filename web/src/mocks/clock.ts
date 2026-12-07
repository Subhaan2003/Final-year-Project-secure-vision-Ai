/**
 * Mock API clock. Tests move time forward (e.g. past a 15-minute lockout)
 * with `clock.advance()` instead of waiting.
 */
let offsetMs = 0;

export const clock = {
  now(): number {
    return Date.now() + offsetMs;
  },
  advance(ms: number): void {
    offsetMs += ms;
  },
  reset(): void {
    offsetMs = 0;
  },
};

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
