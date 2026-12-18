import { describe, expect, it } from 'vitest';
import { SIMULATION_CAPS, StartSimulationSchema } from '../../features/simulation/limits';
import { toSimulationConfig } from '../../features/simulation/simulation-config';

const VALID = {
  ratePerSecond: 20,
  durationSeconds: 30,
  players: 40,
  mix: { casual: 60, sharp: 20, bot: 20 },
  chaos: false,
};

describe('StartSimulationSchema (caps of the back office control)', () => {
  it('accepts a request inside the caps', () => {
    expect(StartSimulationSchema.safeParse(VALID).success).toBe(true);
  });

  it('accepts the caps themselves and rejects anything above them', () => {
    const atCaps = {
      ...VALID,
      ratePerSecond: SIMULATION_CAPS.ratePerSecond,
      durationSeconds: SIMULATION_CAPS.durationSeconds,
      players: SIMULATION_CAPS.players,
    };
    expect(StartSimulationSchema.safeParse(atCaps).success).toBe(true);
    expect(
      StartSimulationSchema.safeParse({
        ...VALID,
        ratePerSecond: SIMULATION_CAPS.ratePerSecond + 1,
      }).success,
    ).toBe(false);
    expect(
      StartSimulationSchema.safeParse({
        ...VALID,
        durationSeconds: SIMULATION_CAPS.durationSeconds + 1,
      }).success,
    ).toBe(false);
    expect(
      StartSimulationSchema.safeParse({ ...VALID, players: SIMULATION_CAPS.players + 1 }).success,
    ).toBe(false);
  });

  it('rejects zero, negative and fractional values', () => {
    for (const patch of [
      { ratePerSecond: 0 },
      { durationSeconds: 0 },
      { players: 0 },
      { ratePerSecond: -5 },
      { players: 2.5 },
    ]) {
      expect(StartSimulationSchema.safeParse({ ...VALID, ...patch }).success).toBe(false);
    }
  });

  it('rejects a mix with no weight, an unknown profile or a negative weight', () => {
    expect(StartSimulationSchema.safeParse({ ...VALID, mix: { casual: 0 } }).success).toBe(false);
    expect(StartSimulationSchema.safeParse({ ...VALID, mix: {} }).success).toBe(false);
    expect(StartSimulationSchema.safeParse({ ...VALID, mix: { whale: 5 } }).success).toBe(false);
    expect(StartSimulationSchema.safeParse({ ...VALID, mix: { casual: -1 } }).success).toBe(false);
  });

  it('rejects fields it does not know (no way to smuggle config such as a base url)', () => {
    expect(StartSimulationSchema.safeParse({ ...VALID, baseUrl: 'http://evil' }).success).toBe(
      false,
    );
  });
});

describe('toSimulationConfig', () => {
  it('maps the request to a steady-mode simulator config with the given seed', () => {
    const config = toSimulationConfig(StartSimulationSchema.parse(VALID), 99);
    expect(config.seed).toBe(99);
    expect(config.mode).toBe('steady');
    expect(config.ratePerSecond).toBe(20);
    expect(config.durationMs).toBe(30_000);
    expect(config.players).toBe(40);
    expect(config.mix).toEqual({ casual: 60, sharp: 20, bot: 20 });
    expect(config.chaos.duplicateRate).toBe(0);
  });

  it('turns chaos on only when asked', () => {
    const config = toSimulationConfig(StartSimulationSchema.parse({ ...VALID, chaos: true }), 1);
    expect(config.chaos.duplicateRate).toBeGreaterThan(0);
    expect(config.chaos.settleBeforeDebitRate).toBeGreaterThan(0);
  });
});
