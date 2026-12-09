/**
 * Spec 404 — Coin lists page: the user's lists (one may be the blacklist)
 * and the built-in lists, both as card grids.
 */
import {
  Ban,
  Copy,
  Edit,
  Link2,
  ListFilter,
  MoreHorizontal,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import CoinChips from '@/components/coin-lists/CoinChips';
import CoinListForm, {
  type CoinListFormValue,
} from '@/components/coin-lists/CoinListForm';
import MainLayout from '@/components/layout/MainLayout';
import WidgetContainer from '@/components/layout/WidgetContainer';
import { Widget } from '@/components/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import EmptyState from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import {
  useBuiltInCoinLists,
  useCoinListMutations,
  useCoinLists,
} from '@/hooks/useCoinLists';
import { cn } from '@/lib/utils';
import {
  withPending,
  type BuiltInCoinList,
  type CoinList,
} from '@/types/coinLists';

type FormState =
  | { open: false }
  | { open: true; list?: CoinList; initial?: Partial<CoinListFormValue> };

const GRID = 'grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-md';
const CHIP_LIMIT = 10;

/** Name or any coin matches the search text. */
const matches = (q: string, name: string, coins: string[]) =>
  !q ||
  name.toLowerCase().includes(q) ||
  coins.some((c) => c.toLowerCase().includes(q));

