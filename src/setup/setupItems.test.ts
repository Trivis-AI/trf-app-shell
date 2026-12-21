// node --test src/setup/setupItems.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SETUP_KEYS } from "./setupCookie.ts";
import {
  buildSetupList, setupListIsFor, setupMailboxOffer, setupProgress,
  type SetupFacts, type SetupListInput, type SetupStatus,
} from "./setupItems.ts";

const status = (over: Partial<SetupStatus> = {}): SetupStatus => ({
  ready: true,
  bank_account: { done: false },
  logo: { done: false },
  mailbox: { available: true, connected: false, providers: ["microsoft", "google"] },
  statement: { done: false },
  bank_link: { done: false },
  einvoice: { done: false },
  people: { done: false },
  companies: { done: false },
  two_step: { done: false },
  emta: { done: false },
  company_created_at: "2026-12-20T10:00:00Z",
  ...over,
});
const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({ status: status(), plan: null, authProvider: "email", books: null, files: null, ...over });
const build = (over: Partial<SetupListInput> = {}) =>
  buildSetupList({ facts: facts(), slug: "acme-1", country: "EE", skipped: [], ticked: [], t: (_k, f) => f, ...over });
const keys = (list: ReturnType<typeof build>) => list.all.map((i) => i.key);

test("a new Estonian company with a password account: eleven items, the bank account first", () => {
  const list = build();
  assert.deepEqual(keys(list), ["bank", "logo", "einvoice", "bank-link", "statement", "import", "emta", "people", "two-step", "app", "panel"]);
  assert.equal(list.done, 0);
  assert.equal(list.total, 11);
  assert.equal(list.next?.key, "bank");
  assert.equal(list.finished, false);
});

test("every item the list can build has a place in the cookie's key table", () => {
  const all = [
    build({ facts: facts({ authProvider: "google", status: status({ bank_account: { done: true, linked: false } }), plan: { current_package: "free", options: [{ package: "standard" }], pending: { kind: "upgrade", status: "awaiting_payment", to_package: "standard" } } }) }),
    build({ facts: facts({ plan: { current_package: "buroo", options: [{ package: "buroo", included_companies: 10 }], pending: null } }) }),
  ].flatMap(keys);
  for (const key of all) assert.ok((SETUP_KEYS as readonly string[]).includes(key), key);
  for (const key of SETUP_KEYS) assert.ok(all.includes(key), `${key} is never built`);
});

test("the mailbox is offered only to the provider the person signs in with", () => {
  assert.equal(keys(build()).includes("mailbox"), false);
  const google = build({ facts: facts({ authProvider: "google" }) });
  assert.ok(keys(google).includes("mailbox"));
  assert.match(google.all.find((i) => i.key === "mailbox")!.text, /Gmail/);
  assert.equal(setupMailboxOffer({ available: true, connected: false, providers: ["microsoft"] }, "google"), null);
  assert.equal(setupMailboxOffer({ available: false, connected: false, providers: ["google"] }, "google"), null);
  // A connected mailbox that needs signing in again is open, named by its own provider.
  const again = build({ facts: facts({ status: status({ mailbox: { available: true, connected: true, provider: "microsoft", needs_reconnect: true } }) }) });
  const item = again.all.find((i) => i.key === "mailbox")!;
  assert.equal(item.done, false);
  assert.match(item.text, /Microsoft 365/);
});

test("the bank's ledger link is an item only once the account is there and backlogin says", () => {
  assert.equal(keys(build()).includes("bank-ledger"), false);
  assert.equal(keys(build({ facts: facts({ status: status({ bank_account: { done: true } }) }) })).includes("bank-ledger"), false);
  const list = build({ facts: facts({ status: status({ bank_account: { done: true, linked: false, iban: "EE471000001020145685", bank_id: "b1" } }) }) });
  const item = list.all.find((i) => i.key === "bank-ledger")!;
  assert.equal(item.done, false);
  assert.match(item.text, /EE471000001020145685/);
  assert.match(item.text, /do the import first/);
  assert.deepEqual(item.actions[0].app, "settings");
  assert.equal(item.actions[0].path, "/app/acme-1/banks/b1/edit");
  // After an import the sentence about importing first is gone.
  const after = build({ facts: facts({ books: "done", status: status({ bank_account: { done: true, linked: false } }) }) });
  assert.doesNotMatch(after.all.find((i) => i.key === "bank-ledger")!.text, /do the import first/);
  assert.equal(after.all.find((i) => i.key === "bank-ledger")!.actions[0].path, "/app/acme-1/banks");
});

