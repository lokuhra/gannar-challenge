import { describe, expect, it } from 'vitest';
import {
  CATALOGUE_IDS,
  INSTANCE_MS,
  classifyDemoEvent,
  eventOffsetMinutes,
  instanceOf,
  instanceStart,
} from '../src';

// T47a (C1, H2): a demo match is played in instances of 90 minutes; the timeline of an instance is
// fresh, so what one instance reveals says nothing about the next.
describe('demo event instances', () => {
  it('an instance is 90 minutes and starts at a per-event offset', () => {
    expect(INSTANCE_MS).toBe(90 * 60_000);
    const id = 'LM-05';
    const at = new Date('2026-12-18T20:00:00Z');
    const n = instanceOf(id, at);
    const start = instanceStart(id, n);
    expect(start.getTime()).toBeLessThanOrEqual(at.getTime());
    expect(at.getTime() - start.getTime()).toBeLessThan(INSTANCE_MS);
    expect(instanceOf(id, new Date(start.getTime() - 1))).toBe(n - 1);
    expect(instanceOf(id, start)).toBe(n);
    expect((start.getTime() - eventOffsetMinutes(id) * 60_000) % INSTANCE_MS).toBe(0);
  });

  it('the offset is the sum of the character codes modulo 90 (the SQL twin uses the same rule)', () => {
    // L=76 M=77 -=45 0=48 5=53: 299 mod 90
    expect(eventOffsetMinutes('LM-05')).toBe(299 % 90);
  });

  it('classifies ids: catalogue, minted, invalid demo-namespace (any case), foreign', () => {
    expect(CATALOGUE_IDS).toHaveLength(24);
    expect(classifyDemoEvent('LM-01')).toBe('catalogue');
    expect(classifyDemoEvent('LM-24')).toBe('catalogue');
    expect(classifyDemoEvent('LM-25')).toBe('invalid');
    expect(classifyDemoEvent('LM-00')).toBe('invalid');
    expect(classifyDemoEvent('lm-05')).toBe('invalid');
    expect(classifyDemoEvent('LM-5')).toBe('invalid');
    expect(classifyDemoEvent('M-0123456789ab')).toBe('minted');
    expect(classifyDemoEvent('m-0123456789AB')).toBe('invalid');
    expect(classifyDemoEvent('M-guard-1')).toBe('invalid');
    expect(classifyDemoEvent('M-')).toBe('invalid');
    expect(classifyDemoEvent('SIM-E001')).toBe('foreign');
    expect(classifyDemoEvent('E-LT-1')).toBe('foreign');
  });
});
