/**
 * A player arriving from the game's old address. The page left there (apps/passage) put the saves in
 * the URL fragment. Only that page is listened to, only the game's own entries are read, and nothing
 * already on this address is replaced. The saves themselves are read like any save: by the engine.
 */
import { get, set } from 'idb-keyval';

const OLD = 'https://breach-game.github.io/';
const KEYS = /^(save:.+|career:done|news:seen|community:seen|local:bundles)$/;
const SETTINGS = 'breach.settings';

export interface Carried {
  settings: string | null;
  saves: Record<string, unknown>;
}

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export async function unpack(hash: string): Promise<Carried> {
  const [, kind, data] = /^#passage=([zj])\.([\w-]+)$/.exec(hash) ?? [];
  if (!data) throw new Error('unreadable fragment');
  const bytes = Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const text =
    kind === 'z'
      ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : new TextDecoder().decode(bytes);
  const content: unknown = JSON.parse(text);
  if (!record(content) || !record(content.saves)) throw new Error('unexpected content');
  return {
    settings: typeof content.settings === 'string' ? content.settings : null,
    saves: Object.fromEntries(
      Object.entries(content.saves).filter(([key, value]) => KEYS.test(key) && value !== null),
    ),
  };
}

export interface Place {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

/** Store what arrived. Returns how many saves were kept; the settings only come to a fresh browser. */
export async function receive(
  hash: string,
  referrer: string,
  place: Place,
  settings: Pick<Storage, 'getItem' | 'setItem'>,
): Promise<number> {
  if (!hash.startsWith('#passage=') || !referrer.startsWith(OLD)) return 0;
  const carried = await unpack(hash);
  if (carried.settings && settings.getItem(SETTINGS) === null) settings.setItem(SETTINGS, carried.settings);
  let kept = 0;
  for (const [key, value] of Object.entries(carried.saves)) {
    if ((await place.get(key)) !== undefined) continue;
    await place.set(key, value);
    kept++;
  }
  return kept;
}

/** Called before the game loads, so that neither the game nor the measure ever sees the fragment. */
export async function arrive(): Promise<void> {
  const { hash } = location;
  if (!hash.startsWith('#passage=')) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    await receive(hash, document.referrer, { get, set }, localStorage);
  } catch {
    // Unreadable, or storage refused: the player starts without it.
  }
}
