import { describe, expect, it } from 'vitest';
import {
  CATALOGUE_ANCHOR_MS,
  CATALOGUE_IDS,
  FIXTURE_CYCLE_MS,
  INSTANCE_MS,
  SLOT_STAGGER_MS,
  classifyDemoEvent,
  eventOffsetMinutes,
  instanceOf,
  instanceStart,
} from '../src';

// T47a (C1, H2): a demo match is played in instances of 90 minutes; the timeline of an instance is
// fresh, so what one instance reveals says nothing about the next.
describe('demo event instances', () => {
  it('a minted event is played in instances of 90 minutes from a per-event offset', () => {
    expect(INSTANCE_MS).toBe(90 * 60_000);
    const id = 'M-0123456789ab';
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

  it('a catalogue fixture is one instance: 6 hours before its kickoff to 6 hours after (D161)', () => {
    expect(SLOT_STAGGER_MS).toBe(3 * 60_000);
    expect(FIXTURE_CYCLE_MS).toBe(12 * 3_600_000);
    expect(CATALOGUE_IDS.length * SLOT_STAGGER_MS).toBe(FIXTURE_CYCLE_MS);
    const id = 'LM-05'; // slot 4: kicks off 12 minutes after the anchor, every 12 hours
    const kickoff = instanceStart(id, 100);
    expect(kickoff.getTime()).toBe(CATALOGUE_ANCHOR_MS + 4 * SLOT_STAGGER_MS + 100 * FIXTURE_CYCLE_MS);
    const edge = kickoff.getTime() - FIXTURE_CYCLE_MS / 2;
    expect(instanceOf(id, new Date(edge - 1))).toBe(99);
    expect(instanceOf(id, new Date(edge))).toBe(100);
    expect(instanceOf(id, kickoff)).toBe(100);
    expect(instanceOf(id, new Date(edge + FIXTURE_CYCLE_MS - 1))).toBe(100);
    expect(instanceOf(id, new Date(edge + FIXTURE_CYCLE_MS))).toBe(101);
  });

  it('classifies ids: catalogue, minted, invalid demo-namespace (any case), foreign', () => {
    expect(CATALOGUE_IDS).toHaveLength(240);
    expect(classifyDemoEvent('LM-01')).toBe('catalogue');
    expect(classifyDemoEvent('LM-99')).toBe('catalogue');
    expect(classifyDemoEvent('LM-144')).toBe('catalogue');
    expect(classifyDemoEvent('LM-145')).toBe('catalogue');
    expect(classifyDemoEvent('LM-240')).toBe('catalogue');
    expect(classifyDemoEvent('LM-241')).toBe('invalid');
    expect(classifyDemoEvent('LM-099')).toBe('invalid');
    expect(classifyDemoEvent('LM-100 ')).toBe('invalid');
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
