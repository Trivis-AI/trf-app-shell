// The setup list of a new company, the document half: what it knows (read from backlogin),
// what the person did with it (the apex cookie) and when it reads again. One store per
// page, module state like the shell's text and the live changes' own writes, so the chip
// in the top bar, the refresh on live changes and the login app's Overview all show the
// same thing without a provider between them. The pure parts are setupItems.ts (the
// list) and setupCookie.ts (the cookie), both node-tested.
//
// Who gets the list: an owner or admin of a company made in the last thirty days, until
// everything on it is done or skipped. Everyone else costs nothing: the company's age
// comes from the company list the shell reads anyway, and a finished company is
// remembered (the cookie for the newest sixteen, this origin's localStorage for all), so
// no request is made for them.
//
// When it reads: on arrival (everything), when the window gets the focus back (a step is
// often done in another tab or app; everything, at most every 10 s), and when the
// company's data changed (the live changes stream; the status alone, at most every 20 s).
// No timer, except while a company made a moment ago is still being prepared: then the
// status alone is asked until it is ready.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { cookieAttrs } from "../appearance";
import { shellText } from "../shellText";
import {
  NEW_MARKS, SETUP_COOKIE, mergeSetupMarks, readSetupMarks, setupCookieValue, withSetupMarks, type SetupMarks,
} from "./setupCookie";
import {
  buildSetupList, setupChangeDelay, setupImportInPlay, setupListIsFor, setupOutcome,
  type SetupAction, type SetupBooksState, type SetupFacts, type SetupItem, type SetupList, type SetupPlan, type SetupStatus,
} from "./setupItems";

// A company made a moment ago: its services are still preparing its database, and the
// status says "not ready". Asked again this often, quickly at first, then rarely, then
// not at all (coming back to the tab still asks).
const WAIT_QUICK_MS = 2_000;
const WAIT_SLOW_MS = 15_000;
const WAIT_QUICK_FOR_MS = 60_000;
const WAIT_GIVE_UP_MS = 5 * 60_000;
/** A company this young whose very first status read fails is taken to be still preparing. */
const WAIT_NEW_COMPANY_MS = 10 * 60_000;
/** Coming back to the window reads again at most this often. */
const FOCUS_MIN_MS = 10_000;
/** A notice beside the closed list goes away by itself. */
const NOTE_MS = 9_000;

/** A notice beside the closed list, by item key: the texts are made while rendering. */
type Note = { kind: "where" } | { kind: "next"; done: string; next: string | null };

interface Company {
  slug: string;
  orgId: string;
  country: string;
}

interface State {
  /** The company on screen, while the list is for it and for this person. */
  company: Company | null;
  facts: SetupFacts | null;
  /**
   * Every fact the list is built from has been read, the status in the last round and
   * the others then or earlier on this page. Only such a list may be remembered as
   * finished or compared with the next one (setupOutcome).
   */
  whole: boolean;
  marks: SetupMarks;
  note: Note | null;
  /** The item the person unfolded; undefined follows the next one. */
  picked: string | null | undefined;
  /**
   * On a phone the person has opened the list on this page. Not a mark: there the list
   * covers nearly the whole screen, so it never opens by itself, not on arrival and not
   * on the next page (Jaak, 2026-12-21).
   */
  phoneOpen: boolean;
}

const OFF: State = { company: null, facts: null, whole: false, marks: NEW_MARKS, note: null, picked: undefined, phoneOpen: false };

/**
 * The desktop top bar is drawn from this width and the mobile bar below it: Tailwind's
 * `md`, which is 48rem, the same query the two bars' own `md:` classes compile to. In
 * pixels the chip and its bar would part ways for a person with a larger default font.
 */
export const SETUP_DESKTOP_QUERY = "(min-width: 48rem)";
const onPhone = () => typeof window !== "undefined" && !window.matchMedia(SETUP_DESKTOP_QUERY).matches;
/** The list is open on this screen: by the mark, or on a phone by the person's own press. */
const listOpen = () => (onPhone() ? state.phoneOpen : state.marks.open);

