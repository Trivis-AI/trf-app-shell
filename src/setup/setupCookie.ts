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

/** The companies the cookie keeps: the newest few, as a person sets up one at a time. */
export const SETUP_COOKIE_COMPANIES = 4;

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

const toMask = (keys: readonly string[]): string => {
  let mask = 0;
  SETUP_KEYS.forEach((k, i) => { if (keys.includes(k)) mask |= 1 << i; });
  return mask.toString(36);
};

const fromMask = (text: string | undefined): string[] => {
  const mask = parseInt(text ?? "", 36);
  if (!Number.isFinite(mask) || mask < 0) return [];
  return SETUP_KEYS.filter((_, i) => (mask & (1 << i)) !== 0);
};

function encode(org: string, m: SetupMarks): string {
  const flags = (m.open ? 1 : 0) | (m.told ? 2 : 0) | (m.finished ? 4 : 0);
  return [org, flags.toString(36), toMask(m.items), toMask(m.done), toMask(m.skipped), toMask(m.ticked)].join(".");
}

function decode(entry: string): [string, SetupMarks] | null {
  const [org, flagsText, items, done, skipped, ticked] = entry.split(".");
  const flags = parseInt(flagsText ?? "", 36);
  if (!org || !Number.isFinite(flags)) return null;
  return [org, {
    open: (flags & 1) !== 0,
    told: (flags & 2) !== 0,
    finished: (flags & 4) !== 0,
    items: fromMask(items),
    done: fromMask(done),
    skipped: fromMask(skipped),
    ticked: fromMask(ticked),
  }];
}

/** The cookie's own value out of a cookie header; "" when it is not there. */
export function setupCookieValue(cookie: string): string {
  const m = cookie.match(new RegExp(`(?:^|; )${SETUP_COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "";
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

/** The cookie's value with this company's marks put first and the oldest ones dropped. */
export function withSetupMarks(value: string, orgId: string, marks: SetupMarks): string {
  const org = setupOrgKey(orgId);
  if (!org) return value;
  const rest = parseSetupValue(value).filter(([o]) => o !== org).slice(0, SETUP_COOKIE_COMPANIES - 1);
  return [encode(org, marks), ...rest.map(([o, m]) => encode(o, m))].join("~");
}