const CoinLists = () => {
  const { lists: committedLists, isLoading } = useCoinLists();
  // Spec 406: show each list as last edited (pending edits included).
  const lists = useMemo(
    () => committedLists.map(withPending),
    [committedLists]
  );
  const pendingIds = useMemo(
    () => committedLists.filter((l) => l.pending).map((l) => l.id),
    [committedLists]
  );
  const { builtIn, isLoading: builtInLoading } = useBuiltInCoinLists();
  const { createList, updateList, deleteList, commitLists, discardLists } =
    useCoinListMutations();
  const [form, setForm] = useState<FormState>({ open: false });
  const [toDelete, setToDelete] = useState<CoinList | null>(null);

  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const hasBlacklist = lists.some((l) => l.role === 'blacklist');
  const shownLists = useMemo(
    () =>
      lists.filter((l) =>
        matches(
          q,
          l.name,
          l.coins.map((c) => c.asset)
        )
      ),
    [lists, q]
  );
  const shownBuiltIn = useMemo(
    () => builtIn.filter((b) => matches(q, b.name, b.coins)),
    [builtIn, q]
  );

  const openNew = (initial?: Partial<CoinListFormValue>) =>
    setForm({ open: true, ...(initial ? { initial } : {}) });

  const submit = async (v: CoinListFormValue) => {
    if (!form.open) return;
    if (form.list) {
      const wasBlacklist = form.list.role === 'blacklist';
      await updateList.mutateAsync({
        id: form.list.id,
        name: v.name,
        coins: v.coins,
        quote: v.quote ?? '',
        ...(v.blacklist
          ? { role: 'blacklist' as const }
          : wasBlacklist
            ? { clearRole: true }
            : {}),
      });
    } else {
      await createList.mutateAsync({
        name: v.name,
        coins: v.coins,
        role: v.blacklist ? 'blacklist' : null,
        source: 'manual',
        quote: v.quote,
      });
    }
    setForm({ open: false });
  };

  const listMenu = (list: CoinList) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0 shrink-0"
          aria-label="List actions"
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => setForm({ open: true, list })}>
          <Edit className="mr-2 h-4 w-4" />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            openNew({
              name: `${list.name} copy`,
              coins: list.coins.map((c) => c.asset),
              quote: list.quote,
            })
          }
        >
          <Copy className="mr-2 h-4 w-4" />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onSelect={() => setToDelete(list)}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const listCard = (list: CoinList) => {
    const isBlacklist = list.role === 'blacklist';
    return (
      <Card
        key={list.id}
        position={1}
        role="button"
        tabIndex={0}
        onClick={() => setForm({ open: true, list })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') setForm({ open: true, list });
        }}
        className={cn(
          'cursor-pointer transition-colors hover:bg-muted/40 flex flex-col',
          isBlacklist && 'ring-1 ring-destructive/60'
        )}
      >
        <div className="flex items-center gap-xs min-w-0">
          {isBlacklist && <Ban className="h-4 w-4 text-destructive shrink-0" />}
          <span className="font-medium truncate">{list.name}</span>
          {isBlacklist && (
            <Badge variant="destructive" className="shrink-0">
              Blacklist
            </Badge>
          )}
          {list.quote && (
            <Badge variant="secondary" className="shrink-0">
              {list.quote}
            </Badge>
          )}
          {list.pending && (
            <Tooltip tooltip="Edited and not saved yet: its bots keep the previous version until you save changes.">
              <Badge variant="warning" className="shrink-0">
                Unsaved
              </Badge>
            </Tooltip>
          )}
          <span className="ml-auto text-sm text-muted-foreground tabular-nums shrink-0">
            {list.coins.length}
          </span>
          {listMenu(list)}
        </div>
        <CoinChips coins={list.coins.map((c) => c.asset)} limit={CHIP_LIMIT} />
        {!!list.followers?.length && (
          <div className="mt-auto pt-xs flex items-center gap-1 text-xs text-muted-foreground">
            <Link2 className="h-3.5 w-3.5" />
            <Tooltip
              tooltip={`Bots following this list: ${list.followers
                .map((f) => f.name || f.id)
                .join(', ')}`}
            >
              <span>
                {list.followers.length} bot
                {list.followers.length === 1 ? '' : 's'}
              </span>
            </Tooltip>
          </div>
        )}
      </Card>
    );
  };

  const builtInCard = (b: BuiltInCoinList) => (
    <Card key={b.key} position={1} className="flex flex-col">
      <div className="flex items-center gap-xs min-w-0">
        <span className="font-medium truncate">{b.name}</span>
        <Tooltip tooltip={b.description}>
          <InfoIcon />
        </Tooltip>
        <span className="ml-auto text-sm text-muted-foreground tabular-nums shrink-0">
          {b.coins.length}
        </span>
        <Tooltip tooltip="Copy to my lists">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 shrink-0"
            aria-label={`Copy ${b.name} to my lists`}
            onClick={() => openNew({ name: b.name, coins: b.coins })}
          >
            <Copy className="h-4 w-4" />
          </Button>
        </Tooltip>
      </div>
      <CoinChips
        coins={b.coins}
        limit={CHIP_LIMIT}
        {...(b.key === 'tokenized-stocks'
          ? { assetClass: 'stock' as const }
          : {})}
      />
    </Card>
  );

  return (
    <MainLayout pageTitle="Coin lists" activePage="coin-lists">
      <WidgetContainer layout="none">
        <Widget>
          <div className="flex flex-wrap items-center gap-sm px-lg pt-lg">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search lists or coins"
                className="pl-9 h-9"
              />
            </div>
            <div className="ml-auto flex items-center gap-1">
              {pendingIds.length > 0 && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-9 px-3"
                    disabled={discardLists.isPending || commitLists.isPending}
                    onClick={() => discardLists.mutate(pendingIds)}
                  >
                    Discard
                  </Button>
                  <Tooltip tooltip="Applies the edited lists and updates the bots that follow them.">
                    <Button
                      type="button"
                      size="sm"
                      className="h-9 gap-2 px-3"
                      disabled={commitLists.isPending || discardLists.isPending}
                      onClick={() => commitLists.mutate(pendingIds)}
                    >
                      <Save className="h-4 w-4" />
                      Save changes ({pendingIds.length})
                    </Button>
                  </Tooltip>
                </>
              )}
              {!hasBlacklist && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 gap-2 px-3"
                  onClick={() =>
                    openNew({ name: 'Blacklist', blacklist: true })
                  }
                >
                  <Ban className="h-4 w-4" />
                  Create blacklist
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                className="h-9 gap-2 px-3"
                onClick={() => openNew()}
              >
                <Plus className="h-4 w-4" />
                New list
              </Button>
            </div>
          </div>

          <div className="px-lg pt-lg pb-lg space-y-sm">
            <h2 className="text-base font-semibold">My lists</h2>
            {isLoading ? (
              <div className={GRID}>
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-28 w-full rounded-lg" />
                ))}
              </div>
            ) : lists.length === 0 ? (
              <EmptyState
                size="widget"
                icon={<ListFilter className="w-6 h-6" />}
                title="No coin lists yet"
                description="Bots never open a new deal on a coin in your blacklist."
                action={{
                  label: 'Create blacklist',
                  onClick: () =>
                    openNew({ name: 'Blacklist', blacklist: true }),
                  icon: <Ban className="w-5 h-5" />,
                }}
              />
            ) : shownLists.length ? (
              <div className={GRID}>{shownLists.map(listCard)}</div>
            ) : (
              <p className="text-sm text-muted-foreground">No match</p>
            )}
          </div>

          <div className="px-lg pb-lg space-y-sm">
            <div className="flex items-center gap-xs">
              <h2 className="text-base font-semibold">Built-in lists</h2>
              <Tooltip tooltip="Generated from market data and the pairs on supported exchanges, and kept up to date. Copy one to edit it or to add its coins to your blacklist.">
                <InfoIcon />
              </Tooltip>
            </div>
            {builtInLoading ? (
              <div className={GRID}>
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-28 w-full rounded-lg" />
                ))}
              </div>
            ) : shownBuiltIn.length ? (
              <div className={GRID}>{shownBuiltIn.map(builtInCard)}</div>
            ) : (
              <p className="text-sm text-muted-foreground">No match</p>
            )}
          </div>
        </Widget>
      </WidgetContainer>

      <CoinListForm
        open={form.open}
        onOpenChange={(open) => !open && setForm({ open: false })}
        list={form.open ? (form.list ?? null) : null}
        initial={form.open ? form.initial : undefined}
        otherLists={lists}
        builtIn={builtIn}
        saving={createList.isPending || updateList.isPending}
        onSubmit={submit}
      />

      <ConfirmationDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Delete "${toDelete?.name ?? ''}"?`}
        description={
          toDelete?.role === 'blacklist'
            ? 'Its coins can be traded again. This cannot be undone.'
            : toDelete?.followers?.length
              ? `${toDelete.followers.length} bot${toDelete.followers.length === 1 ? '' : 's'} stop following it and keep their pairs. This cannot be undone.`
              : 'This cannot be undone.'
        }
        confirmText="Delete"
        variant="destructive"
        onConfirm={async () => {
          if (toDelete) {
            await deleteList.mutateAsync(toDelete.id);
          }
          setToDelete(null);
        }}
      />
    </MainLayout>
  );
};

export default CoinLists;
