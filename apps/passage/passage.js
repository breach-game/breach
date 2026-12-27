/**
 * The page left at the game's old address, https://breach-game.github.io/breach/. A browser ties saves
 * to an address, so this page reads them and carries them to the new one in the URL fragment, which is
 * never sent to a server. The game stores them with apps/game/src/passage.ts.
 * The player's API key is never read.
 */
const NEW = 'https://breach.insertnocoin.eu/';
const KEYS = /^(save:.+|career:done|news:seen|community:seen|local:bundles)$/;
/** Longest fragment tried. Every browser opens an address of this length. */
export const LIMIT = 1_000_000;
/** Dropped in this order when a player has too much to carry; the campaign and the seasons come last. */
const LEAST = [/^local:bundles$/, /^save:(community|local):/, /^save:replay:/];

/** The game's own entries in the database of idb-keyval. */
function database() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('keyval-store');
    open.onupgradeneeded = () => open.result.createObjectStore('keyval'); // never played here
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const found = {};
      const cursor = open.result.transaction('keyval').objectStore('keyval').openCursor();
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return resolve(found);
        if (typeof at.key === 'string' && KEYS.test(at.key)) found[at.key] = at.value;
        at.continue();
      };
    };
  });
}

/** `z.` compressed or `j.` plain, then base64url. */
export async function pack(content) {
  let bytes = new TextEncoder().encode(JSON.stringify(content));
  const zip = 'CompressionStream' in globalThis;
  if (zip) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  const base64 = btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  return `${zip ? 'z' : 'j'}.${base64}`;
}

/** The fragment to open the new address with, or nothing when there is nothing to carry. */
export async function fragment(saves, settings, limit = LIMIT) {
  const kept = { ...saves };
  for (const least of [null, ...LEAST]) {
    if (least) for (const key of Object.keys(kept)) if (least.test(key)) delete kept[key];
    if (!settings && Object.keys(kept).length === 0) return '';
    const packed = await pack({ settings, saves: kept });
    if (packed.length <= limit) return `#passage=${packed}`;
  }
  return '';
}

if (globalThis.location?.hostname === 'breach-game.github.io') {
  let hash = '';
  try {
    hash = await fragment(await database(), localStorage.getItem('breach.settings'));
  } catch {
    // Storage refused: the player simply arrives at the new address.
  }
  location.replace(NEW + hash);
}
