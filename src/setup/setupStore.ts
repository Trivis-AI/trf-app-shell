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
// remembered (the cookie for the newest few, this origin's localStorage for all), so no
// request is made for them.
//
// When it reads: on arrival, when the window gets the focus back (a step is often done in
// another tab or app), and when the company's data changed (the live changes stream).
// No timer, except while a company made a moment ago is still being prepared.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { cookieAttrs } from "../appearance";
import { shellText } from "../shellText";
import {
  NEW_MARKS, SETUP_COOKIE, readSetupMarks, setupCookieValue, withSetupMarks, type SetupMarks,
} from "./setupCookie";
import {
  buildSetupList, setupListIsFor, setupProgress,
  type SetupAction, type SetupBooksState, type SetupFacts, type SetupItem, type SetupList, type SetupPlan, type SetupStatus,
} from "./setupItems";

// A company made a moment ago: its services are still preparing its database, and the
// status says "not ready". Asked again this often, quickly at first, then rarely, then
// not at all (coming back to the tab still asks).
const WAIT_QUICK_MS = 2_000;
const WAIT_SLOW_MS = 15_000;
const WAIT_QUICK_FOR_MS = 60_000;
const WAIT_GIVE_UP_MS = 5 * 60_000;
/** Coming back to the window reads again at most this often. */
const FOCUS_MIN_MS = 10_000;
/** A change in the company's data reads again after this pause, and at most this often. */
const CHANGE_PAUSE_MS = 1_500;
const CHANGE_MIN_MS = 5_000;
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
  marks: SetupMarks;
  note: Note | null;
  /** The item the person unfolded; undefined follows the next one. */
  picked: string | null | undefined;
}

const OFF: State = { company: null, facts: null, marks: NEW_MARKS, note: null, picked: undefined };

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

/** When each of the person's companies was made, by slug: from the company list the shell reads anyway. */
const companyAges = new Map<string, string>();
let agesKnown = false;
const ageListeners = new Set<() => void>();

/** The shell's company list arrived (AppShellLayout, refreshOrgs). */
export function rememberSetupCompanies(orgs: readonly { slug?: string; createdAt?: string }[]): void {
  companyAges.clear();
  for (const o of orgs) if (o.slug && o.createdAt) companyAges.set(o.slug, o.createdAt);
  agesKnown = true;
  ageListeners.forEach((fn) => fn());
}

// ---- The cookie and the finished mark ----

const doneKey = (orgId: string) => `trf-setup-done:${orgId}`;

function isFinished(orgId: string): boolean {
  if (readSetupMarks(document.cookie, orgId)?.finished) return true;
  try { return localStorage.getItem(doneKey(orgId)) === "1"; } catch { return false; }
}

function writeMarks(orgId: string, marks: SetupMarks): void {
  document.cookie = `${SETUP_COOKIE}=${withSetupMarks(setupCookieValue(document.cookie), orgId, marks)}${cookieAttrs()}`;
  if (marks.finished) {
    try { localStorage.setItem(doneKey(orgId), "1"); } catch { /* the cookie still says so */ }
  }
}

