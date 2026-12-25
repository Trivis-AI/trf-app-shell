# trf-app-shell — agent notes

`@trf/app-shell` is the shared shell for the tenant-facing apps: sidebar, discovery-driven menu,
desktop breadcrumb bar, theme switch. It is a **library**, not an app. There is no `index.html`
and no entry stylesheet here; the consuming app owns the Tailwind and token wiring described in
`node_modules/@trf/ui2/docs/for-consuming-apps.md`.

Tom owns this repo's chrome and its release cadence. Check with him before changing anything in
`AppShellLayout.tsx` beyond an additive prop.

## Design system — @trf/ui2

Before writing any UI here:

1. Read `node_modules/@trf/ui2/docs/STRUCTURE.json`, the manifest. Load only the doc you need.
2. Must-read first: `node_modules/@trf/ui2/docs/13-ai-coding-guidelines.md`.
   This repo *implements* much of `17-app-layout-conventions.md`, so read that one too before
   touching navigation chrome.
3. Use components from `@trf/ui2`. Search the barrel first; never recreate Button, Input, Dialog,
   Select, Checkbox or Table.
4. Colours, radii and fonts come from tokens only (`03-design-tokens.md`). No raw Tailwind palette
   colours, no off-scale sizes.
5. Icons: Lucide only (`05-iconography.md`). Test light and dark.
6. Before committing, run the consumer check from a trf-ui2 checkout:
   `node ../trf-ui2/scripts/check-consumer.mjs .`

## Two things this repo owns for the whole suite

**The `.dark` class.** `useColorMode` in `src/appearance.ts` toggles `dark` on `<html>`, and that is the only
thing that makes the design system's dark theme activate anywhere: `tokens.css` redefines its
values under `.dark`, and each app declares
`@custom-variant dark (&:where(.dark, .dark *))` so `dark:` utilities resolve against the same
class. An app that does not mount `AppShellLayout` has no theme toggle and is light-only by
default. frontsupport is the standing example, and its stylesheet was missing the variant line
too, which produced light tokens with dark-mode colours on top for anyone on a dark OS.

**Way-finding.** Since v0.29.0 the desktop breadcrumb bar is rendered here, which is why doc 17
§2 bans inline back links in pages: this repo provides the alternative. `ShellCrumb`,
`ShellBarActions` and `ShellBarMeta` are the seams pages use (plus `ShellBarUnpinned` and
`ShellBarHidden`, which let the bar scroll away or drop it for a page). If you remove or rename them,
every consuming app loses its page actions, so treat them as public API.

## Live changes (src/live)

The shell keeps one server-sent-events stream per tab to the discovery service
(`GET /v1/changes/stream` on services), which forwards the organisation's audit events as change
identities: service, entity type, entity id, action, and the writer's relation to this person
(self, agent, other). No values. `LiveChangesProvider` is mounted around `{children}` in
`AppShellLayout` with the renewing org token; pages call `useLiveChanges({ entityTypes, onChange })`
and refetch what they show, and announce their own writes with `markOwnWrite(entityType, id)`
before sending them so those refresh without the "changed elsewhere" glow. The glow itself is the
design system's (`ServerDataTable` `liveChange` prop, `useChangeHighlight`).

Behaviour to keep: `ready` and `resync` ask every registration to refetch once; a batch is at most
one delivery per 500 ms per registration; 45 s without a message (heartbeats come every 25 s)
reconnects; `expired` reconnects when the token hook delivers a new one; 401/403/404/503 retry once a
minute, other failures with a 1 s to 30 s backoff. The pure parts (SSE parser, own-write window,
coalescer, backoff) are in `src/live/core.ts` with node tests: `node --test src/live/core.test.ts`.

## The AI panel (src/panel)

