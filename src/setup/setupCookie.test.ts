// node --test src/setup/setupCookie.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NEW_MARKS, SETUP_COOKIE_COMPANIES, SETUP_KEYS, parseSetupValue, readSetupMarks, setupCookieValue, setupOrgKey, withSetupMarks,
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
  const ids = Array.from({ length: SETUP_COOKIE_COMPANIES + 2 }, (_, i) => `0000000${i}-0000`);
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
