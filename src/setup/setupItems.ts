// The setup list of a new company, the pure half: which items it has, which are done,
// where each one leads and what it says. No imports beyond the key table, so
// `node --test` runs setupItems.test.ts without a bundler.
//
// One function builds the list for everyone who shows it (the chip in the top bar here,
// Overview in the login app), so two places cannot disagree about what is left.
//
// Items are ticked from real data: backlogin /v1/setup/status asks the service that owns
// each fact. The phone app and the browser's side panel have no fact anywhere: the person
// marks those done by hand. Not every company needs every item, so an open one can be
// skipped: it leaves the list and the count (Jaak, 2026-12-09). An item that gets done
// anyway shows as done.
//
// Each open item leads to the product's own page where the thing is kept (bank accounts
// in Settings, the logo in the invoice template, the mailbox in Settings), not back into
// the first-run setup (Jaak, 2026-12-09).

import type { SETUP_KEYS } from "./setupCookie";

export type SetupItemKey = (typeof SETUP_KEYS)[number];

/** How long after its creation a company sees the list. */
export const SETUP_LIST_DAYS = 30;

/** One yes-or-no fact of backlogin's /v1/setup/status. */
export interface SetupFact {
  done: boolean;
  error?: string;
}

/** backlogin /v1/setup/status, the parts the list reads. */
export interface SetupStatus {
  /** False while the company's own database is still being prepared. */
  ready: boolean;
  bank_account: SetupFact & {
    iban?: string;
    /** The bank the account is under: its page in Settings is banks/<id>/edit. */
    bank_id?: string;
    /** A ledger account is chosen for the account or its bank. Missing on an older backlogin. */
    linked?: boolean;
  };
  logo: SetupFact;
  mailbox: {
    /** The option exists in this deployment at all. */
    available: boolean;
    connected: boolean;
    providers?: string[];
    provider?: string;
    needs_reconnect?: boolean;
  };
  /** The further items. Missing on an older backlogin. */
  statement?: SetupFact;
  bank_link?: SetupFact;
  einvoice?: SetupFact;
  people?: SetupFact;
  companies?: SetupFact;
  two_step?: SetupFact;
  /** Someone has been verified with eID as the company's representative (EMTA over X-tee). */
  emta?: SetupFact;
  /** When the company was created; the list is for new companies only. */
  company_created_at?: string;
}

/** backlogin /v1/billing/plan, the parts the list reads. */
export interface SetupPlan {
  current_package: string;
  options: { package: string; name?: string; name_et?: string; included_companies?: number }[];
  pending: { kind?: string; status?: string; to_package?: string } | null;
}

/** The newest import from another program (backlogin /v1/setup/import), dry runs left out. */
export type SetupBooksState = "running" | "needs_mapping" | "needs_attention" | "done" | "failed" | "cancelled";

/** The import's steps after the program, in order (the login app's import page). */
export const SETUP_IMPORT_STEPS = ["start", "opening", "assets", "statements", "sales", "purchases", "finish"] as const;
export type SetupImportStep = (typeof SETUP_IMPORT_STEPS)[number];

/** The import page's own record (backlogin /v1/setup/import-state), the parts the list reads. */
export interface SetupImportRecord {
  source: string;
  page: { opening?: unknown; done?: unknown; [key: string]: unknown };
}

export interface SetupFacts {
  status: SetupStatus;
  plan: SetupPlan | null;
  /** How the person signs in (backlogin /v1/account/profile): "microsoft", "google", "email". */
  authProvider?: string;
  books: SetupBooksState | null;
  files: SetupImportRecord | null;
}

/** Where an item's button leads. */
export interface SetupAction {
  label: string;
  /** A page of one of the apps: the app's id ("login", "settings") and the whole path, org prefix included. */
  app?: string;
  path?: string;
  /** A page outside Trivis (a store): opens in a new tab. */
  href?: string;
  /** A product's own logo before the label; the host draws it if it has the picture. */
  icon?: "chrome" | "edge";
}