/** Change the company's marks: in the store and in the cookie. */
function mark(change: Partial<SetupMarks>, rest: Partial<State> = {}): void {
  const company = state.company;
  if (!company) return;
  const marks = { ...state.marks, ...change };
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

/** Read the facts and settle what follows from them. A failed status read keeps the answer before it. */
function read(): Promise<void> {
  const company = state.company;
  if (!company) return Promise.resolve();
  // One read at a time for a company; a read for the company before this one is left to
  // finish by itself (its answer is dropped) and does not hold this one up.
  if (reading?.orgId === company.orgId) return reading.done;
  readAt = Date.now();
  const before = state.facts;
  const done = (async () => {
    const [status, plan, profile, imports, files] = await Promise.all([
      get<SetupStatus>("/setup/status"),
      get<SetupPlan>("/billing/plan"),
      // How the person signs in does not change while the page is open.
      before?.authProvider ? Promise.resolve({ authProvider: before.authProvider }) : get<{ authProvider?: string }>("/account/profile"),
      get<{ items?: { state?: SetupBooksState; dry_run?: boolean }[] }>("/setup/import"),
      get<{ source?: string; page?: unknown }>("/setup/import-state"),
    ]);
    // The person moved to another company meanwhile: this answer is not theirs.
    const now = state.company;
    if (!now || now.orgId !== company.orgId || !status) return;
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
    settle(now, facts);
  })().finally(() => { if (reading?.done === done) reading = null; });
  reading = { orgId: company.orgId, done };
  return done;
}

function settle(company: Company, facts: SetupFacts): void {
  // Another tab or app may have closed the list or skipped an item since: the cookie knows.
  const kept = readSetupMarks(document.cookie, company.orgId);
  let marks: SetupMarks = kept ? { ...state.marks, open: kept.open, told: kept.told, skipped: kept.skipped, ticked: kept.ticked } : state.marks;

  window.clearTimeout(waitTimer);
  if (!facts.status.ready) {
    // Being prepared: nothing to list yet. Ask again soon, so the list appears without
    // the person leaving the tab and coming back (Iris, 2026-12-21).
    if (!waitSince) waitSince = Date.now();
    const waited = Date.now() - waitSince;
    if (waited <= WAIT_GIVE_UP_MS) waitTimer = window.setTimeout(() => void read(), waited < WAIT_QUICK_FOR_MS ? WAIT_QUICK_MS : WAIT_SLOW_MS);
    set({ facts, marks });
    return;
  }
  waitSince = 0;
  // backlogin's own date decides: an older company has had its setup.
  if (!setupListIsFor(facts.status.company_created_at, Date.now())) {
    set(OFF);
    return;
  }

  const list = plainList(facts, company, marks);
  // What got done since the read before: in this page, or before it in another app (the
  // cookie keeps the done items of the last read). A company seen for the first time has
  // no read before, and nothing to announce.
  const earlier = state.facts?.status.ready ? plainList(state.facts, company, marks).all.filter((i) => i.done).map((i) => i.key) : kept ? kept.done : null;
  const newlyDone = earlier ? setupProgress(earlier, list).newlyDone : [];

  marks = { ...marks, items: list.all.map((i) => i.key), done: list.all.filter((i) => i.done).map((i) => i.key), finished: list.finished };
  writeMarks(company.orgId, marks);
  if (list.finished) {
    set(OFF);
    return;
  }
  set({ facts, marks, ...(newlyDone.length > 0 ? { picked: undefined } : {}) });
  // With the list closed the next step is offered beside the chip that reopens it.
  if (newlyDone.length > 0 && !marks.open) showNote({ kind: "next", done: newlyDone[newlyDone.length - 1].key, next: list.next?.key ?? null });
}

function readOnFocus(): void {
  if (document.visibilityState !== "visible") return;
  if (state.company && Date.now() - readAt >= FOCUS_MIN_MS) void read();
}

let changeTimer = 0;
/** The company's data changed (the live changes stream): read again, once things have settled. */
export function setupDataChanged(): void {
  if (!state.company) return;
  window.clearTimeout(changeTimer);
  changeTimer = window.setTimeout(() => void read(), Math.max(CHANGE_PAUSE_MS, CHANGE_MIN_MS - (Date.now() - readAt)));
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

  // Owners and admins only: the items are company settings.
  const allowed = role === "owner" || role === "admin";
  const on = !!orgId && !!slug && allowed && known !== null && setupListIsFor(known || undefined, Date.now());

  useEffect(() => {
    if (!on || !slug || isFinished(orgId)) return;
    state = { ...OFF, company: { slug, orgId, country }, marks: readSetupMarks(document.cookie, orgId) ?? NEW_MARKS };
    listeners.forEach((fn) => fn());
    void read();
    window.addEventListener("focus", readOnFocus);
    document.addEventListener("visibilitychange", readOnFocus);
    return () => {
      window.removeEventListener("focus", readOnFocus);
      document.removeEventListener("visibilitychange", readOnFocus);
      window.clearTimeout(waitTimer);
      window.clearTimeout(changeTimer);
      window.clearTimeout(noteTimer);
      waitSince = 0;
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
  /** The list is open. It stays open from page to page until the person closes it. */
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
    open: marks.open && !!list,
    setOpen: (open) => {
      if (!open) return closeList();
      window.clearTimeout(noteTimer);
      mark({ open: true }, { note: null });
    },
    close: closeList,
    openItem: st.picked === undefined ? list?.next?.key ?? null : st.picked,
    setOpenItem: (key) => set({ picked: key }),
    skip: (key) => {
      if (marks.skipped.includes(key)) return;
      mark({ skipped: [...marks.skipped, key] }, { picked: undefined });
      if (state.company && state.facts) settle(state.company, state.facts);
    },
    tick: (key, on) => {
      const ticked = marks.ticked.filter((k) => k !== key);
      mark({ ticked: on ? [...ticked, key] : ticked }, { picked: undefined });
      if (state.company && state.facts) settle(state.company, state.facts);
    },
    note: st.note?.kind === "where"
      ? st.note
      : st.note && noteDone ? { kind: "next", done: noteDone, next: byKey(st.note.next) } : null,
    dismissNote: () => showNote(null),
    href: (a) => (a.path ? (here(a) ? a.path : `${config?.appUrl(a.app ?? "").replace(/\/$/, "") ?? ""}${a.path}`) : a.href ?? ""),
    here,
    go: (a) => { if (here(a) && a.path) config?.navigate(a.path); },
  };
}

// The login app calls itself "portal" when it mounts the shell; the list's actions name it "login".
const appName = (id: string | undefined) => (id === "portal" ? "login" : id);
const sameApp = (a: string | undefined, b: string | undefined) => !!a && appName(a) === appName(b);

function closeList(): void {
  if (!state.company || !state.marks.open) return;
  // The first time, say once where the list went.
  const first = !state.marks.told;
  mark({ open: false, told: true });
  if (first) showNote({ kind: "where" });
}

/**
 * What the login app's Overview kept in its own localStorage before the list moved here:
 * taken over once, so nobody's skipped items come back. A list the person had folded
 * stays closed, without the notice about where it went.
 */
export function adoptSetupMarks(orgId: string, old: { skipped?: string[]; ticked?: string[]; folded?: boolean }): void {
  const company = state.company;
  if (!company || company.orgId !== orgId) return;
  const add = (now: string[], more: string[] | undefined) => [...now, ...(more ?? []).filter((k) => !now.includes(k))];
  mark({
    skipped: add(state.marks.skipped, old.skipped),
    ticked: add(state.marks.ticked, old.ticked),
    ...(old.folded ? { open: false, told: true } : {}),
  });
  if (state.facts) settle(company, state.facts);
}