frontai's `/app/:slug/panel` route in an iframe docked at the right of the shell, pushing the
page; the AI app itself and the login app get no panel. Plan and contracts:
`documentation/AI-SIDEPANEL-PLAN.md` (sections 3, 4 and track 2 of section 6). `protocol.ts` is
the wire shape both sides import (frontai through this package): marker, version, connection id
minted by the host on every iframe load, `init` and `ready` handshake, no credential on the
bridge. `AiPanel.tsx` holds the hook, the button (top bar, after the page's actions, ⌘J) and the
frame (width animates like the sidebar, iframe anchored right, drag handle with a shield, snap
closed under 280 px, big chat past the maximum). `panelState.ts` keeps width and the menu flag in
the apex cookie `trf-ai-panel` for a year, so every app shares them, and open in the session
cookie `trf-ai-panel-open`, which the host writes only while the panel reports a conversation in
this tab (the panel's `conversation` message): an idle panel stays across client-side routes
inside one app and is gone on the next full load. The panel URL comes from discovery
`base_urls["ai-ui"]` (services keys `base_urls` by service definition key, not by app id);
`VITE_AI_PANEL_URL` overrides it in local development. The host checks the panel's `ready`
against its own token's account and org ids and sends nothing to a panel that does not match.
A panel restored open from that cookie closes again if the panel's first `conversation` says it
holds none (a conversation gone stale, another tab's); a toggle of the person's own ends that rule.
After `ready`, and on every route change, the host posts `context`: the app id, the route without
the `/app/:slug` prefix and the entity the route names (`pageEntity.ts`, a per-app table of id
positions, UUID or number only), with a version that only grows; the panel's starter chips follow
it (`documentation/AI-PANEL-ACTIONS.md`). Pages add to it with `useAiPageContext({ page, entity,
list, selected })` (`pageContext.tsx`; the shell provides the store around the page): the page's
own key, the record, the list's type, filters, visible ids and total, and the selected ids. Ids and
filter values only, never row data. Declared changes reach the panel debounced (200 ms); at send
time the panel posts `context-request` and the host answers `context-snapshot` from the latest
committed declaration (`pageCompose.ts`, pure and node-tested: a declaration made on another
pathname is ignored, an empty selection is left out). Pages also say what they can do for the
panel: `useAiPageActions({ approve_purchase_invoices: (req) => ... })` registers an async handler
per action type on the current pathname (the types travel in the context as `actions`); the panel's
`action-request` (records with the AI's proposed verdict and reason, bounded and plain in
`hostActions.ts`, node-tested) runs the handler the page registered, one at a time, and its
promise, the outcome per record, goes back as `action-result` (`done`, `cancelled`, or
`unsupported`, `busy`, `failed` from the host itself). The handler shows the page's own dialog and
the person decides there under their own token; the host never calls a backend for the panel. The
panel's `navigate` (a route of ours, in this app or another) runs through `onNavigate`, which
`AppShellLayout` fills: the router for this app, discovery's base URL for another, the org prefix
added. `PanelMenuFit` (inside the SidebarProvider) collapses the
left menu to its rail when the docked panel would push the page under 720 px, remembers that in
the cookie's third field (`open.width.menu`) and expands the menu again when the panel closes,
unless the person changed the menu by hand meanwhile; it reads the menu's real width from ui2
7.23.0's `useSidebar().width`, which is user-adjustable there. The protocol also carries a look at the web page in the browser tab (`look`,
`look-progress`, `look-result`, `point-result` from the host; `look-request`, `look-end`,
`look-follow`, `point` from the panel, `look-changed` from the host: a look lists the page's
controls by number, `point` asks the host to ring one of them, nothing pressed, and while the
panel follows a tab the host says when its page changed so the panel can look again;
extension `docs/PLAN.md` section 10), and known flows (`flows`, `flow-progress`, `flow-result`
from the host; `flow-run`, `flow-stop` from the panel: on a site the extension has a flow for,
the panel names it by id and the extension presses its own fixed list of controls in the tab;
the panel never says what to press), and the site in the tab (`site` from the host: host name,
title and a small inline icon, as Chrome holds them, so the panel can name the site and offer
what makes sense there; nothing is read from the page for it), and the company the chat is in
(`company` from the host: whether it takes a pick here; `company-pick` from the panel: another
of the person's companies, by slug and id; extension docs/PLAN.md section 11). The extension
has no sign-in of its own (extension DECISIONS.md D41): with no company known it sends `init`
with an empty slug, and the panel says in `ready` which company it is in, or in `reset` why
there is none (`signed-out`, `no-company`, `unreachable`). Its "Sign out" loads the panel's
sign-out page, which answers `reset` too (`signed-out`, `sign-out-failed`). Only the Chrome extension's host speaks it: the shell never
sends `look`, so the App panel has no eye. `look-result` carries the read as a Blob beside its
fields; the bridge's 64 KB bound counts the fields and `parseHostMessage` bounds the Blob by its
kind (`AI_LOOK_MAX_TEXT_BYTES`, `AI_LOOK_MAX_FILE_BYTES`). Tests: `node --test
src/panel/*.test.ts`.

## The setup list (src/setup)

A new company's setup list ("Sea Trivis valmis") lives in the top bar of every app as a chip
with a ring ("Seadistus 4/12") that opens the list in a popover; on a phone, where the top bar
is not drawn, the ring alone sits in the mobile bar before the menu button. Jaak chose this
place from three (2026-12-21, after Iris's feedback that the list on Overview was easy to
lose). Who gets it: an owner or admin of a company made in the last thirty days, until every
item is done or skipped.

- `setupItems.ts` (pure, node-tested): `buildSetupList` is the one place that says which
  items there are, which are done, where each leads and what it says. The login app's
  Overview builds from the same function (it is exported), so the two cannot disagree.
- `setupCookie.ts` (pure, node-tested): the apex cookie `trf-setup`, the newest sixteen
  companies (an accounting firm sets up several at once) as
  `org8.flags.items.done.skipped.ticked` joined by `~`, about 620 bytes at the most. Items
  travel as bit masks over `SETUP_KEYS`, which is append only and holds at most 31 keys. A
  new item needs a new key at the end of that table (a test fails otherwise). Apps run
  different shell releases against the one cookie, so a write passes other companies'
  entries through as text and keeps what it cannot read in its own (bits above its table,
  extra parts): an older shell must not erase what a newer one wrote.
- `setupStore.ts`: module state, like `shellText`. `useSetupController` (called once in
  `AppShellLayout`) reads backlogin with the org token: `/v1/setup/status`,
  `/v1/billing/plan`, `/v1/setup/import`, `/v1/setup/import-state`, and `/v1/account/profile`
  once. `useSetupList` is what the chip and pages read. It is null once
  the list is finished; `useSetupFinished(orgId)` says that it was.
- `SetupChip.tsx`: the chip, the popover and the notice beside a closed list.

When it reads, and what:

- On arrival, and when the window gets the focus back (at most every 10 s): everything.
- On the live changes stream (`SetupLiveRefresh`): the status alone, plus the import's two
  reads while an import is in play. After a 1.5 s pause, at most every 20 s, and no later
  than 30 s after the first change not read yet, so a steady stream (an import writing
  entries for minutes) neither floods backlogin nor puts the read off for good. The reads
  behind `/v1/setup/status` write no audit event (read in backlogin 2026-12-21), so a read
  does not feed the stream it listens to.
- While a company made a moment ago is still being prepared: the status alone, every 2 s
  for a minute, then every 15 s, for five minutes. A failed read there asks again too.
- Never on any other timer. No read at all until the org token is the company's on screen
  (after a switch of company the old token stays for a render).

Behaviour to keep: the list opens by itself the first time a company is seen and stays open
from page to page and app to app until the person closes it (the cookie's open flag); the
first close says once where it went; a step that gets done while the list is closed shows a
short notice with the next step (the cookie keeps the done items of the last whole read, so
this works across apps too); a finished list is remembered (cookie flag, and this origin's
`localStorage` `trf-setup-done:<orgId>`) and nothing is asked again. A company older than
thirty days costs no request at all: its age comes from the company list the shell reads
anyway (`rememberSetupCompanies`). What the person did (closed, skipped, ticked) is the
cookie's: every change is made to the cookie's marks, and coming back to the window takes
them over even when it is too soon to ask the server, so two tabs do not undo each other.

A read is "whole" when every fact the list is built from has been read (`setupOutcome`).
Only a whole read may mark the company finished or serve as the "before" of the next one:
a list built while `/billing/plan` failed lacks the pay step, and latching that would hide
the step for good.

Focus and layers (`SetupChip.tsx`): the cursor goes into a list the person opened and back
to the chip when they close it from the list or the chip; a list that opens or closes by
itself (arrival, another tab, Esc pressed in a page field) leaves the cursor where it is. A
list or notice that would appear while a modal layer is up (`pointer-events: none` on
`body`, Radix's sign) waits for it to go, or it would be the top layer above the dialog;
one already there stays under it, inert. Both are hidden while the AI panel's big chat
covers the page (`hide`).

Known limits, accepted for now:

- Finished is for good in that browser: a list finished early does not come back for a plan
  payment or a stopped import that starts later.
- The notice beside the closed list is a one-off bubble drawn here, not a ui2 component: it
  has to point at the chip, which ui2's `toast` cannot, and the shell cannot count on every
  app mounting a `Toaster`. If it stays it belongs in ui2.
- Five reads on arrival for a new company; folding plan, sign-in provider and import state
  into `/v1/setup/status` would make it one.
- The login app mounts the shell as `appId="portal"`; the store maps it to `"login"` for
  the list's own links.

Needs ui2 v7.44.0 or newer: the chip is a filled button and its `ProgressRing` uses
`tone="current"`, which is first there (`ProgressRing` and `SetupChecklist` with its
controlled `SetupChecklistItem` came in v7.38.0). An app on an older ui2 does not build
with this shell: bump ui2 first.

On a phone (below `md`) the list never opens by itself: it is open only once the person
has pressed the chip on that page (`phoneOpen` in setupStore.ts, not a mark), and a step's
button that leads to a page of the same app closes it. The cookie's open mark is left
alone there, so a wide window of the same browser goes on as before. The peer range is still `*`. Tests:
`node --test src/setup/*.test.ts`.

## Appearance and the first paint

`src/appearance.ts` owns light, dark, system and the palette: cookies `trf-theme`, `trf-palette`
and the `trf-palette-default-v1` marker on the apex, applied as `dark` and `theme-<palette>`
classes on `<html>`. Every app's `index.html` carries an inline `<head>` script that reads the
same cookies and sets the same classes before the first paint, so a cross-app load does not
flash light (`documentation/FRONTEND-MAP.md`, "Theme before the first paint"). If the cookie
names, values or classes change here, that snippet changes in every app too.

## Known drift

`trf-ui2-check` reports four raw `<button>` elements carrying their own classes in
`AppShellLayout.tsx` (run `npm run check:ui2` for where they are now). They are shell chrome rather than page
content, so replacing them with `Button` is a visual decision about the shell, not a mechanical
cleanup. Leave them until Tom decides.

The `@trf/ui2` devDependency pin is only for local typechecking; apps bring their own ui2
(the peer range is `*`). Since v0.39.0 the meta pill uses `bg-sunken`, a ui2 v7.11.0 token.
Tailwind drops an unknown utility silently, so an app on an older ui2 gets a pill with no
background: bump the ui2 and app-shell pins together.

## Working in parallel (adopted 2026-10-20)
Feature work happens in a task worktree, not in this primary checkout: `claude -w t<task>-<slug>` or
`../documentation/tools/wt.sh new <repo> <name>`. Land from the worktree: `git fetch origin && git rebase
origin/main && <build> && git push origin HEAD:main`, tag from there, prod via `git push origin
origin/main:trivis`. Never force-push main or trivis. Rules and setup: `../documentation/PARALLEL-WORK.md`.
