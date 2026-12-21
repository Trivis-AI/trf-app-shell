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
import { setupDataChanged, useSetupList, type SetupListState } from "./setupStore";

/** The desktop top bar is drawn from this width (Tailwind's `md`), the mobile bar below it. */
const DESKTOP_QUERY = "(min-width: 768px)";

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

// The list stays open while the person works on the page: only its own close button, the
// chip or Esc shuts it. Opening by itself must not pull the cursor out of what they are doing.
const stay = {
  onInteractOutside: (e: Event) => e.preventDefault(),
  onOpenAutoFocus: (e: Event) => e.preventDefault(),
};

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
 * The chip and its list. `compact` is the mobile bar's: the ring alone. Both bars are in
 * the page at once and one is hidden by its breakpoint, so each chip draws itself only
 * where its bar shows, and there is one open list, not two.
 */
export function SetupChip({ compact = false, lang }: { compact?: boolean; lang?: string }) {
  const s = useSetupList({ lang });
  const desktop = useDesktop();
  const list = s?.list;
  if (!s || !list || compact === desktop) return null;

  const count = { done: String(list.done), total: String(list.total) };
  const label = shellText("<trn-shell-setup-chip-label>", "Setup list, {done} of {total} done").replace("{done}", count.done).replace("{total}", count.total);
  const ring = <ProgressRing value={list.total > 0 ? list.done / list.total : 0} size={18} thickness={3} aria-label={label} />;
  const noteOpen = !!s.note && !s.open;

  return (
    <Popover open={noteOpen}>
      <PopoverAnchor asChild>
        <span className="inline-flex shrink-0">
          <Popover open={s.open} onOpenChange={s.setOpen}>
            <PopoverTrigger asChild>
              {compact ? (
                <Button size="icon" variant="ghost" aria-label={label} title={label} className={cn("size-10 shrink-0", noteOpen && "ring-2 ring-primary")}>
                  {ring}
                </Button>
              ) : (
                <Button size="sm" variant="secondary" className={cn(noteOpen && "ring-2 ring-primary")}>
                  {ring}
                  {shellText("<trn-shell-setup-chip>", "Setup {done}/{total}").replace("{done}", count.done).replace("{total}", count.total)}
                </Button>
              )}
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={8}
              collisionPadding={12}
              {...stay}
              className="max-h-[min(40rem,calc(100dvh-9rem))] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto p-5"
            >
              <SetupChecklist
                title={shellText("<trn-setup-list-title>", "Finish setting up Trivis")}
                description={shellText("<trn-shell-setup-when>", "Take it up when you have the time.")}
                done={list.done}
                total={list.total}
                action={
                  <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label={shellText("<trn-close>", "Close")} title={shellText("<trn-close>", "Close")} onClick={s.close}>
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
        side="bottom"
        align="end"
        sideOffset={10}
        collisionPadding={12}
        {...stay}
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
            <Button size="sm" variant="secondary" className="text-foreground" onClick={() => s.setOpen(true)}>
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