export interface SetupItem {
  key: SetupItemKey;
  title: string;
  done: boolean;
  /** Left out by the person and not done since. */
  skipped: boolean;
  /** Short text at the right of the row: how long it takes, or how far it is. */
  hint?: string;
  text: string;
  /** The first is the main button. */
  actions: SetupAction[];
  /** Not one to skip: something already under way that waits for the person. */
  noSkip?: boolean;
  /** No fact tells Trivis this is done: the person marks it. */
  manual?: boolean;
  /**
   * Something to look at that a host with the pictures can draw in place of the buttons:
   * the banks that can be connected, or the phone app's code and store badges.
   */
  extra?: "banks" | "phone-app";
}

export interface SetupGroup {
  key: "invoices" | "bank" | "books" | "company" | "more";
  label: string;
  items: SetupItem[];
}

export interface SetupList {
  /** In the order a new company meets them; "more" (the phone app, the browser panel) last. */
  groups: SetupGroup[];
  all: SetupItem[];
  done: number;
  /** Items that count: all of them less the skipped ones. */
  total: number;
  /** Still to do, in order. */
  left: SetupItem[];
  next: SetupItem | null;
  /** Nothing left to do. */
  finished: boolean;
}

export interface SetupListInput {
  facts: SetupFacts;
  slug: string;
  /** The company's country from the org token ("EE"); empty in older tokens. */
  country?: string;
  skipped: readonly string[];
  ticked: readonly string[];
  /** The language the texts are in, for a plan's own name. */
  lang?: string;
  /** The browser is Edge: the side panel comes from its own store. */
  edge?: boolean;
  /** The host shows the phone app's code beside the text, so the text may point at it. */
  phoneCode?: boolean;
  /** A translation: the key and the English text. */
  t: (key: string, fallback: string) => string;
}

// The phone app. One address: the page there sends an iPhone to the App Store and an
// Android phone to Google Play.
export const SETUP_APP_LINK = "https://trivis.ee/app/";
export const SETUP_APP_STORE_URL = "https://apps.apple.com/ee/app/trivis-ai-book-keeping/id6784540249";
export const SETUP_PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.trivis.raamatupidamine";
// The assistant in the browser's side panel.
export const SETUP_CHROME_STORE_URL = "https://chromewebstore.google.com/detail/trivis/mglmanjjhalohkhakfkmmfpponlhcpno";
export const SETUP_EDGE_STORE_URL = "https://microsoftedge.microsoft.com/addons/detail/trivis/banbejmoblhifgcamfnjadimehckamif";

/**
 * Which mailbox to offer for sending invoices: the one that goes with how the person signs
 * in, when that provider is switched on here. A password or Apple account is offered none.
 */
export function setupMailboxOffer(mailbox: SetupStatus["mailbox"] | undefined, authProvider: string | undefined): "microsoft" | "google" | null {
  if (!mailbox?.available) return null;
  if (authProvider !== "microsoft" && authProvider !== "google") return null;
  return (mailbox.providers ?? []).includes(authProvider) ? authProvider : null;
}

/** The company is new enough for the list. No date (an older backlogin) is not. */
export function setupListIsFor(createdAt: string | undefined, now: number): boolean {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  return now - created < SETUP_LIST_DAYS * 24 * 60 * 60 * 1000;
}

type Draft = Omit<SetupItem, "skipped" | "hint" | "actions"> & { minutes?: number; hint?: string; actions?: SetupAction[] };