test("after an import from another program the ledger item warns about the period's statement lines", () => {
  const unlinked = status({ bank_account: { done: true, linked: false, bank_id: "b1" } });
  const ledger = (over: Partial<SetupFacts>) => build({ facts: facts({ status: unlinked, ...over }) }).all.find((i) => i.key === "bank-ledger")!;
  // No import: no warning, one button.
  assert.doesNotMatch(ledger({}).text, /imported period/);
  assert.equal(ledger({}).actions.length, 1);
  // A finished import from another program: the warning names the switch and a second button leads to it.
  const imported = ledger({ books: "done" });
  assert.match(imported.text, /Statement lines of the imported period are already in your books/);
  assert.match(imported.text, /switch off "Book certain matches automatically"/);
  assert.equal(imported.actions.length, 2);
  assert.equal(imported.actions[0].path, "/app/acme-1/banks/b1/edit");
  assert.equal(imported.actions[1].app, "payments");
  assert.equal(imported.actions[1].path, "/app/acme-1/settings");
  // An import still under way, and the import from files (its statement lines are the entries): no warning.
  assert.doesNotMatch(ledger({ books: "running" }).text, /imported period/);
  const files = ledger({ files: { source: "files", page: { opening: {}, done: ["opening", "assets", "statements", "sales", "purchases", "finish"] } } });
  assert.doesNotMatch(files.text, /imported period/);
  assert.equal(files.actions.length, 1);
});

test("the import item follows the import", () => {
  const item = (f: Partial<SetupFacts>) => build({ facts: facts(f) }).all.find((i) => i.key === "import")!;
  assert.equal(item({}).done, false);
  assert.equal(item({}).hint, "10 min");
  assert.equal(item({ books: "done" }).done, true);
  assert.equal(item({ books: "running" }).noSkip, true);
  assert.equal(item({ books: "running" }).hint, "under way");
  assert.equal(item({ books: "needs_mapping" }).noSkip, true);
  assert.match(item({ files: { source: "merit", page: {} } }).text, /from Merit/);
  // From files: under way after the first file, with the next step named, done after the last step.
  const under = item({ files: { source: "files", page: { opening: { session: "s", name: "a.pdf" }, done: ["opening"] } } });
  assert.equal(under.hint, "3 of 8 steps");
  assert.match(under.text, /Next: Fixed assets\./);
  assert.equal(under.noSkip, true);
  const all = item({ files: { source: "files", page: { opening: {}, done: ["opening", "assets", "statements", "sales", "purchases", "finish"] } } });
  assert.equal(all.done, true);
  // A Merit company's record of the files page does not count as an import from files.
  assert.equal(item({ files: { source: "merit", page: { done: ["finish"] } } }).done, false);
});

test("EMTA is for Estonian companies, and only when backlogin reports it", () => {
  assert.equal(keys(build({ country: "LV" })).includes("emta"), false);
  assert.ok(keys(build({ country: "" })).includes("emta"));
  assert.equal(keys(build({ facts: facts({ status: status({ emta: undefined }) }) })).includes("emta"), false);
});

