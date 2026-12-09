/**
 * Spec 404 — save a set of coins (e.g. Market Screener rows) as a new coin
 * list or add them to an existing one.
 */
import { Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import CoinChips from '@/components/coin-lists/CoinChips';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCoinListMutations, useCoinLists } from '@/hooks/useCoinLists';
import { withPending, type CoinListSource } from '@/types/coinLists';

const NEW = '__new__';

interface SaveAsListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  coins: string[];
  source?: CoinListSource;
  defaultName?: string;
}

export function SaveAsListDialog({
  open,
  onOpenChange,
  coins,
  source = 'screener',
  defaultName = 'Screener picks',
}: SaveAsListDialogProps) {
  const { lists: committed } = useCoinLists();
  // Spec 406: add to the list as last edited (pending edits included).
  const lists = useMemo(() => committed.map(withPending), [committed]);
  const { createList, updateList } = useCoinListMutations();
  const [target, setTarget] = useState(NEW);
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (open) {
      setTarget(NEW);
      setName(defaultName);
    }
  }, [open, defaultName]);

  const added = (() => {
    const l = lists.find((x) => x.id === target);
    if (!l) return coins.length;
    const have = new Set(l.coins.map((c) => c.asset));
    return coins.filter((c) => !have.has(c)).length;
  })();

  const saving = createList.isPending || updateList.isPending;
  const existing = lists.find((l) => l.id === target);
  const canSave = added > 0 && !saving && (target !== NEW || !!name.trim());

  const save = async () => {
    if (existing) {
      const merged = [...existing.coins.map((c) => c.asset)];
      for (const c of coins) {
        if (!merged.includes(c)) merged.push(c);
      }
      await updateList.mutateAsync({ id: existing.id, coins: merged });
    } else {
      await createList.mutateAsync({ name: name.trim(), coins, source });
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:w-full sm:max-w-[480px]">
        <DialogHeader className="p-lg pb-0">
          <DialogTitle>
            Add {coins.length === 1 ? coins[0] : `${coins.length} coins`} to a
            list
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-lg px-6 pt-sm">
          <CoinChips coins={coins} limit={12} />
          <div className="space-y-xs">
            <Label htmlFor="save-list-target">List</Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger id="save-list-target" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NEW}>New list</SelectItem>
                {lists.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                    {l.role === 'blacklist' ? ' (blacklist)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {target === NEW && (
            <div className="space-y-xs">
              <Label htmlFor="save-list-name">Name</Label>
              <Input
                id="save-list-name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
        </div>
        <DialogFooter className="flex flex-col sm:flex-row gap-xs px-6 pb-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="button" disabled={!canSave} onClick={save}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {existing
              ? added
                ? 'Add to list'
                : 'Already in this list'
              : 'Create list'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default SaveAsListDialog;
