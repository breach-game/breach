import { describe, expect, it } from 'vitest';
// @ts-expect-error: the page left at the old address is plain JavaScript.
import { fragment, LIMIT } from '../../passage/passage.js';
import { receive } from '../src/passage.ts';

const OLD = 'https://breach-game.github.io/';
const store = (data: Record<string, unknown> = {}) => {
  const all = new Map(Object.entries(data));
  return {
    all: () => Object.fromEntries(all),
    get: async (k: string) => all.get(k),
    set: async (k: string, v: unknown) => void all.set(k, v),
  };
};
const local = (data: Record<string, string> = {}) => {
  const all = new Map(Object.entries(data));
  return {
    all: () => Object.fromEntries(all),
    getItem: (k: string) => all.get(k) ?? null,
    setItem: (k: string, v: string) => void all.set(k, v),
  };
};
const saves = {
  'save:campaign': { log: [{ t: 'é' }] },
  'save:season:a@1.0.0': { log: [] },
  'career:done': ['x'],
};

describe('passage from the old address', () => {
  it('carries the saves and the settings', async () => {
    const place = store();
    const settings = local();
    expect(await receive(await fragment(saves, '{"locale":"fr"}'), OLD, place, settings)).toBe(3);
    expect(place.all()).toEqual(saves);
    expect(settings.all()).toEqual({ 'breach.settings': '{"locale":"fr"}' });
  });

  it('never replaces what is already here', async () => {
    const place = store({ 'save:campaign': 'here' });
    const settings = local({ 'breach.settings': 'here' });
    await receive(await fragment(saves, '{}'), OLD, place, settings);
    expect(place.all()['save:campaign']).toBe('here');
    expect(settings.all()).toEqual({ 'breach.settings': 'here' });
  });

  it('listens only to the old address, and only to the game’s own entries', async () => {
    const hash = await fragment({ ...saves, 'breach.byok': 'key', catalog: {} }, null);
    for (const from of ['', 'https://elsewhere.example/', 'https://breach-game.github.io.example/'])
      expect(await receive(hash, from, store(), local())).toBe(0);
    const place = store();
    await receive(hash, OLD, place, local());
    expect(place.all()).toEqual(saves);
  });

  it('keeps the campaign and the seasons when there is too much', async () => {
    const noise = Array.from({ length: 4000 }, (_, i) => `${i}-${(i * 7919) % 104729}`);
    const all = { ...saves, 'local:bundles': noise, 'save:replay:m@1.0.0': noise };
    const place = store();
    const hash = await fragment(all, null, 2000);
    expect(hash.length).toBeLessThan(2100);
    await receive(hash, OLD, place, local());
    expect(place.all()).toEqual(saves);
    expect(LIMIT).toBeGreaterThan(100_000);
  });

  it('brings nothing when there is nothing, and refuses a broken fragment', async () => {
    expect(await fragment({}, null)).toBe('');
    await expect(receive('#passage=z.abc', OLD, store(), local())).rejects.toThrow();
  });
});
