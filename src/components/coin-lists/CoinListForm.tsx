/**
 * Spec 404 — create / edit a coin list: name, blacklist switch, coins as
 * removable chips (typed or pasted), and "Add coins from…" another list.
 */
import { Loader2, ListPlus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import CoinIcon from '@/components/widgets/shared/CoinIcon';
import { parseCoins } from '@/hooks/useCoinLists';
import type { BuiltInCoinList, CoinList } from '@/types/coinLists';

export interface CoinListFormValue {
  name: string;
  blacklist: boolean;
  /** null = the bot decides. */
  quote: string | null;
  coins: string[];
}

interface CoinListFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The list being edited; absent = new list. */
  list?: CoinList | null;
  /** Prefill for a new list (e.g. "Create blacklist", "Copy to my lists"). */
  initial?: Partial<CoinListFormValue>;
  otherLists: CoinList[];
  builtIn: BuiltInCoinList[];
  saving: boolean;
  onSubmit: (value: CoinListFormValue) => void;
}

const MAX_COINS = 2000;
const AUTO = 'auto';
const QUOTES = ['USDT', 'USDC', 'USD', 'FDUSD', 'EUR', 'BTC', 'ETH'];

export function CoinListForm({
  open,
  onOpenChange,
  list,
  initial,
  otherLists,
  builtIn,
  saving,
  onSubmit,
}: CoinListFormProps) {
  const [name, setName] = useState('');
  const [blacklist, setBlacklist] = useState(false);
  const [quote, setQuote] = useState<string>(AUTO);
  const [coins, setCoins] = useState<string[]>([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }
    setName(list?.name ?? initial?.name ?? '');
    setBlacklist(list ? list.role === 'blacklist' : !!initial?.blacklist);
    setQuote((list ? list.quote : initial?.quote) || AUTO);
    setCoins(list ? list.coins.map((c) => c.asset) : (initial?.coins ?? []));
    setDraft('');
  }, [open, list, initial]);

  const addCoins = (more: string[]) =>
    setCoins((prev) => {
      const seen = new Set(prev);
      return [...prev, ...more.filter((c) => !seen.has(c) && seen.add(c))];
    });

  const commitDraft = () => {
    const parsed = parseCoins(draft);
    if (parsed.length) {
      addCoins(parsed);
    }
    setDraft('');
  };

  const sources = useMemo(
    () => otherLists.filter((l) => l.id !== list?.id && l.coins.length),
    [otherLists, list?.id]
  );

  const trimmed = name.trim();
  const tooMany = coins.length > MAX_COINS;
  const canSave = !!trimmed && trimmed.length <= 60 && !tooMany && !saving;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:w-full sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
        <DialogHeader className="p-lg pb-0">
          <DialogTitle>{list ? 'Edit list' : 'New list'}</DialogTitle>
        </DialogHeader>

        <form
          id="coin-list-form"
          className="space-y-lg px-6 pt-sm"
          onSubmit={(e) => {
            e.preventDefault();
            const pending = parseCoins(draft);
            if (canSave) {
              const all = [...coins];
              for (const c of pending) {
                if (!all.includes(c)) all.push(c);
              }
              onSubmit({
                name: trimmed,
                blacklist,
                quote: blacklist || quote === AUTO ? null : quote,
                coins: all,
              });
            }
          }}
        >
          <div className="space-y-xs">
            <Label htmlFor="coin-list-name">Name</Label>
            <Input
              id="coin-list-name"
              value={name}
              maxLength={60}
              placeholder="Meme coins"
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="flex items-center justify-between gap-md">
            <div className="flex items-center gap-xs">
              <Label htmlFor="coin-list-blacklist">Use as my blacklist</Label>
              <Tooltip tooltip="Bots never open a new deal on a blacklisted coin, live or paper. Open deals keep running. Only one list can be the blacklist.">
                <InfoIcon />
              </Tooltip>
            </div>
            <Switch
              id="coin-list-blacklist"
              checked={blacklist}
              onCheckedChange={setBlacklist}
            />
          </div>

          {!blacklist && (
            <div className="flex items-center justify-between gap-md">
              <div className="flex items-center gap-xs">
                <Label htmlFor="coin-list-quote">Quote</Label>
                <Tooltip tooltip="The quote the coins are paired with when you add this list to a bot. Auto uses the quote of the bot's pairs.">
                  <InfoIcon />
                </Tooltip>
              </div>
              <Select value={quote} onValueChange={(v) => v && setQuote(v)}>
                <SelectTrigger id="coin-list-quote" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>Auto</SelectItem>
                  {[
                    ...new Set([
                      ...QUOTES,
                      ...(quote && quote !== AUTO ? [quote] : []),
                    ]),
                  ].map((q) => (
                    <SelectItem key={q} value={q}>
                      {q}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-xs">
            <div className="flex items-center justify-between gap-md">
              <Label htmlFor="coin-list-add">
                Coins{' '}
                <span className="text-muted-foreground font-normal">
                  {coins.length}
                </span>
              </Label>
              <div className="flex items-center gap-xs">
                {coins.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-muted-foreground"
                    onClick={() => setCoins([])}
                  >
                    Clear
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-xs"
                    >
                      <ListPlus className="h-4 w-4" />
                      Add coins from…
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    {sources.length > 0 && (
                      <>
                        <DropdownMenuLabel>My lists</DropdownMenuLabel>
                        {sources.map((l) => (
                          <DropdownMenuItem
                            key={l.id}
                            onSelect={() =>
                              addCoins(l.coins.map((c) => c.asset))
                            }
                          >
                            <span className="truncate">{l.name}</span>
                            <span className="ml-auto text-muted-foreground">
                              {l.coins.length}
                            </span>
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
                        onSelect={() => addCoins(b.coins)}
                      >
                        <span className="truncate">{b.name}</span>
                        <span className="ml-auto text-muted-foreground">
                          {b.coins.length}
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <Input
              id="coin-list-add"
              value={draft}
              placeholder="PEPE, WIF, BONK"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  commitDraft();
                }
              }}
              onBlur={commitDraft}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (/[\s,;]/.test(text.trim())) {
                  e.preventDefault();
                  addCoins(parseCoins(text));
                }
              }}
            />
            {coins.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto pt-xs">
                {coins.map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 pl-1 pr-0.5 py-0.5 text-xs font-medium"
                  >
                    <CoinIcon symbol={c} size="sm" />
                    {c}
                    <button
                      type="button"
                      aria-label={`Remove ${c}`}
                      className="rounded p-0.5 text-muted-foreground hover:text-foreground hover:bg-muted"
                      onClick={() =>
                        setCoins((prev) => prev.filter((x) => x !== c))
                      }
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {tooMany && (
              <p className="text-xs text-destructive">
                At most {MAX_COINS} coins per list
              </p>
            )}
          </div>
        </form>

        <DialogFooter className="flex flex-col sm:flex-row gap-xs px-6 pb-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" form="coin-list-form" disabled={!canSave}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {list ? 'Save' : 'Create list'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default CoinListForm;
