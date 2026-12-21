// node --test src/setup/setupCookie.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NEW_MARKS, SETUP_COOKIE_COMPANIES, SETUP_KEYS, SETUP_KEYS_MAX, mergeSetupMarks, parseSetupValue, readSetupMarks, setupCookieValue,
  setupOrgKey, withSetupMarks,
  type SetupMarks,
} from "./setupCookie.ts";

const ORG = "3f2a9c10-aaaa-bbbb-cccc-000000000001";
const marks = (over: Partial<SetupMarks> = {}): SetupMarks => ({ ...NEW_MARKS, ...over });

test("a company the cookie never held has no marks", () => {
  assert.equal(readSetupMarks("", ORG), null);
  assert.equal(readSetupMarks("trf-theme=dark; trf-setup=ffffffff.1.0.0.0.0", ORG), null);
});

test("marks come back as they went in", () => {
  const m = marks({
    open: false, told: true, finished: false,
    items: ["bank", "logo", "import", "two-step", "app", "panel"], done: ["bank", "panel"],
    skipped: ["logo"], ticked: ["panel"],
  });
  const value = withSetupMarks("", ORG, m);
  assert.deepEqual(readSetupMarks(`a=1; trf-setup=${encodeURIComponent(value)}; b=2`, ORG), m);
});

test("every flag has its own bit", () => {
  for (const flags of [{ open: true }, { told: true }, { finished: true }] as Partial<SetupMarks>[]) {
    const m = marks({ open: false, told: false, finished: false, ...flags });
    assert.deepEqual(readSetupMarks(`trf-setup=${withSetupMarks("", ORG, m)}`, ORG), m);
  }
});

test("the value needs no escaping and stays small", () => {
  const value = withSetupMarks("", ORG, marks({ items: [...SETUP_KEYS], done: [...SETUP_KEYS], skipped: [...SETUP_KEYS], ticked: [...SETUP_KEYS] }));
  assert.equal(encodeURIComponent(value), value);
  assert.ok(value.length <= 32, value);
});

test("the company written last comes first and the oldest falls out", () => {
  let value = "";
  const ids = Array.from({ length: SETUP_COOKIE_COMPANIES + 2 }, (_, i) => `${String(i).padStart(8, "0")}-0000`);
  for (const id of ids) value = withSetupMarks(value, id, marks());
  const kept = parseSetupValue(value).map(([org]) => org);
  assert.equal(kept.length, SETUP_COOKIE_COMPANIES);
  assert.equal(kept[0], setupOrgKey(ids[ids.length - 1]));
  assert.equal(readSetupMarks(`trf-setup=${value}`, ids[0]), null);
  // Writing one already there moves it to the front without growing the list.
  value = withSetupMarks(value, ids[3], marks({ open: false }));
  assert.equal(parseSetupValue(value).length, SETUP_COOKIE_COMPANIES);
  assert.equal(parseSetupValue(value)[0][0], setupOrgKey(ids[3]));
});

test("a broken entry is dropped, the others stay", () => {
  const good = withSetupMarks("", ORG, marks({ skipped: ["logo"] }));
  assert.deepEqual(parseSetupValue(`~junk~${good}~.x`).map(([org]) => org), [setupOrgKey(ORG)]);
  assert.equal(setupCookieValue("other=1"), "");
});

test("a key the table does not know is left out, not misread", () => {
  const value = withSetupMarks("", ORG, marks({ skipped: ["logo", "no-such-item"] }));
  assert.deepEqual(readSetupMarks(`trf-setup=${value}`, ORG)?.skipped, ["logo"]);
});

