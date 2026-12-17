/**
 * Which of a deal's own settings differ from its bot's. A port of main-app's
 * `dealSettingsDiffFromBot` (core/src/bot/dca/dealSettingsDiff.ts), so the
 * dashboard can tell a deal still runs on the settings it opened with after
 * the bot was changed. `settings.changed` only marks deals a person edited.
 */

/** Bookkeeping on the deal, never a setting a person chose. */
const INTERNAL_KEYS = new Set([
  '__typename',
  'avgPrice',
  'changed',
  'changedKeys',
  'slChangedByUser',
  'updatedComboAdjustments',
]);

const DCA_KEYS = [
  'ordersCount',
  'orderSize',
  'useSmartOrders',
  'activeOrdersCount',
  'stepScale',
  'volumeScale',
];

/** Deal-only settings a person sets on the deal itself. */
const DEAL_ONLY_KEYS = new Set(['dcaLevelsCap']);

/** Not compared when either side lacks the block (older bots). */
const EXECUTION_KEYS = new Set(['dcaExecution', 'tpExecution', 'slExecution']);

const TP_KEYS = [
  'tpPerc',
  'trailingTp',
  'trailingTpPerc',
  'useMinTP',
  'minTp',
  'multiTp',
  'useMultiTp',
];
const SL_KEYS = [
  'slPerc',
  'trailingSl',
  'moveSL',
  'moveSLTrigger',
  'moveSLValue',
  'useMultiSl',
  'multiSl',
];

const isEmpty = (v: unknown) =>
  v === undefined ||
  v === null ||
  v === '' ||
  v === false ||
  (Array.isArray(v) && v.length === 0);

const normalize = (v: unknown): unknown => {
  if (Array.isArray(v)) {
    return v.map(normalize);
  }
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) {
      if (k === '_id' || k === '__typename') {
        continue;
      }
      const inner = (v as Record<string, unknown>)[k];
      if (inner === undefined || inner === null) {
        continue;
      }
      out[k] = normalize(inner);
    }
    return out;
  }
  return v === undefined || v === null ? null : `${v}`;
};

const sameSettingValue = (a: unknown, b: unknown): boolean => {
  if (isEmpty(a) && isEmpty(b)) {
    return true;
  }
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
};

export const dealSettingsDiffFromBot = (
  deal: Record<string, unknown> | undefined,
  bot: Record<string, unknown> | undefined
): string[] => {
  if (!deal || !bot) {
    return [];
  }
  const offOnBoth = (flag: string) => !deal[flag] && !bot[flag];
  const smartOffOnBoth =
    !!deal['useDca'] &&
    !!bot['useDca'] &&
    !deal['useSmartOrders'] &&
    !bot['useSmartOrders'];
  const out: string[] = [];
  for (const k of Object.keys(deal)) {
    // GraphQL returns every selected field, so a key the stored deal never
    // had arrives as null. The engine fills those from the bot (deal settings
    // spread over the bot's), so they follow it and are not a difference.
    if (deal[k] === null || deal[k] === undefined) continue;
    if (INTERNAL_KEYS.has(k)) continue;
    // Risk:Reward deals compute their own stop and target prices at open.
    if (
      (k === 'fixedSlPrice' || k === 'fixedTpPrice') &&
      (deal['useRiskReward'] || bot['useRiskReward'])
    ) {
      continue;
    }
    if (offOnBoth('useDca') && DCA_KEYS.includes(k)) continue;
    if (smartOffOnBoth && k === 'activeOrdersCount') continue;
    if (offOnBoth('useTp') && TP_KEYS.includes(k)) continue;
    if (offOnBoth('useSl') && SL_KEYS.includes(k)) continue;
    if (k === 'multiTp' && offOnBoth('useMultiTp')) continue;
    if (k === 'multiSl' && offOnBoth('useMultiSl')) continue;
    if (EXECUTION_KEYS.has(k) && (isEmpty(deal[k]) || isEmpty(bot[k]))) {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(bot, k)) {
      if (DEAL_ONLY_KEYS.has(k) && !isEmpty(deal[k])) out.push(k);
      continue;
    }
    if (!sameSettingValue(deal[k], bot[k])) {
      out.push(k);
    }
  }
  return out.sort();
};
