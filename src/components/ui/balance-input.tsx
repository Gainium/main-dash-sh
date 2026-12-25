import { Tooltip } from '@/components/ui/tooltip';
import { QuickValueButtons } from './quick-value-buttons';
import { useComponentError } from '@/hooks/bots/useComponentError';
import { useContainerWidth } from '@/hooks/useContainerWidth';
import { useBalanceStore } from '@/stores/live/balanceStore';
import type { OrderSizeTypeEnum } from '@/types';
import { stripDexPrefix } from '@/utils/pairs';
import { adornmentPaddingLeft } from './adornment-padding';
import { normalizeDecimalDraft } from './decimal-draft';
import {
  formatBalance as formatBalanceUtil,
  formatPercentage,
} from '@/utils/numberFormatter';
import { RefreshCw } from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from '../../lib/utils';
import { Input } from './input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './select';
import SettingsAlert from './SettingsAlert';
import { Skeleton } from './skeleton';

export interface BalanceInputProps {
  value?: number;
  onChange?: (value: number) => void;
  /** Fired when the input gains focus. The trading terminal uses it to flip
   *  which of its two linked fields (Amount / Total) is canonical. */
  onFocus?: () => void;
  /**
   * When the typed value is pushed to `onChange`.
   * - `'change'` (default) — every keystroke, as the bot form does.
   * - `'blur'` — only on blur / Enter. The terminal's Amount and Total fields
   *   are derived from each other via price, so committing per keystroke
   *   re-derives the linked field on every character (legacy parity).
   */
  commitOn?: 'change' | 'blur';
  availableBalance?: number;
  currency?: string;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
  className?: string;
  showPercentageButtons?: boolean;
  percentageButtons?: number[];
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  onRefreshBalance?: () => void;
  showRefreshButton?: boolean;
  coinIcon?: React.ReactNode;
  /** Unit symbol shown as text next to the coin icon (e.g. "USDT", "BTC").
   *  Opt-in: when set, the left adornment becomes icon + label and the input
   *  gains room for it. Used by order-size fields across all bot types. */
  unitLabel?: string;
  endAdornment?: React.ReactNode;
  // Currency reference integration
  currencyReference?: 'base' | 'quote' | 'percTotal' | 'percFree' | 'usd';
  onCurrencyReferenceChange?: (value: OrderSizeTypeEnum) => void;
  currencyReferenceOptions?: Array<{
    value: 'base' | 'quote' | 'percTotal' | 'percFree' | 'usd';
    label: string;
  }>;
  // Whether to disable the currency reference dropdown (but keep the input active)
  currencyReferenceDisabled?: boolean;
  // When disabling the currency dropdown, show a tooltip explaining why
  currencyReferenceTooltip?: string;
  // Balance display override (for showing different currency than input)
  balanceCurrency?: string; // Currency to display in balance section
  balanceAmount?: number; // Amount to display in balance section
  // Component error registration
  errorField?: string; // Field name for error registration (e.g., 'baseOrderSize')
  navId?: string; // Navigation ID for linking from alert summary
  readOnly?: boolean; // If true, input is read-only and shows value without allowing edits
  /**
   * Suppress the "exceeds available balance" validation while keeping the
   * balance display. Used for futures order-size inputs, where the free
   * spot-wallet balance is NOT a valid cap on the (leveraged, margin-funded)
   * order size — the funds live in margin, so free reads 0 on a running bot
   * and every positive size wrongly trips the error (forum #4921 / bug #94).
   */
  disableBalanceValidation?: boolean;
  /**
   * Force the balance skeleton on while the caller is still fetching. The
   * built-in spinner tracks the shared balance store, which is only hydrated
   * for callers that populate it; a caller holding the figure locally has no
   * way to say "not known yet" and would otherwise be forced to render a 0
   * that reads as a real, empty balance.
   */
  isBalanceLoading?: boolean;
  /**
   * Show the balance next to the amount (default). Off when the form cannot
   * know which balance the order is paid from yet (e.g. a Signal Bot whose
   * quote currency comes from its first signal).
   */
  showBalance?: boolean;
  /**
   * The form value is deliberately blank (not 0): show an empty box with the
   * placeholder until an amount is typed.
   */
  empty?: boolean;
}