test("the table fits the masks, and a full cookie stays far under a cookie's size", () => {
  // Past this the masks stop being exact and an entry stops being small: a new item then
  // needs a second mask, not a longer table.
  assert.ok(SETUP_KEYS.length <= SETUP_KEYS_MAX, `${SETUP_KEYS.length} keys`);
  assert.equal(new Set(SETUP_KEYS).size, SETUP_KEYS.length);
  // The largest entry a full table of SETUP_KEYS_MAX keys can make, for every company kept.
  const widest = 8 + 2 + 4 * (1 + (2 ** SETUP_KEYS_MAX - 1).toString(36).length);
  assert.ok(SETUP_COOKIE_COMPANIES * (widest + 1) < 1024, String(SETUP_COOKIE_COMPANIES * (widest + 1)));
  let value = "";
  const all = marks({ items: [...SETUP_KEYS], done: [...SETUP_KEYS], skipped: [...SETUP_KEYS], ticked: [...SETUP_KEYS] });
  for (let i = 0; i < SETUP_COOKIE_COMPANIES + 3; i++) value = withSetupMarks(value, `${String(i).padStart(8, "0")}-0000`, all);
  assert.ok(value.length < 1024, String(value.length));
});

test("a firm's fifth company does not push the first one out", () => {
  let value = "";
  const ids = Array.from({ length: 6 }, (_, i) => `${String(i).padStart(8, "0")}-0000`);
  value = withSetupMarks(value, ids[0], marks({ open: false, told: true, skipped: ["logo"], ticked: ["app"] }));
  for (const id of ids.slice(1)) value = withSetupMarks(value, id, marks());
  const first = readSetupMarks(`trf-setup=${value}`, ids[0]);
  assert.deepEqual([first?.open, first?.told, first?.skipped, first?.ticked], [false, true, ["logo"], ["app"]]);
});

test("another company's entry goes back exactly as it came, whatever a newer release put in it", () => {
  // Written by a release whose table is longer (bits above ours) and whose entry has a seventh part.
  const theirs = `22222222.b.${(2 ** 40 + 3).toString(36)}.${(2 ** 33).toString(36)}.0.0.x9`;
  const value = withSetupMarks(theirs, ORG, marks({ skipped: ["logo"] }));
  assert.equal(value.split("~")[1], theirs);
  // And again when that company is not the one written.
  assert.equal(withSetupMarks(value, ORG, marks()).split("~")[1], theirs);
});

test("what this release cannot read in the company's own entry is kept", () => {
  const high = 2 ** 20;
  const own = `${setupOrgKey(ORG)}.${(8 + 1).toString(36)}.${(high + 1).toString(36)}.${high.toString(36)}.${(high * 2).toString(36)}.0.zz`;
  const value = withSetupMarks(own, ORG, marks({ open: false, told: true, items: ["bank", "logo"], done: ["bank"], skipped: ["logo"] }));
  const [org, flags, items, done, skipped, ticked, more] = value.split(".");
  assert.equal(org, setupOrgKey(ORG));
  assert.equal(parseInt(flags, 36), 8 + 2);
  assert.equal(parseInt(items, 36), high + 3);
  assert.equal(parseInt(done, 36), high + 1);
  assert.equal(parseInt(skipped, 36), high * 2 + 2);
  assert.equal(parseInt(ticked, 36), 0);
  assert.equal(more, "zz");
  // Read back, this release sees its own part only.
  assert.deepEqual(readSetupMarks(`trf-setup=${value}`, ORG)?.skipped, ["logo"]);
});

test("a cookie value that cannot be decoded counts as none", () => {
  assert.equal(setupCookieValue("trf-setup=%zz"), "");
  assert.equal(readSetupMarks("a=1; trf-setup=%E0%A4%A; b=2", ORG), null);
  // And the next write starts a clean value.
  assert.deepEqual(parseSetupValue(withSetupMarks(setupCookieValue("trf-setup=%zz"), ORG, marks())).map(([o]) => o), [setupOrgKey(ORG)]);
});

test("the cookie decides what the person did, this page what it read", () => {
  const mine = marks({ open: true, told: false, items: ["bank", "logo"], done: ["bank"], skipped: ["einvoice"], ticked: [] });
  const kept = marks({ open: false, told: true, items: ["bank"], done: [], skipped: ["logo"], ticked: ["app"], finished: true });
  assert.deepEqual(mergeSetupMarks(mine, kept), { ...mine, open: false, told: true, skipped: ["logo"], ticked: ["app"] });
  assert.equal(mergeSetupMarks(mine, null), mine);
});
