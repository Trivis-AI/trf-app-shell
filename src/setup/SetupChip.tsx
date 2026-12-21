// The setup list of a new company, in the top bar: a chip with a ring that opens the list
// in a popover under it (Jaak's choice of three places, 2026-12-21). It is there on every
// page of every app until the list is finished, so the list no longer depends on the
// person finding their way back to Overview. The data and the rules are setupStore.ts.

import * as React from "react";
import { X } from "lucide-react";
import {
  Badge, Button, Popover, PopoverAnchor, PopoverContent, PopoverTrigger, ProgressRing,
  SetupChecklist, SetupChecklistDone, SetupChecklistGroup, SetupChecklistItem, cn,
} from "@trf/ui2";
import { useLiveChanges } from "../live/liveChanges";
import { shellText } from "../shellText";
import type { SetupAction, SetupItem } from "./setupItems";
import { SETUP_DESKTOP_QUERY as DESKTOP_QUERY, setupDataChanged, useSetupList, type SetupListState } from "./setupStore";

function useDesktop(): boolean {
  return React.useSyncExternalStore(
    (fn) => {
      const mq = window.matchMedia(DESKTOP_QUERY);
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
}

/**
 * A modal layer of the page is up: a dialog, an open menu or select. Radix makes the
 * body inert for as long as one is (`pointer-events: none` on `body`), which is the one
 * sign of it a stranger to that layer can read.
 */
const modalLayerUp = () => document.body.style.pointerEvents === "none";

function useModalLayer(): boolean {
  return React.useSyncExternalStore(
    (fn) => {
      const seen = new MutationObserver(fn);
      seen.observe(document.body, { attributes: true, attributeFilter: ["style"] });
      return () => seen.disconnect();
    },
    modalLayerUp,
    () => false,
  );
}

/**
 * Whether to draw what the store wants drawn. Something that would appear while a modal
 * layer is up waits for it to go: appearing later it would be the top layer, so Esc
 * would go to it and not to the dialog, and a press on it would count as a press outside
 * the dialog and close that. What was there before the modal layer stays: Radix makes it
 * inert under the layer, and taking it away would make the list blink at every menu and
 * select the person opens.
 */
function useAppear(want: boolean, blocked: boolean): boolean {
  const [shown, setShown] = React.useState(false);
  const next = want && (shown || !blocked);
  if (next !== shown) setShown(next);
  return next;
}

/** The chip and its list carry this, so "the cursor is in the list" can be asked of the document. */
const OWN = { "data-setup-list": "" };
const cursorInList = () => !!document.activeElement?.closest("[data-setup-list]");

// The list stays open while the person works on the page: only its own close button, the
// chip or Esc shuts it.
const stay = { onInteractOutside: (e: Event) => e.preventDefault() };
// A notice appears and goes by itself: the cursor stays where the person has it.
const quiet = { ...stay, onOpenAutoFocus: (e: Event) => e.preventDefault(), onCloseAutoFocus: (e: Event) => e.preventDefault() };

function ActionButton({ s, action, main }: { s: SetupListState; action: SetupAction; main: boolean }) {
  const outside = !action.path;
  return (
    <Button asChild size="sm" variant={main ? "primary" : "secondary"}>
      <a
        href={s.href(action)}
        target={outside ? "_blank" : undefined}
        rel={outside ? "noreferrer" : undefined}
        // A page of the app on screen goes through its router; a modified click (a new tab) is the browser's.
        onClick={(e) => {
          if (!s.here(action) || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          s.go(action);
        }}
      >
        {action.label}
      </a>
    </Button>
  );
}

function Row({ s, item }: { s: SetupListState; item: SetupItem }) {
  return (
    <SetupChecklistItem
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{item.title}</span>
          {s.list?.next?.key === item.key && <Badge variant="secondary" className="shrink-0">{shellText("<trn-shell-setup-next>", "Next")}</Badge>}
        </span>
      }
      hint={item.hint}
      open={s.openItem === item.key}
      onOpenChange={(open) => s.setOpenItem(open ? item.key : null)}
    >
      <span>{item.text}</span>
      <span className="flex flex-wrap gap-2">
        {/* A store's own name on a button is a plain one: the main button is the item's own step. */}
        {item.actions.map((a, n) => <ActionButton key={a.path ?? a.href} s={s} action={a} main={n === 0 && !item.manual} />)}
        {item.manual && (
          <Button size="sm" variant="ghost" onClick={() => s.tick(item.key, true)}>
            {shellText("<trn-mark-complete>", "Mark complete")}
          </Button>
        )}
        {!item.noSkip && (
          <Button size="sm" variant="ghost" onClick={() => s.skip(item.key)}>
            {shellText("<trn-setup-skip>", "Skip for now")}
          </Button>
        )}
      </span>
    </SetupChecklistItem>
  );
}

/**
 * The chip and its list. `compact` is the mobile bar's: the ring alone, and a list that
 * opens only when the person presses it (setupStore's `phoneOpen`). Both bars are in
 * the page at once and one is hidden by its breakpoint, so each chip draws itself only
 * where its bar shows, and there is one open list, not two. `hide` takes the list and
 * the notice away while the chip's bar is not on screen (the AI panel's big chat covers
 * the page): they are drawn outside the bar and would hang over the chat with nothing to
 * point at.
 */
export function SetupChip({ compact = false, lang, hide = false }: { compact?: boolean; lang?: string; hide?: boolean }) {
  const s = useSetupList({ lang });
  const desktop = useDesktop();
  const modal = useModalLayer();
  const list = s?.list;
  const mine = !!s && !!list && compact !== desktop && !hide;
  const listShown = useAppear(mine && !!s?.open, modal);
  const noteShown = useAppear(mine && !!s?.note && !s?.open, modal);
  // Whose doing the next opening and the last closing were: the cursor goes into a list
  // the person opened and back to the chip when they close it from the list or the chip.
  // A list that opens or closes by itself (on arrival, from another tab, behind a dialog)
  // leaves the cursor in the field they are typing in.
  const byPerson = React.useRef(false);
  const giveBack = React.useRef(false);
  if (!s || !list || compact === desktop) return null;

  const count = { done: String(list.done), total: String(list.total) };
  const label = shellText("<trn-shell-setup-chip-label>", "Setup list, {done} of {total} done").replace("{done}", count.done).replace("{total}", count.total);
  const title = shellText("<trn-setup-list-title>", "Finish setting up Trivis");
  // The button says it: the ring is its picture. The chip is a filled button, so that a
  // new company's person sees it (Jaak's choice of four looks, 2026-12-21), and the ring
  // takes the button's text colour.
  const ring = <ProgressRing value={list.total > 0 ? list.done / list.total : 0} size={18} thickness={3} tone="current" aria-hidden="true" />;
  // A notice points at the chip: a ring around it, clear of the fill.
  const pointed = noteShown && "ring-2 ring-primary ring-offset-2 ring-offset-background";
  const setOpen = (open: boolean) => {
    if (open) byPerson.current = true;
    else giveBack.current = cursorInList();
    s.setOpen(open);
  };

  return (
    <Popover open={noteShown} onOpenChange={(open) => { if (!open) s.dismissNote(); }}>
      <PopoverAnchor asChild>
        <span className="inline-flex shrink-0">
          <Popover open={listShown} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              {compact ? (
                <Button {...OWN} size="icon" variant="primary" aria-label={label} title={label} className={cn("size-10 shrink-0", pointed)}>
                  {ring}
                </Button>
              ) : (
                <Button {...OWN} size="sm" variant="primary" className={cn(pointed)}>
                  {ring}
                  {shellText("<trn-shell-setup-chip>", "Setup {done}/{total}").replace("{done}", count.done).replace("{total}", count.total)}
                </Button>
              )}
            </PopoverTrigger>
            <PopoverContent
              {...OWN}
              aria-label={title}
              align="end"
              sideOffset={8}
              collisionPadding={12}
              {...stay}
              onOpenAutoFocus={(e) => { if (!byPerson.current) e.preventDefault(); byPerson.current = false; }}
              onCloseAutoFocus={(e) => { if (!giveBack.current) e.preventDefault(); giveBack.current = false; }}
              className="max-h-[min(40rem,calc(100dvh-9rem))] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto p-5"
            >
              <SetupChecklist
                title={title}
                description={shellText("<trn-shell-setup-when>", "Take it up when you have the time.")}
                done={list.done}
                total={list.total}
                action={
                  <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label={shellText("<trn-close>", "Close")} title={shellText("<trn-close>", "Close")} onClick={() => setOpen(false)}>
                    <X className="size-4" />
                  </Button>
                }
              >
                {list.groups.map((g) => {
                  const todo = g.items.filter((i) => !i.done && !i.skipped);
                  const done = g.items.filter((i) => i.done);
                  if (todo.length === 0 && done.length === 0) return null;
                  return (
                    <SetupChecklistGroup key={g.key} label={g.label}>
                      {todo.map((i) => <Row key={i.key} s={s} item={i} />)}
                      <SetupChecklistDone label={shellText("<trn-done>", "Done")} items={done.map((i) => i.title)} />
                    </SetupChecklistGroup>
                  );
                })}
              </SetupChecklist>
            </PopoverContent>
          </Popover>
        </span>
      </PopoverAnchor>
      {/* Beside the closed list: where it went (once), or what got done and what is next. */}
      <PopoverContent
        aria-label={label}
        side="bottom"
        align="end"
        sideOffset={10}
        collisionPadding={12}
        {...quiet}
        className="flex w-72 flex-col gap-2 border-transparent bg-foreground p-3 text-sm text-background"
      >
        <span role="status">
          {s.note?.kind === "where" && shellText("<trn-shell-setup-here>", "The list is here. Open it from here when you want to go on.")}
          {s.note?.kind === "next" && (s.note.next
            ? shellText("<trn-shell-setup-done-next>", "Done: {done}. Next step: {next}.").replace("{done}", s.note.done.title).replace("{next}", s.note.next.title)
            : shellText("<trn-shell-setup-done-one>", "Done: {done}.").replace("{done}", s.note.done.title))}
        </span>
        <span className="flex gap-2">
          {s.note?.kind === "next" && s.note.next && (
            <Button size="sm" variant="secondary" className="text-foreground" onClick={() => setOpen(true)}>
              {shellText("<trn-shell-setup-open>", "Open the list")}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-background hover:bg-background/15 hover:text-background" onClick={s.dismissNote}>
            {shellText("<trn-understood>", "Got it")}
          </Button>
        </span>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Reads the list again when the company's data changed: a step is usually done by saving
 * something. Mounted inside the shell's LiveChangesProvider; it draws nothing.
 */
export function SetupLiveRefresh() {
  const live = useSetupList() !== null;
  useLiveChanges({ entityTypes: ["*"], onChange: setupDataChanged, enabled: live });
  return null;
}