let state: State = OFF;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const snapshot = () => state;
function set(next: Partial<State>): void {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
}

// ---- What the shell tells the store ----

interface Config {
  token: string;
  apiBase: string;
  appId: string;
  appUrl: (app: string) => string;
  navigate: (path: string) => void;
}
let config: Config | null = null;

/**
 * The person's companies by slug, as "<id> <made at>": from the company list the shell
 * reads anyway. One text per company so the hook below can compare it.
 */
const companyAges = new Map<string, string>();
let agesKnown = false;
const ageListeners = new Set<() => void>();

/** The shell's company list arrived (AppShellLayout, refreshOrgs). */
export function rememberSetupCompanies(orgs: readonly { id?: string; slug?: string; createdAt?: string }[]): void {
  companyAges.clear();
  for (const o of orgs) if (o.id && o.slug && o.createdAt) companyAges.set(o.slug, `${o.id} ${o.createdAt}`);
  agesKnown = true;
  ageListeners.forEach((fn) => fn());
}

// ---- The cookie and the finished mark ----

const doneKey = (orgId: string) => `trf-setup-done:${orgId}`;

function isFinished(orgId: string): boolean {
  if (readSetupMarks(document.cookie, orgId)?.finished) return true;
  try { return localStorage.getItem(doneKey(orgId)) === "1"; } catch { return false; }
}

/**
 * Whether this browser has seen the company's setup list through: everything done or
 * skipped, on this page, before it, or in another app. `useSetupList` answers null from
 * that moment on, as it does for a company that never had the list, so a page that comes
 * after the list (the login app's question about a plan) asks this.
 */
export function useSetupFinished(orgId: string): boolean {
  const read = () => !!orgId && isFinished(orgId);
  return useSyncExternalStore(subscribe, read, () => false);
}

function writeMarks(orgId: string, marks: SetupMarks): void {
  document.cookie = `${SETUP_COOKIE}=${withSetupMarks(setupCookieValue(document.cookie), orgId, marks)}${cookieAttrs()}`;
  if (marks.finished) {
    try { localStorage.setItem(doneKey(orgId), "1"); } catch { /* the cookie still says so */ }
  }
}

/**
 * This page's marks brought up to what the cookie says the person did since: in another
 * tab or app they may have closed the list or skipped an item. Costs no request.
 */
function keptMarks(company: Company): SetupMarks {
  return mergeSetupMarks(state.marks, readSetupMarks(document.cookie, company.orgId));
}

/**
 * Change the company's marks: in the store and in the cookie. The change is made to the
 * cookie's marks, not to this page's copy, or a skip made in another tab a moment ago
 * would be written over.
 */
function mark(change: (now: SetupMarks) => Partial<SetupMarks>, rest: Partial<State> = {}): void {
  const company = state.company;
  if (!company) return;
  const now = keptMarks(company);
  const marks = { ...now, ...change(now) };
  writeMarks(company.orgId, marks);
  set({ ...rest, marks });
}

// ---- Reading the facts ----

const english = (_key: string, fallback: string) => fallback;

/** The list for deciding (what is done, what is next); its texts are not shown. */
function plainList(facts: SetupFacts, company: Company, marks: SetupMarks): SetupList {
  return buildSetupList({ facts, slug: company.slug, country: company.country, skipped: marks.skipped, ticked: marks.ticked, t: english });
}

