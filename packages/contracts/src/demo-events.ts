/**
 * Demo events and their instances (T47a, D134). A match of the catalogue is played in instances of
 * 90 minutes: the timeline of each instance is drawn afresh, so what one instance reveals (its
 * settled outcomes) says nothing about the next one. The instance of an event at a moment is a
 * pure function of the event id and the clock; the database has the same function
 * (`demo_event_instance`) and a parity test pins the two together.
 */

/** One instance lasts one match: 90 minutes, minute 1 to 90. */
export const INSTANCE_MS = 90 * 60_000;

/** The seeded catalogue: `LM-01` to `LM-24`. */
export const CATALOGUE_IDS: readonly string[] = Array.from(
  { length: 24 },
  (_, index) => `LM-${String(index + 1).padStart(2, '0')}`,
);

const CATALOGUE = new Set(CATALOGUE_IDS);
const MINTED = /^M-[0-9a-f]{12}$/;
/** Anything that looks like a demo id, in any case: it is priced only when it is exactly valid. */
const DEMO_NAMESPACE = /^\s*l?m-/i;

export type DemoEventKind = 'catalogue' | 'minted' | 'invalid' | 'foreign';

/**
 * `catalogue`: LM-01..LM-24; `minted`: `M-` plus 12 lower-case hex digits (`GET /v1/demo/match`);
 * `invalid`: in the demo namespace (case-insensitive, so a different case cannot dodge the guard)
 * but not exactly valid; `foreign`: priced by someone else (simulator, provider, k6).
 */
export function classifyDemoEvent(eventId: string): DemoEventKind {
  if (CATALOGUE.has(eventId)) return 'catalogue';
  if (MINTED.test(eventId)) return 'minted';
  return DEMO_NAMESPACE.test(eventId) ? 'invalid' : 'foreign';
}

/** Minutes after the common grid at which the instances of this event start: sum of char codes mod 90. */
export function eventOffsetMinutes(eventId: string): number {
  let sum = 0;
  for (const char of eventId) sum += char.charCodeAt(0);
  return sum % 90;
}

/** The instance number of the event at `at`. */
export function instanceOf(eventId: string, at: Date): number {
  return Math.floor((at.getTime() - eventOffsetMinutes(eventId) * 60_000) / INSTANCE_MS);
}

/** Kickoff of instance `instance`. */
export function instanceStart(eventId: string, instance: number): Date {
  return new Date(instance * INSTANCE_MS + eventOffsetMinutes(eventId) * 60_000);
}
