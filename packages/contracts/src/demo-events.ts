/**
 * Demo events and their instances (T47a, D134). A match of the catalogue is played in instances of
 * 90 minutes: the timeline of each instance is drawn afresh, so what one instance reveals (its
 * settled outcomes) says nothing about the next one. The instance of an event at a moment is a
 * pure function of the event id and the clock; the database has the same function
 * (`demo_event_instance`) and a parity test pins the two together.
 */

/** One instance lasts one match: 90 minutes, minute 1 to 90. */
export const INSTANCE_MS = 90 * 60_000;

/**
 * The catalogue is a fixture schedule (T67, D146, D161): `CATALOGUE_SLOTS` slots, `LM-01` to
 * `LM-240`. Slot `n` plays one fixture every `FIXTURE_CYCLE_MS` (12 hours), kicking off `n` x 3
 * minutes after the anchor, so a kickoff comes every 3 minutes around the clock (10 matches in play
 * at once) and a team (fixed to one slot) plays once every 12 hours. Minted ids (`M-...`) keep
 * instances of 90 minutes.
 */
export const CATALOGUE_SLOTS = 240;
export const FIXTURE_CYCLE_MS = 12 * 3_600_000;
export const SLOT_STAGGER_MS = 3 * 60_000;
/** Monday 2026-01-05 00:00 UTC: the first cycle of slot 0 kicks off here. */
export const CATALOGUE_ANCHOR_MS = 1_767_571_200_000;

export const CATALOGUE_IDS: readonly string[] = Array.from(
  { length: CATALOGUE_SLOTS },
  (_, index) => `LM-${String(index + 1).padStart(2, '0')}`,
);

const CATALOGUE = new Set(CATALOGUE_IDS);
const SLOT_OF = new Map(CATALOGUE_IDS.map((id, slot) => [id, slot]));
const MINTED = /^M-[0-9a-f]{12}$/;
/** Anything that looks like a demo id, in any case: it is priced only when it is exactly valid. */
const DEMO_NAMESPACE = /^\s*l?m-/i;

export type DemoEventKind = 'catalogue' | 'minted' | 'invalid' | 'foreign';

/**
 * `catalogue`: LM-01..LM-240; `minted`: `M-` plus 12 lower-case hex digits (`GET /v1/demo/match`);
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

/** The slot (0-based) of a catalogue id, or -1 for any other id. */
export function catalogueSlot(eventId: string): number {
  return SLOT_OF.get(eventId) ?? -1;
}

/** Kickoff of the first fixture of a slot (cycle 0). */
function slotKickoffMs(slot: number): number {
  return CATALOGUE_ANCHOR_MS + slot * SLOT_STAGGER_MS;
}

/**
 * The instance number of the event at `at`. A catalogue fixture is one instance: it runs from
 * 6 hours before its kickoff to 6 hours after it (the pre-match window, the 30 minutes of play
 * and the finished match that is no longer offered). A minted match is played in instances of
 * 90 minutes from a per-event offset. The database has the same function (`demo_event_instance`).
 */
export function instanceOf(eventId: string, at: Date): number {
  const slot = catalogueSlot(eventId);
  if (slot >= 0) {
    return Math.floor((at.getTime() - slotKickoffMs(slot) + FIXTURE_CYCLE_MS / 2) / FIXTURE_CYCLE_MS);
  }
  return Math.floor((at.getTime() - eventOffsetMinutes(eventId) * 60_000) / INSTANCE_MS);
}

/** Kickoff of instance `instance` (for a minted match, the start of its 90 minutes). */
export function instanceStart(eventId: string, instance: number): Date {
  const slot = catalogueSlot(eventId);
  if (slot >= 0) return new Date(slotKickoffMs(slot) + instance * FIXTURE_CYCLE_MS);
  return new Date(instance * INSTANCE_MS + eventOffsetMinutes(eventId) * 60_000);
}
