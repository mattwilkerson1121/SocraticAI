import { describe, expect, it } from 'vitest';
import { latestPageOffset } from './message-window';

describe('latestPageOffset', () => {
  it('keeps the first page when the transcript fits', () => {
    expect(latestPageOffset(0, 100)).toBe(0);
    expect(latestPageOffset(5, 100)).toBe(0);
    expect(latestPageOffset(100, 100)).toBe(0);
  });

  it('skips the opening turns once the transcript is longer than one page', () => {
    expect(latestPageOffset(101, 100)).toBe(1);
    expect(latestPageOffset(250, 100)).toBe(150);
  });

  it('does not page when the count or page size is unusable', () => {
    expect(latestPageOffset(Number.NaN, 100)).toBe(0);
    expect(latestPageOffset(10, 0)).toBe(0);
    expect(latestPageOffset(10, -1)).toBe(0);
  });
});