// `tr` so the translation check (documentation/tools/i18n-check.mjs) reads these calls: every
// key here must be in services/translations.json.
export function buildSetupList({ facts, slug, country, skipped, ticked, lang, edge = false, phoneCode = false, t: tr }: SetupListInput): SetupList {
  const s = facts.status;
  const org = `/app/${slug}`;
  const login = (path: string): Pick<SetupAction, "app" | "path"> => ({ app: "login", path: `${org}/${path}` });
  const page = (app: string, path: string): Pick<SetupAction, "app" | "path"> => ({ app, path: `${org}/${path}` });

  const p = facts.plan;
  const awaitingPayment = p?.pending?.kind === "upgrade" && p.pending.status === "awaiting_payment";
  // The plan the person is on, or the one they have chosen and not paid for yet.
  const planKey = (awaitingPayment && p?.pending?.to_package) || p?.current_package || "";
  const option = p?.options.find((o) => o.package === planKey);
  const known: Record<string, string> = {
    free: tr("<trn-plan-free>", "Free"),
    standard: tr("<trn-plan-standard>", "Standard"),
    premium: tr("<trn-plan-premium>", "Premium"),
  };
  const estonian = lang === "et" || lang === "ee";
  const planLabel = planKey ? known[planKey] ?? ((estonian ? option?.name_et : option?.name) || option?.name || planKey) : "";
  // An accounting firm adds its clients' companies; everyone else invites people.
  const firm = (p?.options.find((o) => o.package === p.current_package)?.included_companies ?? 0) > 0;

  // The company's details and its plan are not listed: every company has both by the time
  // it gets here, so they were never a step to take (Jaak, 2026-12-09).
  const drafts: Draft[] = [
    {
      key: "bank",
      title: tr("<trn-setup-list-bank>", "Bank account"),
      done: s.bank_account.done,
      minutes: 1,
      text: tr("<trn-setup-list-bank-text>", "The account your customers pay into. It is on every invoice you send."),
      // Where bank accounts are kept: Settings, Banks.
      actions: [{ label: tr("<trn-setup-list-bank-action>", "Add the bank account"), ...page("settings", "banks") }],
    },
    {
      key: "logo",
      title: tr("<trn-setup-list-logo>", "Logo for invoices"),
      done: s.logo.done,
      minutes: 1,
      text: tr("<trn-setup-list-logo-text>", "Upload your logo and see it on your invoice right away."),
      // Where the invoice's look is set: the invoice template in the invoices app.
      actions: [{ label: tr("<trn-setup-list-logo-action>", "Add a logo"), ...page("invoices", "settings/template") }],
    },
  ];

  // The same rule as the first-run invoices step.
  const offer = setupMailboxOffer(s.mailbox, facts.authProvider);
  if (s.mailbox.available && (s.mailbox.connected || offer)) {
    // A connected mailbox that needs signing in again is named by its own provider.
    const provider = s.mailbox.connected ? s.mailbox.provider : offer;
    drafts.push({
      key: "mailbox",
      title: tr("<trn-setup-list-mailbox>", "Invoices from your own email"),
      done: s.mailbox.connected && !s.mailbox.needs_reconnect,
      minutes: 2,
      text: provider === "google"
        ? tr("<trn-setup-list-mailbox-text-google>", "Connect your Gmail mailbox. Your customer sees you as the sender.")
        : tr("<trn-setup-list-mailbox-text-microsoft>", "Connect your Microsoft 365 mailbox. Your customer sees you as the sender."),
      // Where the mailbox is connected: Settings, Invoice email.
      actions: [{ label: tr("<trn-setup-list-mailbox-action>", "Connect a mailbox"), ...page("settings", "email-sending") }],
    });
  }
  // Only a chosen plan that waits for its first payment is something left to do. Paying
  // still uses its first-run step, as nothing else does that job.
  if (planLabel && awaitingPayment) {
    drafts.push({
      key: "plan",
      title: tr("<trn-setup-list-plan>", "Plan: {name}").replace("{name}", planLabel),
      done: false,
      minutes: 2,
      text: tr("<trn-setup-list-pay-text>", "The new plan starts as soon as its first invoice is paid. Until then you are on Free."),
      noSkip: true,
      actions: [{ label: tr("<trn-setup-list-pay-action>", "Pay the invoice"), ...login("setup/pay") }],
    });
  }

  const books = facts.books;
  // The import from files (the import page, steps after the program): how far it is, read
  // from the page's own record. A step is done when the person said so there; the start
  // also once a file was given for it, as on that page.
  const filesPage = facts.files?.page ?? {};
  const filesDone = new Set<string>(Array.isArray(filesPage.done) ? (filesPage.done as string[]) : []);
  if (filesPage.opening) filesDone.add("start");
  const filesStarted = facts.files?.source !== "merit" && (!!filesPage.opening || filesDone.size > 0);
  const filesFinished = filesDone.has("finish");
  const filesNext = SETUP_IMPORT_STEPS.find((step) => !filesDone.has(step));
  const importDone = books === "done" || (filesStarted && filesFinished);
  // The books came over from another program with their entries, the bank account's among
  // them: a statement line of that period is in the ledger already, and choosing the bank's
  // ledger account lets it post a second time. The import from files is not this: there the
  // statement lines are the entries.
  const booksImported = books === "done";
  // The import's steps by the names they carry on its page.
  const importStepName = (step: SetupImportStep): string => {
    switch (step) {
      case "start": return tr("<trn-files-import-tl-start>", "Start in Trivis");
      case "opening": return tr("<trn-files-import-part1-title>", "Opening balances");
      case "assets": return tr("<trn-files-import-assets-title>", "Fixed assets");
      case "statements": return tr("<trn-files-import-part2-title>", "Bank statements");
      case "sales": return tr("<trn-files-import-part3-title>", "Sales invoices");
      case "purchases": return tr("<trn-files-import-part4-title>", "Purchase invoices");
      case "finish": return tr("<trn-files-import-step-summary>", "Payments and summary");
    }
  };
  const importTitle = tr("<trn-setup-list-import-data>", "Import your data");
  if (filesStarted && !filesFinished && filesNext) {
    drafts.push({
      key: "import",
      title: importTitle,
      done: false,
      hint: tr("<trn-setup-list-import-steps>", "{done} of {total} steps")
        .replace("{done}", String(1 + SETUP_IMPORT_STEPS.filter((step) => filesDone.has(step)).length))
        .replace("{total}", String(1 + SETUP_IMPORT_STEPS.length)),
      noSkip: true,
      text: tr("<trn-setup-list-import-next>", "Your import is under way. Next: {step}.").replace("{step}", importStepName(filesNext)),
      actions: [{ label: tr("<trn-setup-list-import-continue>", "Go on with the import"), ...login("import") }],
    });
  } else if (books === "running") {
    drafts.push({
      key: "import",
      title: importTitle,
      done: false,
      hint: tr("<trn-setup-list-import-running-hint>", "under way"),
      noSkip: true,
      text: tr("<trn-setup-list-import-running>", "Your books are being imported from your previous program. It carries on by itself."),
      actions: [{ label: tr("<trn-setup-list-import-see>", "See how it is going"), ...login("import") }],
    });
  } else if (books === "needs_mapping" || books === "needs_attention") {
    drafts.push({
      key: "import",
      title: importTitle,
      done: false,
      minutes: 5,
      text: tr("<trn-setup-list-import-waiting>", "The import of your books has stopped and waits for your answer."),
      noSkip: true,
      actions: [{ label: tr("<trn-setup-list-import-continue>", "Go on with the import"), ...login("import") }],
    });
  } else {
    // Done once an import has finished. Books that came another way have no fact yet.
    drafts.push({
      key: "import",
      title: importTitle,
      done: importDone,
      minutes: 10,
      text: facts.files?.source === "merit"
        // Settings imports from Merit: no balance-sheet file there.
        ? tr("<trn-setup-list-import-merit-text>", "Import the opening balances and the books of the latest months from Merit. Nothing is changed in Merit.")
        : tr("<trn-setup-list-import-text>", "Import your balances from your previous program, or upload a balance sheet. The assistant helps you step by step."),
      actions: [{ label: tr("<trn-setup-list-import-action>", "Start the import"), ...login("import") }],
    });
  }
  // EMTA over X-tee: Trivis's side is a representative verified with eID (backlogin
  // knows). Estonian companies only, and only once backlogin reports it.
  if (s.emta && (!country || country === "EE")) {
    drafts.push({
      key: "emta",
      title: tr("<trn-setup-list-emta>", "Connect EMTA"),
      done: !!s.emta.done,
      minutes: 3,
      text: tr("<trn-setup-list-emta-text>", "Verify yourself with an ID card as the company's representative, so Trivis can send the VAT return and the TSD to EMTA. In e-MTA, give Trivis the right to send data over X-tee."),
      actions: [{ label: tr("<trn-setup-list-emta-action>", "Verify with an ID card"), ...login("manage-organization/members#eid") }],
    });
  }
  // The bank account has its number (the item above, for invoices) but no ledger account
  // yet: the same fact Overview's cash tile shows as a dash. The text sends an importing
  // company to its import first: the ledger account an import brings is the one to choose,
  // not a new one made before it.
  if (s.bank_account.done && s.bank_account.linked !== undefined) {
    drafts.push({
      key: "bank-ledger",
      title: tr("<trn-setup-list-bank-ledger>", "Bank account in the ledger"),
      done: s.bank_account.linked,
      minutes: 1,
      text: [
        tr("<trn-setup-list-bank-ledger-text>", "Choose the ledger account your bank account {iban} posts to. Until then its money is not in the figures on Overview and its statement lines cannot be entered.")
          .replace("{iban}", s.bank_account.iban ?? ""),
        importDone ? "" : tr("<trn-setup-list-bank-ledger-import-first>", "If you are importing your books from another program, do the import first: the bank's ledger account is then there to choose."),
        booksImported
          ? tr("<trn-import-period-warning>", 'Statement lines of the imported period are already in your books through the import. Do not match them to invoices, and switch off "{setting}" before you choose the ledger account.')
            .replace("{setting}", tr("<trn-auto-book>", "Book certain matches automatically"))
          : "",
      ].filter(Boolean).join(" "),
      actions: [
        {
          label: tr("<trn-setup-list-bank-ledger-action>", "Choose the ledger account"),
          ...page("settings", s.bank_account.bank_id ? `banks/${s.bank_account.bank_id}/edit` : "banks"),
        },
        // The switch the warning names is on the payments settings page.
        ...(booksImported ? [{ label: tr("<trn-import-period-warning-settings>", "Open payment settings"), ...page("payments", "settings") }] : []),
      ],
    });
  }
  drafts.push(
    {
      key: "statement",
      title: tr("<trn-setup-list-statement>", "Bank statement"),
      done: !!s.statement?.done,
      minutes: 3,
      text: tr("<trn-setup-list-statement-text>", "Upload a statement and Trivis matches the payments to your invoices."),
      actions: [{ label: tr("<trn-setup-list-statement-action>", "Upload a statement"), ...page("payments", "statements/import") }],
    },
    {
      key: "bank-link",
      title: tr("<trn-setup-list-connect-bank>", "Connect your bank"),
      done: !!s.bank_link?.done,
      hint: tr("<trn-setup-list-days>", "a few days"),
      text: tr("<trn-setup-list-connect-bank-text>", "Statements arrive by themselves and you send payments straight from Trivis. It needs an agreement with your bank."),
      // LHV can be connected now; a host with the banks' pictures lists the others as coming.
      extra: "banks",
      actions: [{ label: tr("<trn-setup-list-bank-link-action>", "See how it works"), ...page("payments", "settings") }],
    },
    {
      key: "einvoice",
      title: tr("<trn-setup-list-einvoice>", "E-invoices"),
      done: !!s.einvoice?.done,
      minutes: 5,
      text: tr("<trn-setup-list-einvoice-text>", "Send and receive e-invoices through Billberry."),
      actions: [{ label: tr("<trn-setup-list-einvoice-action>", "Connect Billberry"), ...page("settings", "e-invoice") }],
    },
    firm
      ? {
          key: "companies",
          title: tr("<trn-setup-list-companies>", "Add your clients' companies"),
          done: !!s.companies?.done,
          minutes: 2,
          text: tr("<trn-setup-list-companies-text>", "Each client is a company of its own under your firm."),
          actions: [{ label: tr("<trn-setup-list-companies-action>", "Add a company"), app: "login", path: "/app/new-organization" }],
        }
      : {
          key: "people",
          title: tr("<trn-setup-list-people>", "Invite your accountant or colleagues"),
          done: !!s.people?.done,
          minutes: 2,
          text: tr("<trn-setup-list-people-text>", "Send an invitation by email and choose what each person sees."),
          actions: [{ label: tr("<trn-setup-list-people-action>", "Send an invitation"), ...login("manage-organization/members#invite") }],
        },
    {
      key: "two-step",
      title: tr("<trn-setup-list-two-step>", "Two-step sign-in"),
      done: !!s.two_step?.done,
      minutes: 2,
      text: tr("<trn-setup-list-two-step-text>", "Add an authenticator app, so your account stays safe even if the password leaks."),
      actions: [{ label: tr("<trn-setup-list-two-step-action>", "Turn it on"), ...login("account?tab=security") }],
    },
    {
      key: "app",
      title: tr("<trn-setup-list-app>", "Trivis on your phone"),
      done: ticked.includes("app"),
      minutes: 1,
      manual: true,
      text: phoneCode
        ? tr("<trn-setup-list-app-text>", "Photograph a receipt and it is in the books. Scan the code with your phone.")
        : tr("<trn-setup-list-app-text-stores>", "Photograph a receipt and it is in the books. Get the app from your phone's store."),
      extra: "phone-app",
      actions: [
        // i18n-ignore: the stores' own names
        { label: "App Store", href: SETUP_APP_STORE_URL },
        // i18n-ignore: the stores' own names
        { label: "Google Play", href: SETUP_PLAY_STORE_URL },
      ],
    },
    {
      key: "panel",
      title: tr("<trn-setup-list-panel>", "Trivis in your browser's side panel"),
      done: ticked.includes("panel"),
      minutes: 1,
      manual: true,
      text: tr("<trn-setup-list-panel-text>", "The assistant sits beside you in your internet bank and in other programs too. For Chrome and Edge."),
      actions: [{
        label: tr("<trn-setup-list-panel-action>", "Add to the browser"),
        href: edge ? SETUP_EDGE_STORE_URL : SETUP_CHROME_STORE_URL,
        icon: edge ? "edge" : "chrome",
      }],
    },
  );

  const byKey = new Map(drafts.map((d) => [d.key, d]));
  const item = (key: SetupItemKey): SetupItem | null => {
    const d = byKey.get(key);
    if (!d) return null;
    const { minutes, ...rest } = d;
    return {
      ...rest,
      // Done wins over skipped: an item skipped and then done anyway counts as done.
      skipped: !d.done && !d.noSkip && skipped.includes(key),
      hint: d.hint ?? (minutes ? tr("<trn-setup-list-minutes>", "{n} min").replace("{n}", String(minutes)) : undefined),
      actions: d.actions ?? [],
    };
  };
  const pick = (...keys: SetupItemKey[]) => keys.map(item).filter((i): i is SetupItem => i !== null);
  // In the order a new company meets them: sending invoices, the money arriving in the bank,
  // the books, the company and its people (Jaak, 2026-12-09). Within a group the one that
  // matters first comes first. The phone app and the side panel are not setting up, so they
  // come last, and count in the ring all the same.
  const groups: SetupGroup[] = [
    { key: "invoices", label: tr("<trn-setup-list-group-invoices>", "Invoices"), items: pick("bank", "logo", "mailbox", "einvoice") },
    { key: "bank", label: tr("<trn-setup-list-group-bank>", "Bank"), items: pick("bank-link", "bank-ledger", "statement") },
    { key: "books", label: tr("<trn-setup-list-group-books>", "Bookkeeping"), items: pick("import", "emta") },
    { key: "company", label: tr("<trn-setup-list-group-company>", "Company and people"), items: pick("plan", "people", "companies", "two-step") },
    { key: "more", label: tr("<trn-setup-list-group-more>", "Trivis at hand"), items: pick("app", "panel") },
  ];
  const all = groups.flatMap((g) => g.items);
  const left = all.filter((i) => !i.done && !i.skipped);
  const done = all.filter((i) => i.done).length;
  return {
    groups,
    all,
    done,
    total: all.length - all.filter((i) => i.skipped).length,
    left,
    next: left[0] ?? null,
    finished: left.length === 0,
  };
}

