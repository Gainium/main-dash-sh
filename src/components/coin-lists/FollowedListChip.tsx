/**
 * Spec 406 — shown in place of the pair picker while a bot follows a coin
 * list: the list, its quote and pair count, and (when editing) Unlink.
 */
import { Link2, Unlink } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { InfoIcon, Tooltip } from "@/components/ui/tooltip";
import { useBuiltInCoinLists, useCoinLists } from "@/hooks/useCoinLists";
import { BUILTIN_LIST_PREFIX, type BotPairSource } from "@/types/coinLists";

interface FollowedListChipProps {
  source: BotPairSource;
  pairCount: number;
  /** Edit mode: offer Unlink (the bot keeps its current pairs). */
  onUnlink?: (() => void) | undefined;
}

export function FollowedListChip({
  source,
  pairCount,
  onUnlink,
}: FollowedListChipProps) {
  const { lists } = useCoinLists();
  const { builtIn } = useBuiltInCoinLists();
  const list = useMemo(() => {
    if (source.listId.startsWith(BUILTIN_LIST_PREFIX)) {
      const key = source.listId.slice(BUILTIN_LIST_PREFIX.length);
      const b = builtIn.find((x) => x.key === key);
      return b ? { name: b.name, quote: null as string | null } : null;
    }
    const l = lists.find((x) => x.id === source.listId);
    return l ? { name: l.name, quote: l.quote } : null;
  }, [source.listId, lists, builtIn]);
  const skipped = source.skipped?.filter((c) => !c.startsWith("*")) ?? [];

  return (
    <div className="space-y-xs">
      <div className="flex flex-wrap items-center gap-xs rounded-md border border-primary/40 bg-primary/5 px-sm py-xs text-sm">
        <Link2 className="h-4 w-4 shrink-0 text-primary" />
        <Link
          to="/coin-lists"
          className="truncate font-medium hover:underline"
          data-testid="followed-list-name"
        >
          {list?.name ?? "Coin list"}
        </Link>
        {list?.quote && (
          <span className="shrink-0 rounded bg-muted px-1 text-xs font-medium">
            {list.quote}
          </span>
        )}
        <span className="text-muted-foreground">
          {pairCount} pair{pairCount === 1 ? "" : "s"}
        </span>
        <Tooltip
          tooltip="The bot's pairs follow this list. Saved list changes update the bot; coins without a pair on this exchange are skipped, and deals already open on a removed pair keep running."
          tooltipURL="/help/coin-lists"
        >
          <InfoIcon />
        </Tooltip>
        {onUnlink && (
          <button
            type="button"
            onClick={onUnlink}
            className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground underline transition-colors hover:text-foreground"
          >
            <Unlink className="h-3 w-3" />
            Unlink
          </button>
        )}
      </div>
      {skipped.length > 0 && (
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <span>
            {skipped.length} coin{skipped.length === 1 ? "" : "s"} skipped
          </span>
          <Tooltip
            tooltip={`Not traded on this exchange at this quote, or over your plan's pairs limit: ${skipped.join(", ")}`}
          >
            <InfoIcon />
          </Tooltip>
        </div>
      )}
    </div>
  );
}

export default FollowedListChip;
