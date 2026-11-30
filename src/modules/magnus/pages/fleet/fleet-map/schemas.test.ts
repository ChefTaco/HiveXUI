import { describe, expect, it } from 'vitest';
import { topologyScanRequestSchema } from '@contracts/magnus/browser';
import { topologyScanBody } from './schemas';

describe('topology scan request', () => {
  it('sends a body the Magnus 4 contract accepts, with no probe timeout', () => {
    expect(topologyScanRequestSchema.parse(topologyScanBody)).toEqual({});
  });

  it('matches the Magnus 4 cap of 15000 ms on the probe timeout', () => {
    expect(topologyScanRequestSchema.safeParse({ probeTimeoutMs: 15_000 }).success).toBe(true);
    expect(topologyScanRequestSchema.safeParse({ probeTimeoutMs: 15_001 }).success).toBe(false);
  });
});