export const BalanceInput: React.FC<BalanceInputProps> = ({
  value = 0,
  onChange,
  onFocus,
  commitOn = 'change',
  availableBalance = 0,
  currency = 'USD',
  placeholder = '0',
  disabled = false,
  error,
  className,
  showPercentageButtons = true,
  percentageButtons = [25, 50, 75],
  min = 0,
  max,
  step = 0.01,
  precision = 8,
  onRefreshBalance,
  showRefreshButton = true,
  showBalance = true,
  empty = false,
  coinIcon,
  unitLabel,
  endAdornment,
  currencyReference,
  onCurrencyReferenceChange,
  currencyReferenceOptions = [],
  currencyReferenceDisabled = false,
  currencyReferenceTooltip,
  balanceCurrency,
  balanceAmount,
  errorField,
  navId,
  readOnly,
  disableBalanceValidation = false,
  isBalanceLoading: isBalanceLoadingProp = false,
}) => {
  const [inputValue, setInputValue] = useState<string>(
    empty ? '' : value?.toString() || '0'
  );
  const [manualRefreshActive, setManualRefreshActive] = useState(false);
  const manualRefreshFallback = React.useRef<number | undefined>(undefined);
  const prevBalanceRef = React.useRef<number | undefined>(undefined);
  const [isEditing, setIsEditing] = useState(false);
  const [containerRef, containerWidth] = useContainerWidth();

  // Width of the icon + unit label, so the input's left padding can clear it.
  //
  // Measured on ref attach and again whenever the label changes, rather than
  // left to the ResizeObserver alone: observer callbacks are delivered as part
  // of the document's rendering steps, so a background or hidden tab delivers
  // none. The label changes when the user switches pair — exactly the moment
  // the padding has to be right — and that is a React render we can hook
  // synchronously. The observer stays for the cases a render doesn't cover
  // (font-size and zoom changes).
  const adornmentNodeRef = useRef<HTMLDivElement | null>(null);
  const [adornmentWidth, setAdornmentWidth] = useState(0);

  const measureAdornment = useCallback(() => {
    const node = adornmentNodeRef.current;
    if (node) {
      setAdornmentWidth(Math.ceil(node.getBoundingClientRect().width));
    }
  }, []);

  const adornmentRef = useCallback(
    (node: HTMLDivElement | null) => {
      adornmentNodeRef.current = node;
      if (!node) return;
      setAdornmentWidth(Math.ceil(node.getBoundingClientRect().width));
      const observer = new ResizeObserver(measureAdornment);
      observer.observe(node);
      return () => observer.disconnect();
    },
    [measureAdornment]
  );

  useLayoutEffect(() => {
    measureAdornment();
  }, [unitLabel, measureAdornment]);

  // Subscribe to balance store loading state using the selector
  const isBalanceLoadingStore = useBalanceStore((state) => state.loading);
  const isBalanceLoading = isBalanceLoadingStore || isBalanceLoadingProp;
  const [showSpinner, setShowSpinner] = useState(false);
  const [manualSpinner, setManualSpinner] = useState(false);

  // Keep the spinner visible for a minimum duration so it's noticeable
  useEffect(() => {
    let hideTimer: number | undefined;
    if (isBalanceLoading || manualSpinner) {
      setShowSpinner(true);
    } else if (showSpinner) {
      // Delay hiding the spinner to make it noticeable
      hideTimer = window.setTimeout(() => {
        setShowSpinner(false);
      }, 600); // 600ms minimum visibility
    }
    return () => {
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [isBalanceLoading, showSpinner, manualSpinner]);

  // Cleanup fallback timeout on unmount
  useEffect(() => {
    return () => {
      if (manualRefreshFallback.current) {
        window.clearTimeout(manualRefreshFallback.current);
        manualRefreshFallback.current = undefined;
      }
    };
  }, []);

  const handleManualRefresh = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();

      // Immediately show spinner and mark manual refresh as active
      setManualSpinner(true);
      setManualRefreshActive(true);
      prevBalanceRef.current = availableBalance;

      // Call the refresh callback if provided
      if (typeof onRefreshBalance === 'function') {
        const maybeP = onRefreshBalance() as unknown;
        // Clear manual spinner when the returned promise resolves (or rejects)
        if (
          maybeP &&
          typeof (maybeP as Promise<unknown>)?.finally === 'function'
        ) {
          (maybeP as Promise<unknown>).finally(() => {
            setManualSpinner(false);
            setManualRefreshActive(false);
            if (manualRefreshFallback.current) {
              window.clearTimeout(manualRefreshFallback.current);
              manualRefreshFallback.current = undefined;
            }
          });
        }
      }

      // Start fallback timeout
      if (manualRefreshFallback.current)
        window.clearTimeout(manualRefreshFallback.current);
      manualRefreshFallback.current = window.setTimeout(() => {
        setManualSpinner(false);
        setManualRefreshActive(false);
        manualRefreshFallback.current = undefined;
      }, 30000);
    },
    [availableBalance, onRefreshBalance]
  );

  // If the balances changed (reflected in availableBalance) while a manual
  // refresh was active, clear the manual spinner even if the refresh handler
  // didn't return a promise or the promise was not awaited.
  useEffect(() => {
    if (
      manualRefreshActive &&
      typeof prevBalanceRef.current === 'number' &&
      availableBalance !== prevBalanceRef.current
    ) {
      setManualSpinner(false);
      setManualRefreshActive(false);
      if (manualRefreshFallback.current) {
        window.clearTimeout(manualRefreshFallback.current);
        manualRefreshFallback.current = undefined;
      }
    }
  }, [availableBalance, manualRefreshActive]);

  const isStackedLayout = useMemo(() => {
    if (!containerWidth) {
      return false;
    }
    return containerWidth < 340;
  }, [containerWidth]);

  // Format number for display. Respects `precision` and trims trailing
  // zeros so the input doesn't show "100.00" or carry the raw float
  // noise that `Number.toString()` leaks (e.g. 100.12000000001).
  const formatNumber = useCallback(
    (num: number): string => {
      if (!Number.isFinite(num) || num === 0) return '0';
      const decimals = Math.max(0, precision);
      const fixed = num.toFixed(decimals);
      if (!fixed.includes('.')) return fixed;
      return fixed.replace(/0+$/, '').replace(/\.$/, '');
    },
    [precision]
  );

  // Sync inputValue with value prop when not editing.
  useEffect(() => {
    if (!isEditing) {
      setInputValue(empty ? '' : formatNumber(value ?? 0));
    }
  }, [value, empty, isEditing, formatNumber]);

  // Format balance display
  // Use shared formatting util for balance display.
  // This ensures we always apply consistent rounding/precision rules here
  // and avoid callers rounding values differently depending on context.
  const formatBalance = useCallback(
    (amount: number, currency?: string): string => {
      if (currency === '%') {
        return formatPercentage(amount);
      }
      return formatBalanceUtil(amount, currency);
    },
    []
  );

  // Calculate maximum allowed value
  const maxValue = useMemo(() => {
    if (max !== undefined) return Math.min(max, availableBalance);
    return availableBalance;
  }, [max, availableBalance]);

  // Push the current draft to the consumer. Shared by the per-keystroke and
  // commit-on-blur paths so both parse identically.
  const commitInputValue = useCallback(
    (raw: string) => {
      const numValue = parseFloat(raw);
      if (!isNaN(numValue) /* && numValue >= min */) {
        onChange?.(numValue);
      } else if (raw === '' || raw === '0') {
        onChange?.(0);
      }
    },
    [/* min, */ onChange]
  );

  // Handle input change
  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = normalizeDecimalDraft(e.target.value);
      setInputValue(newValue);

      if (commitOn === 'blur') {
        // Draft only — committed by handleInputBlur / Enter.
        return;
      }

      commitInputValue(newValue);
    },
    [commitOn, commitInputValue]
  );

  // Handle percentage button click
  const handlePercentageClick = useCallback(
    (percentage: number) => {
      const calculatedAmount = (availableBalance * percentage) / 100;
      const clampedAmount = Math.min(Math.max(calculatedAmount, min), maxValue);
      const formattedValue = formatNumber(clampedAmount);

      setInputValue(formattedValue);
      onChange?.(clampedAmount);
    },
    [availableBalance, min, maxValue, formatNumber, onChange]
  );

  // Check if amount exceeds available balance
  const exceedsBalance = useMemo(() => {
    if (readOnly || disableBalanceValidation || isBalanceLoadingProp) {
      return false;
    }
    const numValue = parseFloat(inputValue);
    return !isNaN(numValue) && numValue > availableBalance;
  }, [
    inputValue,
    availableBalance,
    readOnly,
    disableBalanceValidation,
    isBalanceLoadingProp,
  ]);

  // Register component error with form context (if within a bot form)
  useComponentError(
    errorField ?? 'balance',
    exceedsBalance && !error, // Only register if no explicit error prop
    'The value exceeds the available balance',
    { navId }
  );

  // Handle input focus. `isEditing` freezes the prop->draft sync for as long
  // as the field has focus, in BOTH commit modes.
  //
  // It used to be engaged only in commit-on-blur mode, on the reasoning that a
  // commit-on-change consumer needs the sync running so its guards can clamp
  // the value as you type. But what comes back from a consumer is not always
  // the number it was handed: a field whose value is *derived* (Quick setup's
  // Investment is recomputed from the per-order sizes it was distributed into)
  // answers a keystroke with a different figure, and writing that over the
  // text that keystroke was part of means the next character lands on a value
  // the user never typed — so the field can never be typed into at all.
  // Clamping still lands; it lands when the edit ends rather than inside it,
  // which is what a text input is expected to do.
  const handleInputFocus = useCallback(() => {
    setIsEditing(true);
    onFocus?.();
  }, [onFocus]);

  // Handle input blur
  const handleInputBlur = useCallback(() => {
    setIsEditing(false);
    if (commitOn === 'blur') {
      commitInputValue(inputValue);
    }
  }, [commitOn, commitInputValue, inputValue]);

  // Handle Enter key to finish editing
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        setIsEditing(false);
        if (commitOn === 'blur') {
          commitInputValue(inputValue);
        }
      }
    },
    [commitOn, commitInputValue, inputValue]
  );

  // Default coin icon
  const defaultCoinIcon = (
    <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center shrink-0">
      <span className="text-xs text-primary-foreground font-bold">$</span>
    </div>
  );
  const showCurrencyDropdown =
    currencyReferenceOptions.length > 0 &&
    currencyReference &&
    onCurrencyReferenceChange;

  const renderCurrencyDropdown = (variant: 'inline' | 'stacked') => {
    if (!showCurrencyDropdown) {
      return null;
    }

    const content = (
      <div
        className={cn(
          'shrink-0',
          variant === 'stacked' && 'flex-1 min-w-[140px]',
          variant === 'inline' && 'min-w-[88px]'
        )}
      >
        <Select
          value={currencyReference}
          onValueChange={(nextValue) =>
            onCurrencyReferenceChange?.(nextValue as OrderSizeTypeEnum)
          }
          disabled={disabled || currencyReferenceDisabled}
        >
          <SelectTrigger className="h-8 w-full text-xs border-muted-foreground/30">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {currencyReferenceOptions.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                className="text-xs"
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );

    if (currencyReferenceDisabled && currencyReferenceTooltip) {
      return <Tooltip tooltip={currencyReferenceTooltip}>{content}</Tooltip>;
    }

    return content;
  };

  const renderBalanceDisplay = (variant: 'inline' | 'stacked') => {
    if (readOnly || !showBalance) {
      return null;
    }
    // Prefer explicitly provided balanceCurrency/amount when present.
    // If not provided, fall back to availableBalance/currency prop.
    const displayBalance =
      typeof balanceAmount === 'number' ? balanceAmount : availableBalance;
    const displayCurrency = balanceCurrency ?? currency;

    return (
      <div
        className={cn(
          'flex flex-col items-end rounded-md bg-card text-xs',
          // Keep the balance compact when used as an adornment (both inline and stacked)
          // Allow the balance width to expand a bit to show larger numbers
          variant === 'stacked'
            ? 'shrink-0 w-auto min-w-12 max-w-[120px] px-1 py-1'
            : 'shrink-0 w-auto min-w-12 max-w-[120px] px-1 py-1'
        )}
      >
        <div className="flex w-full items-center justify-end gap-1 font-medium uppercase tracking-wide text-muted-foreground">
          <span>{variant === 'inline' ? 'Bal' : 'Bal'}</span>
          {showRefreshButton ? (
            <button
              type="button"
              onClick={(e) => handleManualRefresh(e)}
              disabled={
                disabled ||
                showSpinner ||
                typeof onRefreshBalance !== 'function'
              }
              className={cn(
                'text-muted-foreground transition-opacity hover:opacity-80',
                disabled ||
                  showSpinner ||
                  typeof onRefreshBalance !== 'function'
                  ? 'cursor-not-allowed opacity-40'
                  : 'cursor-pointer'
              )}
              aria-label={
                typeof onRefreshBalance === 'function'
                  ? 'Refresh balance'
                  : 'Refresh balance (unconfigured)'
              }
              title={
                typeof onRefreshBalance === 'function'
                  ? 'Refresh balance'
                  : 'Refresh balance (unconfigured)'
              }
            >
              <RefreshCw
                className={cn(
                  'h-3.5 w-3.5 transition-transform',
                  showSpinner && 'animate-spin'
                )}
              />
            </button>
          ) : null}
        </div>
        <div className="w-full overflow-hidden text-right font-semibold leading-tight text-foreground">
          {showSpinner ? (
            <Skeleton className="h-4 w-full" />
          ) : (
            <span
              className="whitespace-nowrap text-ellipsis"
              title={`${formatBalance(displayBalance, displayCurrency)} ${displayCurrency}`}
            >
              {formatBalance(displayBalance, displayCurrency)} {displayCurrency}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={cn('space-y-3', className)} ref={containerRef}>
      {/* Main Container */}

      <div
        className={cn(
          'flex gap-3',
          isStackedLayout ? 'flex-col' : 'items-center justify-between'
        )}
      >
        {/* Left Side - Coin Icon, Value, and Currency Dropdown */}
        <div className="flex min-h-10 min-w-0 flex-1 items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="relative min-w-0 flex-1">
              {/* {isEditing ? ( */}
              <Input
                // A text field, not type="number": a number input never hands
                // a decimal comma to JS (Firefox reports "", Chromium drops the
                // comma, so "50,5" became 505).
                type="text"
                inputMode="decimal"
                value={inputValue}
                onChange={handleInputChange}
                onFocus={handleInputFocus}
                onBlur={handleInputBlur}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                // `disabled`/`readOnly` used to be honored by the surrounding
                // chrome (percentage buttons, currency dropdown) but never
                // reached the field itself, so a locked or variable-bound
                // amount stayed typeable.
                disabled={disabled}
                readOnly={readOnly}
                min={min}
                max={maxValue}
                step={step}
                className={cn(
                  'w-full text-base font-semibold text-foreground [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
                  'pr-1',
                  // Floor, and the value used until the adornment is measured.
                  unitLabel && 'pl-[4.5rem]'
                )}
                // The adornment is absolutely positioned over the input, so
                // only this padding keeps the value clear of it — see
                // `adornmentPaddingLeft` for why it is computed rather than
                // fixed, and what it guarantees.
                style={
                  unitLabel
                    ? { paddingLeft: adornmentPaddingLeft(adornmentWidth) }
                    : undefined
                }
                startAdornment={
                  unitLabel ? (
                    <div
                      ref={adornmentRef}
                      className="flex items-center gap-1.5"
                    >
                      {coinIcon || defaultCoinIcon}
                      {/* Hyperliquid builder-dex bases (`xyz:SP500`) carry a
                          `dex:` prefix naming the venue that listed the market,
                          not the asset — the least useful part of the label in
                          a field with room for one word. Show the underlying,
                          keep the full symbol on hover. */}
                      <span
                        className="text-xs font-semibold text-muted-foreground"
                        title={unitLabel}
                      >
                        {stripDexPrefix(unitLabel)}
                      </span>
                    </div>
                  ) : (
                    coinIcon || defaultCoinIcon
                  )
                }
                startAdornmentOnClick={undefined}
                endAdornment={
                  <div className="flex items-center gap-1 pr-0">
                    {endAdornment}
                    {renderBalanceDisplay(
                      isStackedLayout ? 'stacked' : 'inline'
                    )}
                  </div>
                }
              />
              {/* ) : (
                  <button
                    type="button"
                    className={cn(
                      'w-full rounded border-none bg-transparent px-1 py-0.5 text-left text-base font-semibold text-foreground transition-colors hover:bg-accent/20',
                      endAdornment ? 'pr-8' : ''
                    )}
                    onClick={handleContainerClick}
                    disabled={disabled}
                  >
                    {formatNumber(value)}
                  </button>
                )} */}
              {/* Input handles endAdornment and startAdornment */}
            </div>
            {/* Currency Reference Dropdown (inline) - moved to right side for tighter spacing */}
          </div>
        </div>

        {/* Right Side - Currency dropdown (inline layout) */}
        {!isStackedLayout && (
          <div className="flex items-center gap-2">
            {renderCurrencyDropdown('inline')}
          </div>
        )}
      </div>

      {/* Secondary row for stacked layout. Gated on there actually being a
          dropdown to put in it: `renderCurrencyDropdown` returns null when no
          currency options were passed, which left a bordered, padded, empty
          row sitting between the field and the percentage buttons — read as a
          gap someone forgot to close. */}
      {isStackedLayout && showCurrencyDropdown && (
        <div className="flex w-full flex-wrap items-stretch gap-3 border-t border-border/60 pt-3">
          {renderCurrencyDropdown('stacked')}
          {/* Balance now lives inside input endAdornment for stacked layout as well */}
        </div>
      )}

      {/* Error Alert - Only show explicit errors passed via props */}
      {error && <SettingsAlert variant="error" title={error} />}

      {/* Percentage and Max Buttons */}
      {showPercentageButtons && !disabled && (
        <div className="flex items-center gap-2 w-full">
          <QuickValueButtons
            aria-label="Percent of balance"
            disabled={availableBalance === 0}
            options={percentageButtons.map((percentage) => ({
              value: `${percentage}`,
              label: `${percentage}%`,
            }))}
            onValueChange={(next) => handlePercentageClick(Number(next))}
          />

          {/* Balance is rendered inside Input endAdornment for stacked layout */}
        </div>
      )}
    </div>
  );
};

export default BalanceInput;