test("a plan waiting for its first payment is an item that cannot be skipped", () => {
  const plan = { current_package: "free", options: [{ package: "standard" }, { package: "pro", name: "Pro", name_et: "Proff" }], pending: { kind: "upgrade", status: "awaiting_payment", to_package: "standard" } };
  const list = build({ facts: facts({ plan }), skipped: ["plan"] });
  const item = list.all.find((i) => i.key === "plan")!;
  assert.equal(item.title, "Plan: Standard");
  assert.equal(item.skipped, false);
  assert.equal(item.actions[0].path, "/app/acme-1/setup/pay");
  // A plan of the price book is named in the person's language.
  const pro = build({ lang: "ee", facts: facts({ plan: { ...plan, pending: { ...plan.pending, to_package: "pro" } } }) });
  assert.equal(pro.all.find((i) => i.key === "plan")!.title, "Plan: Proff");
  assert.equal(keys(build({ facts: facts({ plan: { ...plan, pending: null } }) })).includes("plan"), false);
});

test("an accounting firm adds companies where everyone else invites people", () => {
  const list = build({ facts: facts({ plan: { current_package: "buroo", options: [{ package: "buroo", included_companies: 10 }], pending: null } }) });
  assert.ok(keys(list).includes("companies"));
  assert.equal(keys(list).includes("people"), false);
  assert.equal(list.all.find((i) => i.key === "companies")!.actions[0].path, "/app/new-organization");
});

test("skipped items leave the count; done wins over skipped", () => {
  const list = build({ skipped: ["logo", "bank"], facts: facts({ status: status({ bank_account: { done: true } }) }) });
  assert.equal(list.all.find((i) => i.key === "logo")!.skipped, true);
  assert.equal(list.all.find((i) => i.key === "bank")!.skipped, false);
  assert.equal(list.done, 1);
  assert.equal(list.total, 10);
  assert.equal(list.next?.key, "einvoice");
});

test("the phone app and the browser panel are done when the person says so", () => {
  const list = build({ ticked: ["app"], edge: true });
  const app = list.all.find((i) => i.key === "app")!;
  const panel = list.all.find((i) => i.key === "panel")!;
  assert.equal(app.done, true);
  assert.equal(app.manual, true);
  assert.equal(panel.done, false);
  assert.match(panel.actions[0].href!, /microsoftedge/);
  assert.match(build().all.find((i) => i.key === "panel")!.actions[0].href!, /chromewebstore/);
  // The text points at a code only where the host draws one.
  assert.match(build({ phoneCode: true }).all.find((i) => i.key === "app")!.text, /Scan the code/);
  assert.doesNotMatch(build().all.find((i) => i.key === "app")!.text, /Scan the code/);
});

test("finished when everything is done or skipped", () => {
  const done = status({
    bank_account: { done: true, linked: true }, logo: { done: true }, statement: { done: true }, bank_link: { done: true },
    einvoice: { done: true }, people: { done: true }, two_step: { done: true }, emta: { done: true },
  });
  const list = build({ facts: facts({ status: done, books: "done" }), ticked: ["app"], skipped: ["panel"] });
  assert.equal(list.finished, true);
  assert.equal(list.next, null);
  assert.equal(list.done, list.total);
});

test("texts go through the translation, values through their placeholders", () => {
  const list = build({ t: (key) => key });
  assert.equal(list.groups[0].label, "<trn-setup-list-group-invoices>");
  assert.equal(list.all[0].title, "<trn-setup-list-bank>");
  assert.equal(list.all[0].hint, "<trn-setup-list-minutes>");
});

test("the list is for a company up to thirty days old; no date is not", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  assert.equal(setupListIsFor("2026-12-01T00:00:00Z", now), true);
  assert.equal(setupListIsFor("2026-11-01T00:00:00Z", now), false);
  assert.equal(setupListIsFor(undefined, now), false);
  assert.equal(setupListIsFor("not a date", now), false);
});

test("progress names what got done since the read before", () => {
  const list = build({ facts: facts({ status: status({ bank_account: { done: true }, logo: { done: true } }) }) });
  assert.deepEqual(setupProgress(["bank"], list).newlyDone.map((i) => i.key), ["logo"]);
  assert.deepEqual(setupProgress(["bank", "logo"], list).newlyDone, []);
});
