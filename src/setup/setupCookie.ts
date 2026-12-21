// What the setup list remembers between page loads, the pure half: the cookie's name,
// its shape and the parser. No imports, so `node --test` runs setupCookie.test.ts without
// a bundler; setupStore.ts adds the document reads and writes.
//
// Moving between apps is a full page load on another origin, so what must follow the
// person sits in one cookie on the apex domain, like the theme (appearance.ts) and the AI
// panel (panel/panelCookie.ts). localStorage would be a separate copy per app.

export const SETUP_COOKIE = "trf-setup";

/**
 * Every item the list can hold, by position. A company's items, the done ones, the
 * skipped ones and the hand-ticked ones travel as bit masks over this table, so the
 * cookie stays a few dozen bytes however long the list is. Append only: a position that
 * changes meaning would turn one item's skip into another's.
 */
export const SETUP_KEYS = [
  "bank", "logo", "mailbox", "plan", "import", "emta", "bank-ledger", "statement",
  "bank-link", "einvoice", "people", "companies", "two-step", "app", "panel",
] as const;

/**
 * The masks are read with whole-number arithmetic, exact up to 2^53, and a company's
 * entry must stay a few dozen bytes: the table may hold this many keys and no more.
 */
export const SETUP_KEYS_MAX = 31;

/**
 * The companies the cookie keeps, newest first. An accounting firm sets up several at
 * once (the list itself asks it to add its clients' companies), so more than a handful:
 * sixteen entries of at most 38 bytes are about 620 bytes, well under a cookie's 4096.
 */
export const SETUP_COOKIE_COMPANIES = 16;

export interface SetupMarks {
  /** The list is open; it stays open from page to page and app to app until closed. */
  open: boolean;
  /** The person has been shown once where the list went when they closed it. */
  told: boolean;
  /** Nothing left: no chip, and nothing asked from the server again. */
  finished: boolean;
  /** The list's items at the last read, and which of them were done then. */
  items: string[];
  done: string[];
  /** Left out by the person. An item done anyway counts as done. */
  skipped: string[];
  /** Marked done by hand: the phone app and the browser panel, which leave no fact behind. */
  ticked: string[];
}

/** A company seen for the first time: the list opens by itself. */
export const NEW_MARKS: SetupMarks = { open: true, told: false, finished: false, items: [], done: [], skipped: [], ticked: [] };

/** The company's name in the cookie: the first eight letters and digits of its id. */
export function setupOrgKey(orgId: string): string {
  return orgId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
}

// Whole-number arithmetic, not bit operators: those work on 32 bits and would cut off what
// a newer release wrote above this release's table.
const KNOWN = 2 ** SETUP_KEYS.length;
const FLAGS_KNOWN = 8;

const number = (text: string | undefined): number => {
  const n = parseInt(text ?? "", 36);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
};

/** The part of a mask above what this release knows: a newer release's items, kept as they are. */
const above = (text: string | undefined, known: number): number => {
  const n = number(text);
  return n - (n % known);
};

const toMask = (keys: readonly string[], was: string | undefined): string => {
  let mask = 0;
  SETUP_KEYS.forEach((k, i) => { if (keys.includes(k)) mask += 2 ** i; });
  return (mask + above(was, KNOWN)).toString(36);
};

const fromMask = (text: string | undefined): string[] => {
  const mask = number(text);
  return SETUP_KEYS.filter((_, i) => Math.floor(mask / 2 ** i) % 2 === 1);
};

/** `was` is the company's entry as the cookie holds it: what this release cannot read in it stays. */
function encode(org: string, m: SetupMarks, was: string | undefined): string {
  const [, flagsWas, items, done, skipped, ticked, ...more] = (was ?? "").split(".");
  const flags = (m.open ? 1 : 0) + (m.told ? 2 : 0) + (m.finished ? 4 : 0) + above(flagsWas, FLAGS_KNOWN);
  return [org, flags.toString(36), toMask(m.items, items), toMask(m.done, done), toMask(m.skipped, skipped), toMask(m.ticked, ticked), ...more].join(".");
}

function decode(entry: string): [string, SetupMarks] | null {
  const [org, flagsText, items, done, skipped, ticked] = entry.split(".");
  const flags = parseInt(flagsText ?? "", 36);
  if (!org || !Number.isSafeInteger(flags) || flags < 0) return null;
  return [org, {
    open: flags % 2 === 1,
    told: Math.floor(flags / 2) % 2 === 1,
    finished: Math.floor(flags / 4) % 2 === 1,
    items: fromMask(items),
    done: fromMask(done),
    skipped: fromMask(skipped),
    ticked: fromMask(ticked),
  }];
}

/** The cookie's own value out of a cookie header; "" when it is not there. */
export function setupCookieValue(cookie: string): string {
  const m = cookie.match(new RegExp(`(?:^|; )${SETUP_COOKIE}=([^;]*)`));
  if (!m) return "";
  // Our own values need no escaping, but the cookie is the browser's to hold: a value
  // someone else wrote or damaged counts as none, it must not take the shell down.
  try { return decodeURIComponent(m[1]); } catch { return ""; }
}

/** Every company in the cookie's value, newest first. A broken entry is dropped. */
export function parseSetupValue(value: string): [string, SetupMarks][] {
  return value.split("~").map(decode).filter((e): e is [string, SetupMarks] => e !== null);
}

/** One company's marks; null when the cookie has never held it. */
export function readSetupMarks(cookie: string, orgId: string): SetupMarks | null {
  const org = setupOrgKey(orgId);
  if (!org) return null;
  return parseSetupValue(setupCookieValue(cookie)).find(([o]) => o === org)?.[1] ?? null;
}

/**
 * The cookie's value with this company's marks put first and the oldest ones dropped.
 * Other companies' entries go back exactly as they came: an app still on an older shell
 * must not rewrite, over its shorter table, what a newer one wrote. For the same reason
 * what this release cannot read in the company's own entry is kept.
 */
export function withSetupMarks(value: string, orgId: string, marks: SetupMarks): string {
  const org = setupOrgKey(orgId);
  if (!org) return value;
  const entries = value.split("~").filter((e) => decode(e) !== null);
  const own = entries.find((e) => e.split(".")[0] === org);
  const rest = entries.filter((e) => e.split(".")[0] !== org).slice(0, SETUP_COOKIE_COMPANIES - 1);
  return [encode(org, marks, own), ...rest].join("~");
}

/**
 * What the person did with the list may have happened in another tab or app since this
 * page last looked: open or closed, the notice shown, items skipped and hand-ticked are
 * the cookie's, the rest (what the last read here found) stays this page's.
 */
export function mergeSetupMarks(mine: SetupMarks, kept: SetupMarks | null): SetupMarks {
  return kept ? { ...mine, open: kept.open, told: kept.told, skipped: kept.skipped, ticked: kept.ticked } : mine;
}
