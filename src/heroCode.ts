// Encodes a hero into a short, URL-safe code so it can travel in a link,
// e.g. https://…/tavern-retro/?c=team-x#hero=eyJuIjoiQW5uYSJ9
// No server involved: the whole hero lives in the link.

export type Hero = {
  name: string;
  race?: string;
  class?: string;
  level?: string;
  weapon?: string;
  armour?: string;
  spell?: string;
};

export type Loot = { monsters: string[]; traps: string[]; treasures: string[] };
export type Player = { hero: Hero; loot: Loot };

const LOOT_SHORT: Record<keyof Loot, string> = { monsters: "m", traps: "t", treasures: "x" };

const SHORT: Record<keyof Hero, string> = {
  name: "n",
  race: "r",
  class: "c",
  level: "l",
  weapon: "w",
  armour: "a",
  spell: "s",
};

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function emptyLoot(): Loot {
  return { monsters: [], traps: [], treasures: [] };
}

export function encodeHero(h: Hero, loot?: Loot): string {
  const compact: Record<string, string | string[]> = {};
  for (const [key, short] of Object.entries(SHORT)) {
    const v = (h as Record<string, string | undefined>)[key];
    if (v && String(v).trim()) compact[short] = String(v).trim().slice(0, 120);
  }
  if (loot) {
    for (const [key, short] of Object.entries(LOOT_SHORT)) {
      const items = (loot[key as keyof Loot] ?? []).map((i) => i.trim().slice(0, 200)).filter(Boolean).slice(0, 5);
      if (items.length) compact[short] = items;
    }
  }
  return toBase64Url(JSON.stringify(compact));
}

export function decodePlayer(code: string): Player | null {
  try {
    const compact = JSON.parse(fromBase64Url(code.trim())) as Record<string, unknown>;
    const hero: Record<string, string> = {};
    for (const [key, short] of Object.entries(SHORT)) {
      if (typeof compact[short] === "string") hero[key] = (compact[short] as string).slice(0, 120);
    }
    if (!hero.name) return null;
    const loot = emptyLoot();
    for (const [key, short] of Object.entries(LOOT_SHORT)) {
      const v = compact[short];
      if (Array.isArray(v)) loot[key as keyof Loot] = v.filter((i) => typeof i === "string").map((i) => i.slice(0, 200)).slice(0, 5);
    }
    return { hero: hero as Hero, loot };
  } catch {
    return null;
  }
}

/** Finds every player code in a blob of pasted text (links, chat messages). */
export function extractPlayers(text: string): Player[] {
  const found: Player[] = [];
  const re = /hero=([A-Za-z0-9_-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const p = decodePlayer(m[1]);
    if (p) found.push(p);
  }
  return found;
}