/** What changed between two reads of the list, for the notice beside a closed list. */
export interface SetupProgress {
  /** Items done now that were not before, in list order. */
  newlyDone: SetupItem[];
}

/** `before` is the done keys of the read before this one (the cookie keeps them across apps). */
export function setupProgress(before: readonly string[], list: SetupList): SetupProgress {
  return { newlyDone: list.all.filter((i) => i.done && !before.includes(i.key)) };
}

/** An import is under way or waits for the person: its two reads are worth repeating on a change. */
export function setupImportInPlay(facts: Pick<SetupFacts, "books" | "files">): boolean {
  const books = facts.books;
  if (books === "running" || books === "needs_mapping" || books === "needs_attention") return true;
  const page = facts.files?.page ?? {};
  const done = Array.isArray(page.done) ? (page.done as string[]) : [];
  const started = facts.files?.source !== "merit" && (!!page.opening || done.length > 0);
  return started && !done.includes("finish");
}

/** What a read of the list settles. */
export interface SetupOutcome {
  /** Remember the company as finished: nothing is asked for it again. */
  finished: boolean;
  /** Keep this read's items and done items as the next read's "before". */
  record: boolean;
  /** Worth a notice beside a closed list. */
  newlyDone: SetupItem[];
}

/**
 * `whole`: every fact the list is built from has been read (the status in this round, the
 * rest in this round or an earlier one of this page). A list built without one of them
 * is short of that fact's items: it must not be remembered as finished (the pay step
 * would never come back), nor as a "before", or the item would be announced as done the
 * moment its read works again. `before` is the done keys of the last whole read, null
 * when there was none (a company seen for the first time announces nothing).
 */
export function setupOutcome(list: SetupList, whole: boolean, before: readonly string[] | null): SetupOutcome {
  return {
    finished: whole && list.finished,
    record: whole,
    newlyDone: whole && before ? setupProgress(before, list).newlyDone : [],
  };
}

/** A change in the company's data reads again once things have been quiet this long, */
export const SETUP_CHANGE_PAUSE_MS = 1_500;
/** at most this often, */
export const SETUP_CHANGE_MIN_MS = 20_000;
/** and no later than this after the first change not read yet, however steady the stream. */
export const SETUP_CHANGE_MAX_WAIT_MS = 30_000;

/**
 * How long to wait before reading, asked again at every change. `readAt` is the last
 * read's start, `since` the first change that has not been read yet.
 */
export function setupChangeDelay(now: number, readAt: number, since: number): number {
  const earliest = readAt + SETUP_CHANGE_MIN_MS;
  const quiet = now + SETUP_CHANGE_PAUSE_MS;
  const latest = Math.max(earliest, since + SETUP_CHANGE_MAX_WAIT_MS);
  return Math.max(0, Math.min(Math.max(earliest, quiet), latest) - now);
}