async function get<T>(path: string): Promise<T | null> {
  const c = config;
  if (!c) return null;
  try {
    // backlogin takes the org token in a `Bearer` header, as the billing dashboard does.
    const r = await fetch(`${c.apiBase}/v1${path}`, { credentials: "include", headers: { Bearer: c.token } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

let noteTimer = 0;
function showNote(note: Note | null): void {
  window.clearTimeout(noteTimer);
  if (note) noteTimer = window.setTimeout(() => set({ note: null }), NOTE_MS);
  set({ note });
}

let readAt = 0;
/** The read under way, and the company it is for. */
let reading: { orgId: string; done: Promise<void> } | null = null;
let waitTimer = 0;
let waitSince = 0;
/** The first change in the company's data that no read has covered yet. */
let changeSince = 0;
/** Which of the facts beside the status have been read on this page, for this company. */
let got = { plan: false, profile: false, books: false, files: false };
/** Counts the times the list was started or stopped: an answer from before the last one is dropped. */
let round = 0;

function forget(): void {
  window.clearTimeout(waitTimer);
  window.clearTimeout(changeTimer);
  window.clearTimeout(noteTimer);
  waitSince = 0;
  changeSince = 0;
  got = { plan: false, profile: false, books: false, files: false };
  // A read under way belongs to the list as it was: the next one starts over, and must
  // not be handed that read's answer (it would lack what `got` just forgot).
  round += 1;
  reading = null;
}

/** Ask again soon while the company is being prepared: quickly at first, then rarely, then not at all. */
function waitAndAsk(): void {
  window.clearTimeout(waitTimer);
  if (!waitSince) waitSince = Date.now();
  const waited = Date.now() - waitSince;
  if (waited <= WAIT_GIVE_UP_MS) waitTimer = window.setTimeout(() => void read("wait"), waited < WAIT_QUICK_FOR_MS ? WAIT_QUICK_MS : WAIT_SLOW_MS);
}

type Imports = { items?: { state?: SetupBooksState; dry_run?: boolean }[] };
type Files = { source?: string; page?: unknown };

/**
 * Read the facts and settle what follows from them. A failed read of one fact keeps the
 * answer before it.
 *
 * What is asked depends on why: while the company is being prepared the status alone,
 * until it says ready (four more requests every two seconds would be asked for nothing);
 * after a change in the company's data the status alone too, plus the import's two reads
 * while an import is in play, because a save on a page moves the status and nothing else;
 * on arrival and on coming back to the window everything.
 */
function read(why: "arrival" | "focus" | "change" | "wait" = "arrival"): Promise<void> {
  const company = state.company;
  if (!company) return Promise.resolve();
  // One read at a time for a company; a read for the company before this one is left to
  // finish by itself (its answer is dropped) and does not hold this one up.
  if (reading?.orgId === company.orgId) return reading.done;
  const mine = round;
  readAt = Date.now();
  changeSince = 0;
  const before = state.facts;
  const preparing = waitSince > 0;
  const lean = why === "change";
  const others = () => {
    const imports = !lean || !got.books || !got.files || (!!before && setupImportInPlay(before));
    return Promise.all([
      !lean || !got.plan ? get<SetupPlan>("/billing/plan") : null,
      // How the person signs in does not change while the page is open.
      got.profile ? null : get<{ authProvider?: string }>("/account/profile"),
      imports ? get<Imports>("/setup/import") : null,
      imports ? get<Files>("/setup/import-state") : null,
    ]);
  };
  const done = (async () => {
    let status: SetupStatus | null;
    let rest: Awaited<ReturnType<typeof others>> = [null, null, null, null];
    if (preparing) {
      status = await get<SetupStatus>("/setup/status");
      if (status?.ready && mine === round) rest = await others();
    } else {
      [status, rest] = await Promise.all([get<SetupStatus>("/setup/status"), others()]);
    }
    const [plan, profile, imports, files] = rest;
    // The person moved to another company meanwhile, or the list was started over: this
    // answer is not for what is on screen.
    const now = state.company;
    if (mine !== round || !now || now.orgId !== company.orgId) return;
    if (!status) {
      // No answer. While the company is being prepared that is to be expected, and the
      // asking must go on, or the list would not appear until the person left the tab and
      // came back (Iris, 2026-12-21). The same for a company made minutes ago whose very
      // first read fails.
      const made = Date.parse((companyAges.get(now.slug) ?? "").split(" ")[1] ?? "");
      if (preparing || (!before && Date.now() - made < WAIT_NEW_COMPANY_MS)) waitAndAsk();
      return;
    }
    if (plan) got.plan = true;
    if (profile) got.profile = true;
    if (imports) got.books = true;
    if (files) got.files = true;
    const first = imports?.items?.[0];
    const page = files?.page;
    const facts: SetupFacts = {
      status,
      plan: plan ?? before?.plan ?? null,
      authProvider: profile ? profile.authProvider || "email" : before?.authProvider,
      books: imports ? (first?.state && !first.dry_run ? first.state : null) : before?.books ?? null,
      files: files
        ? { source: files.source ?? "", page: page && typeof page === "object" && !Array.isArray(page) ? (page as Record<string, unknown>) : {} }
        : before?.files ?? null,
    };
    settle(now, facts, status.ready && got.plan && got.profile && got.books && got.files);
  })().finally(() => { if (reading?.done === done) reading = null; });
  reading = { orgId: company.orgId, done };
  return done;
}

/** `whole`: see State. */
function settle(company: Company, facts: SetupFacts, whole: boolean): void {
  // Another tab or app may have closed the list or skipped an item since: the cookie knows.
  const kept = readSetupMarks(document.cookie, company.orgId);
  let marks = mergeSetupMarks(state.marks, kept);

  window.clearTimeout(waitTimer);
  if (!facts.status.ready) {
    // Being prepared: nothing to list yet. Ask again soon, so the list appears without
    // the person leaving the tab and coming back (Iris, 2026-12-21).
    waitAndAsk();
    set({ facts, whole: false, marks });
    return;
  }
  waitSince = 0;
  // backlogin's own date decides: an older company has had its setup.
  if (!setupListIsFor(facts.status.company_created_at, Date.now())) {
    set(OFF);
    return;
  }

  const list = plainList(facts, company, marks);
  // What got done since the last whole read: in this page, or before it in another app
  // (the cookie keeps the done items of the last whole read; its items are empty until
  // there has been one). A company seen for the first time has no read before, and
  // nothing to announce.
  const before = state.whole && state.facts?.status.ready
    ? plainList(state.facts, company, marks).all.filter((i) => i.done).map((i) => i.key)
    : kept && kept.items.length > 0 ? kept.done : null;
  const out = setupOutcome(list, whole, before);

  if (out.record) marks = { ...marks, items: list.all.map((i) => i.key), done: list.all.filter((i) => i.done).map((i) => i.key) };
  marks = { ...marks, finished: out.finished };
  writeMarks(company.orgId, marks);
  if (out.finished) {
    forget();
    set(OFF);
    return;
  }
  set({ facts, whole, marks, ...(out.newlyDone.length > 0 ? { picked: undefined } : {}) });
  // With the list closed the next step is offered beside the chip that reopens it.
  if (out.newlyDone.length > 0 && !(onPhone() ? state.phoneOpen : marks.open)) showNote({ kind: "next", done: out.newlyDone[out.newlyDone.length - 1].key, next: list.next?.key ?? null });
}

/** The facts as they are, settled again: the person's marks changed, here or in the cookie. */
function resettle(): void {
  if (state.company && state.facts) settle(state.company, state.facts, state.whole);
}

function readOnFocus(): void {
  if (document.visibilityState !== "visible") return;
  const company = state.company;
  if (!company) return;
  if (Date.now() - readAt >= FOCUS_MIN_MS) {
    void read("focus");
    return;
  }
  // Too soon to ask the server again, but the cookie costs nothing: what the person did
  // in the tab they came from (closed the list, skipped an item) shows here at once.
  const kept = keptMarks(company);
  const m = state.marks;
  const same = kept.open === m.open && kept.told === m.told && kept.skipped.join() === m.skipped.join() && kept.ticked.join() === m.ticked.join();
  if (same) return;
  set({ marks: kept });
  if (state.facts?.status.ready) resettle();
}

let changeTimer = 0;
/** The company's data changed (the live changes stream): read again, once things have settled. */
export function setupDataChanged(): void {
  if (!state.company) return;
  const now = Date.now();
  if (!changeSince) changeSince = now;
  window.clearTimeout(changeTimer);
  changeTimer = window.setTimeout(() => void read("change"), setupChangeDelay(now, readAt, changeSince));
}

// ---- The shell's side ----

function tokenClaim(token: string | null | undefined): { orgId: string; role: string; country: string } {
  try {
    const base64 = (token ?? "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const o = (JSON.parse(atob(base64)) as { o?: { i?: string; r?: string; c?: string } }).o;
    return { orgId: o?.i ?? "", role: o?.r ?? "", country: o?.c ?? "" };
  } catch {
    return { orgId: "", role: "", country: "" };
  }
}

export interface SetupControllerOptions {
  /** The org token of the company on screen; null until it is minted. */
  token: string | null;
  slug: string | undefined;
  /** backlogin's CORS-enabled base (https://login-api.<apex>), without /v1. */
  apiBase: string;
  appId: string;
  /** Another app's base URL, by app id ("settings"). */
  appUrl: (app: string) => string;
  /** A route of this app, through its router. */
  navigate: (path: string) => void;
}

/**
 * Drives the store for the company on screen. AppShellLayout calls it once; everything
 * else reads the store through `useSetupList`.
 */
export function useSetupController({ token, slug, apiBase, appId, appUrl, navigate }: SetupControllerOptions): void {
  const { orgId, role, country } = useMemo(() => tokenClaim(token), [token]);
  // The token renews by itself; the newest one is used at the next read.
  if (token) config = { token, apiBase, appId, appUrl, navigate };

  // The company list arrives after the first render; decide again when it does.
  const known = useSyncExternalStore(
    (fn) => { ageListeners.add(fn); return () => { ageListeners.delete(fn); }; },
    () => (agesKnown && slug ? companyAges.get(slug) ?? "" : null),
    () => null,
  );
  const [listId, createdAt = ""] = (known ?? "").split(" ");

  // Owners and admins only: the items are company settings.
  const allowed = role === "owner" || role === "admin";
  // The token is the company's on screen. After a switch of company the old one's token
  // stays for a render: its role would be judged against the new company's age, and a
  // round of requests would go out in the old company's name.
  const own = !!orgId && listId.toLowerCase() === orgId.toLowerCase();
  const on = own && !!slug && allowed && setupListIsFor(createdAt || undefined, Date.now());

  useEffect(() => {
    if (!on || !slug || isFinished(orgId)) return;
    forget();
    state = { ...OFF, company: { slug, orgId, country }, marks: readSetupMarks(document.cookie, orgId) ?? NEW_MARKS };
    listeners.forEach((fn) => fn());
    void read();
    window.addEventListener("focus", readOnFocus);
    document.addEventListener("visibilitychange", readOnFocus);
    return () => {
      window.removeEventListener("focus", readOnFocus);
      document.removeEventListener("visibilitychange", readOnFocus);
      forget();
      set(OFF);
    };
  }, [on, slug, orgId, country]);
}

// ---- What pages and the chip read ----

export interface SetupListState {
  /** The company was made a moment ago and is still being prepared: no list yet. */
  preparing: boolean;
  /** Null while preparing. Its texts are in the person's language. */
  list: SetupList | null;
  /**
   * The list is open. It stays open from page to page until the person closes it. On a
   * phone it is open only once the person has opened it on this page.
   */
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Closes the list; the first time, a notice shows once where it went. */
  close: () => void;
  /** The item that is unfolded: the next one, unless the person unfolded another. */
  openItem: string | null;
  setOpenItem: (key: string | null) => void;
  skip: (key: string) => void;
  /** The person marks a `manual` item done, or undoes that. */
  tick: (key: string, on: boolean) => void;
  /** A notice for beside the closed list: where it went, or what got done and what is next. */
  note: { kind: "where" } | { kind: "next"; done: SetupItem; next: SetupItem | null } | null;
  dismissNote: () => void;
  /** An action's address: a path in this app, a full URL in another app or outside Trivis. */
  href: (action: SetupAction) => string;
  /** The action leads to a page of the app on screen: go through `go`, not a page load. */
  here: (action: SetupAction) => boolean;
  go: (action: SetupAction) => void;
}

export interface UseSetupListOptions {
  /** The host draws the phone app's code beside its item, so the text may point at it. */
  phoneCode?: boolean;
  /** The language the texts are in, for a plan's own name. */
  lang?: string;
}

/**
 * The setup list of the company on screen, or null when there is none to show: the
 * company is not new, the person is not its owner or admin, or nothing is left. Call it
 * inside the shell (a page, or the shell's own chrome).
 */
export function useSetupList({ phoneCode = false, lang }: UseSetupListOptions = {}): SetupListState | null {
  const st = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { company, facts, marks } = st;
  if (!company || !facts) return null;

  const ready = facts.status.ready;
  // Built while rendering, so the texts follow the language.
  const list = ready
    ? buildSetupList({
        facts, slug: company.slug, country: company.country, skipped: marks.skipped, ticked: marks.ticked,
        lang, phoneCode, edge: typeof navigator !== "undefined" && /\bEdg\//.test(navigator.userAgent), t: shellText,
      })
    : null;
  if (list?.finished) return null;
  const byKey = (key: string | null) => list?.all.find((i) => i.key === key) ?? null;
  const noteDone = st.note?.kind === "next" ? byKey(st.note.done) : null;

  const here = (a: SetupAction) => !!a.path && sameApp(a.app, config?.appId);
  return {
    preparing: !ready,
    list,
    open: (onPhone() ? st.phoneOpen : marks.open) && !!list,
    setOpen: (open) => {
      if (!open) return closeList();
      window.clearTimeout(noteTimer);
      // On a phone the mark stays as it is: a wider screen of the same browser goes by it.
      if (onPhone()) set({ phoneOpen: true, note: null });
      else mark(() => ({ open: true }), { note: null });
    },
    close: closeList,
    openItem: st.picked === undefined ? list?.next?.key ?? null : st.picked,
    setOpenItem: (key) => set({ picked: key }),
    skip: (key) => {
      mark((now) => ({ skipped: now.skipped.includes(key) ? now.skipped : [...now.skipped, key] }), { picked: undefined });
      resettle();
    },
    tick: (key, on) => {
      mark((now) => ({ ticked: [...now.ticked.filter((k) => k !== key), ...(on ? [key] : [])] }), { picked: undefined });
      resettle();
    },
    note: st.note?.kind === "where"
      ? st.note
      : st.note && noteDone ? { kind: "next", done: noteDone, next: byKey(st.note.next) } : null,
    dismissNote: () => showNote(null),
    href: (a) => (a.path ? (here(a) ? a.path : `${config?.appUrl(a.app ?? "").replace(/\/$/, "") ?? ""}${a.path}`) : a.href ?? ""),
    here,
    go: (a) => {
      if (!here(a) || !a.path) return;
      // On a phone the list would cover the page the person asked for.
      if (onPhone()) closeList();
      config?.navigate(a.path);
    },
  };
}

// The login app calls itself "portal" when it mounts the shell; the list's actions name it "login".
const appName = (id: string | undefined) => (id === "portal" ? "login" : id);
const sameApp = (a: string | undefined, b: string | undefined) => !!a && appName(a) === appName(b);

function closeList(): void {
  if (!state.company || !listOpen()) return;
  // The first time, say once where the list went.
  let first = false;
  if (onPhone()) mark((now) => { first = !now.told; return { told: true }; }, { phoneOpen: false });
  else mark((now) => { first = !now.told; return { open: false, told: true }; });
  if (first) showNote({ kind: "where" });
}

/**
 * What the login app's Overview kept in its own localStorage before the list moved here:
 * taken over once, so nobody's skipped items come back. A list the person had folded
 * stays closed, without the notice about where it went. Answers whether they were taken:
 * false while the list is not up for that company, and the caller keeps its copy.
 */
export function adoptSetupMarks(orgId: string, old: { skipped?: string[]; ticked?: string[]; folded?: boolean }): boolean {
  const company = state.company;
  if (!company || company.orgId !== orgId) return false;
  const add = (now: string[], more: string[] | undefined) => [...now, ...(more ?? []).filter((k) => !now.includes(k))];
  mark((now) => ({
    skipped: add(now.skipped, old.skipped),
    ticked: add(now.ticked, old.ticked),
    ...(old.folded ? { open: false, told: true } : {}),
  }));
  resettle();
  return true;
}
