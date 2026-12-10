/**
 * Spec 404 — "Add from list" in the bot form's pair picker.
 *
 * Adds, for each coin of the chosen list, the pair on the bot's exchange with
 * the list's own quote when it has one, else the quote the bot's pairs already
 * use (else USDT, else the most common quote). A quote the form fixes wins.
 * The pairs are copied: the bot does not follow later list edits, unless the
 * user picks "Follow" on a list (spec 406), which links the bot to it.
 * Blacklisted coins and coins with no such pair are skipped and reported.
 */
import { BetaJoinLink } from '@/components/beta/BetaJoinLink';
import { useBetaFeatureGate } from '@/hooks/useBetaProgram';
import { ChevronDown, Link2 } from "lucide-react";
import { useContext, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BotFormQueryContext } from "@/features/bots/widgets/BotForm/providers/BotFormQueryProvider";
import {
  useBlacklistedCoins,
  useBuiltInCoinLists,
  useCoinLists,
} from "@/hooks/useCoinLists";
import { toast } from "@/lib/toast";
import { pairsForList } from "@/components/coin-lists/pairsForList";
import { BUILTIN_LIST_PREFIX } from "@/types/coinLists";
import { InfoIcon, Tooltip } from "@/components/ui/tooltip";

interface AddFromListMenuProps {
  /** Selection symbols currently on the bot. */
  selected: string[];
  /** The quote every pair must share, when the form already fixes one. */
  anchorQuote?: string | undefined;
  /** Bulk add (the picker's own); returns an error message when refused. */
  onAdd: (symbols: string[]) => string | undefined;
  /**
   * Spec 406: link the bot to a list. Receives the list id (`builtin:<key>`
   * for built-ins) and the pairs it resolves to here, as a preview.
   */
  onFollow?: ((listId: string, symbols: string[]) => void) | undefined;
}

type Source = {
  key: string;
  name: string;
  coins: string[];
  quote?: string | null;
  /** Built-in lists span every exchange: coins absent here are expected. */
  builtIn?: boolean;
};

const listCoins = (l: string[], max = 8) =>
  l.length > max
    ? `${l.slice(0, max).join(", ")} +${l.length - max}`
    : l.join(", ");

export function AddFromListMenu({
  selected,
  anchorQuote,
  onAdd,
  onFollow,
}: AddFromListMenuProps) {
  const [open, setOpen] = useState(false);
  const query = useContext(BotFormQueryContext);
  const items = query?.pairItems ?? [];
  const { lists } = useCoinLists();
  const { builtIn } = useBuiltInCoinLists();
  const blacklisted = useBlacklistedCoins();
  // Coin Lists is a beta (main-app spec 395): members get the menu, the
  // rest a link to join it while it is public.
  const gate = useBetaFeatureGate('coinLists');

  const mine: Source[] = useMemo(
    () =>
      lists
        .filter((l) => l.role !== "blacklist" && l.coins.length)
        .map((l) => ({
          key: l.id,
          name: l.name,
          coins: l.coins.map((c) => c.asset),
          quote: l.quote,
        })),
    [lists],
  );

  const apply = (src: Source) => {
    const r = pairsForList(
      src.coins,
      items,
      selected,
      blacklisted,
      anchorQuote,
      src.quote ?? undefined,
    );
    if (r.add.length) {
      const err = onAdd(r.add);
      if (err) {
        toast.error(err);
        return;
      }
    }
    const notes = [
      r.missing.length && !src.builtIn
        ? `${r.missing.length} without a ${r.quote} pair here: ${listCoins(r.missing)}`
        : "",
      r.skipped.length
        ? `${r.skipped.length} blacklisted: ${listCoins(r.skipped)}`
        : "",
    ].filter(Boolean);
    const head = r.add.length
      ? `Added ${r.add.length} pair${r.add.length === 1 ? "" : "s"} from "${src.name}"`
      : `No new pairs from "${src.name}"`;
    (r.add.length ? toast.success : toast.info)(
      notes.length ? `${head} · ${notes.join(" · ")}` : head,
    );
  };

  const follow = (src: Source, listId: string) => {
    setOpen(false);
    // Same quote rule as the server: the list's, else the bot's pairs'.
    const { quote } = pairsForList(
      src.coins,
      items,
      selected,
      blacklisted,
      anchorQuote,
      src.quote ?? undefined,
    );
    // The list replaces the bot's pairs, so resolve it from scratch.
    const r = pairsForList(src.coins, items, [], blacklisted, quote);
    if (!r.add.length) {
      toast.error(`No coin of "${src.name}" trades here at ${r.quote}`);
      return;
    }
    onFollow?.(listId, r.add);
  };

  /** The per-list Follow button (stops the row's own "add" action). */
  const followButton = (src: Source, listId: string) =>
    onFollow ? (
      <button
        type="button"
        aria-label={`Follow ${src.name}`}
        title="Follow this list"
        className="ml-1 shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          follow(src, listId);
        }}
      >
        <Link2 className="h-3.5 w-3.5" />
      </button>
    ) : null;

  if (gate === 'join')
    return <BetaJoinLink featureKey="coinLists" label="Add from list" />;
  if (gate !== 'allowed') return null;
  return (
    <span className="inline-flex items-center gap-1">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-0.5 underline transition-colors hover:text-foreground"
          >
            Add from list
            <ChevronDown className="h-3 w-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          collisionPadding={12}
          className="w-64 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto"
        >
          {mine.length > 0 && (
            <>
              <DropdownMenuLabel>My lists</DropdownMenuLabel>
              {mine.map((s) => (
                <DropdownMenuItem key={s.key} onSelect={() => apply(s)}>
                  <span className="truncate">{s.name}</span>
                  {s.quote && (
                    <span className="ml-1.5 shrink-0 rounded bg-muted px-1 text-xs font-medium text-foreground">
                      {s.quote}
                    </span>
                  )}
                  <span className="ml-auto pl-2 text-muted-foreground">
                    {s.coins.length}
                  </span>
                  {followButton(s, s.key)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel>Built-in</DropdownMenuLabel>
          {builtIn.map((b) => (
            <DropdownMenuItem
              key={b.key}
              disabled={!b.coins.length}
              onSelect={() =>
                apply({
                  key: b.key,
                  name: b.name,
                  coins: b.coins,
                  builtIn: true,
                })
              }
            >
              <span className="truncate">{b.name}</span>
              <span className="ml-auto text-muted-foreground">
                {b.coins.length}
              </span>
              {followButton(
                { key: b.key, name: b.name, coins: b.coins, builtIn: true },
                `${BUILTIN_LIST_PREFIX}${b.key}`,
              )}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/coin-lists">Manage lists…</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip
        tooltip={
          onFollow
            ? "Click a list to copy its coins as pairs once. Click the link icon to follow it: the bot then takes its pairs from the list and updates when you save a list change."
            : "Click a list to copy its coins as pairs. Later list changes do not change the bot."
        }
        tooltipURL="/help/coin-lists"
      >
        <InfoIcon />
      </Tooltip>
    </span>
  );
}

export default AddFromListMenu;
