import {
  BotTypesEnum,
  DCAConditionEnum,
  type ComboBotSettings,
  type DCABotSettings,
  type DCADealsSettings,
} from '@/types';
import type { BotFormData } from '@/types/bots/form';
// TYPE-ONLY, deliberately. This module is driven directly by
// tests/dealEditPayloadSchema.unit.test.ts on the Playwright unit runner, which
// has no Vite pipeline and therefore no `import.meta.env`. A type import is
// erased at compile time; a VALUE import from the query modules would pull in
// GraphQLQueries-fragments' `import.meta.env` read and crash the whole core
// suite at collection. That is why the key list below is restated rather than
// imported.
import type { DealSettingsInput } from '@/lib/api/GraphQLQueries-deal-queries';
import { sanitizeExecution } from '@/types/orderExecution';
import { parseProfitSplit } from '@/utils/bots/dca/profit-split';

const EXECUTION_DEAL_SETTING_KEYS = new Set<string>([
  'dcaExecution',
  'tpExecution',
  'slExecution',
]);

/**
 * Keys main-app declares as `Int` on `{dca,combo}DealSettingsInputSet`, and so
 * the keys this diff must emit as numbers rather than in their form-shaped
 * string form. Keep in step with `INT_DEAL_SETTING_KEYS` in
 * GraphQLQueries-deal-queries, which enforces the same thing on the wire.
 */
const INT_DEAL_SETTING_KEY_SET = new Set<string>([
  'ordersCount',
  'activeOrdersCount',
]);

/**
 * The deal-edit diff: form state in, the settings object the editDeal mutation
 * carries out.
 *
 * Lives in its own module (rather than inside DealEditDrawer.tsx) so it can be
 * driven directly by tests/dealEditPayloadSchema.unit.test.ts — the same reason
 * `bulkAdjustFundsTargets.ts` sits beside its dialog. Nothing here is React.
 */

/**
 * Keys the deal-edit diff may emit for a COMBO deal but never for a DCA one.
 *
 * The wire contract, not a UI preference: main-app's `dcaDealSettingsInputSet`
 * does not declare these, and GraphQL rejects an undeclared input field for the
 * whole operation, so one stray key fails the entire save with a 400. Keep this
 * in sync with `comboDealSettingsInputSet` minus `dcaDealSettingsInputSet` in
 * main-app `core/src/graphql/schema.ts`; as of 2026-08-28 `gridLevel` is the
 * only member the drawer's `keys` array can produce.
 */
export const COMBO_ONLY_DEAL_SETTING_KEYS = new Set<string>(['gridLevel']);

/**
 * Exported for tests/dealEditPayloadSchema.unit.test.ts, which asserts the
 * emitted settings object is a subset of what main-app's
 * `{dca,combo}DealSettingsInputSet` declares. Not part of the component's API.
 */
export const mapFromDataToDealSettings = (
  formData: BotFormData,
  isMultiple: boolean,
  reset?: boolean,
  originalTradeSettings?: DCADealsSettings
) => {
  const newState =
    formData.type === BotTypesEnum.combo ? formData.combo : formData.dca;
  const originalState =
    originalTradeSettings ??
    ((formData.originalBot?.type === formData.type
      ? formData.originalBot.settings
      : undefined) as DCABotSettings | ComboBotSettings | undefined);
  const keys = [
    'avgPrice',
    'ordersCount',
    'step',
    'baseOrderPrice',
    'useLimitPrice',
    'startOrderType',
    'tpPerc',
    'profitCurrency',
    'profitSplitBase',
    'baseOrderSize',
    'orderSize',
    'useTp',
    'useDca',
    'useSmartOrders',
    'dcaByMarket',
    'activeOrdersCount',
    'volumeScale',
    'stepScale',
    'minimumDeviation',
    'useSl',
    'slPerc',
    'trailingSl',
    'moveSL',
    'moveSLTrigger',
    'moveSLValue',
    'moveSLForAll',
    'trailingTp',
    'trailingTpPerc',
    'useMinTP',
    'minTp',
    'orderSizeType',
    'useMultiSl',
    'multiSl',
    'useMultiTp',
    'multiTp',
    'dealCloseCondition',
    'dealCloseConditionSL',
    'closeDealType',
    'closeOrderType',
    'dcaExecution',
    'tpExecution',
    'slExecution',
    'futures',
    'coinm',
    'marginType',
    'leverage',
    // This array is the only thing that decides what reaches the editDeal
    // mutation, so a field the UI can change and this list omits is silently
    // unsaveable — the drawer closes as if it had saved and the deal keeps its
    // old value.
    //
    // `gridLevel` is COMBO-ONLY and is filtered out below for a DCA deal.
    // It is declared on `comboDealSettingsInputSet` and NOT on
    // `dcaDealSettingsInputSet`, so shipping it to `changeDCADealSettings`
    // is not a no-op — GraphQL rejects the whole variable before the resolver
    // runs and the save fails outright with
    //   Field "gridLevel" is not defined by type "dcaDealSettingsInputSet".
    //
    // It is on the list at all because DCASettings renders the combo "DCA
    // grid levels" input under `isComboBot` with no deal-edit guard, and the
    // drawer now takes its bot type from the caller's `botType` prop so that
    // branch really does fire for a combo deal. Covered by
    // tests-e2e/specs/deal-edit-gridlevel.e2e.test.ts.
    //
    // ⚠️ Do NOT rely on "the input is read-only, so it never differs from the
    // original and never ships" — that reasoning held for combo and was false
    // for DCA, which is how this broke. Read-only freezes `newValue` at
    // whatever SEEDED the slice; it says nothing about `original`. On a DCA
    // deal nothing seeds it, so the slice keeps `DCA_FORM_DEFAULTS.gridLevel`
    // ('5') while `original` is `undefined` — neither the DCA bot-settings
    // fragment nor the DCA deal fragment selects `gridLevel` — so the diff
    // below found a change on every single save. `orderSize` and `step` are
    // genuinely inert (both input sets declare them); `gridLevel` was not.
    'gridLevel',
    'useFixedTPPrices',
    'useFixedSLPrices',
    'dcaCondition',
    'closeByTimer',
    'closeByTimerUnits',
    'closeByTimerValue',
    'dcaCustom',
    'comboTpBase',
    'fixedSlPrice',
    'fixedTpPrice',
    'comboUseSmartGrids',
    'comboSmartGridsCount',
    'baseSlOn',
    'dcaVolumeBaseOn',
    'dcaVolumeRequiredChangeRef',
    'dcaVolumeMaxValue',
    'dcaVolumeRequiredChange',
    // ── Declared on DCADealsSettings but DELIBERATELY absent from this list.
    // Checked 2026-08-14; don't re-derive, and don't add them "for symmetry".
    //
    // `scaleDcaType` — DCASettings renders its control inside a
    //   `{!isComboBot && !isDealEdit && …}` guard, so it is unreachable in
    //   both `deal-edit` and `deal-mass-edit`.
    //
    // `useRiskReward`, `riskUseTpRatio` — written only by RiskRewardSettings,
    //   which is mounted only by RiskRewardSettingsTab, which appears only in
    //   the full bot-form tab registries (bot-types/{dca,combo}/form/tabs).
    //   This drawer builds its own `visibleDescriptors` — a literal
    //   `useMemo(…, [])` of exactly strategy / take-profit / stop-loss / dca,
    //   with no branch on mode — so there is no Risk:Reward section in either
    //   drawer mode. (`sectionToggleMap` still maps 'risk-reward' →
    //   'useRiskReward'; that entry is dead, no descriptor has that id.)
    //   Confirmed in the running app against a real open deal: the drawer
    //   renders those four sections and no Risk:Reward anywhere.
    //
    //   Adding them would be a behaviour change, not a fix. `useRiskReward`
    //   IS set per-deal (types/dcaDeal.ts reads `deal.settings.useRiskReward`
    //   as `riskBased`), so on a risk-based deal whose bot has it off, the
    //   diff below would find new ≠ original and start shipping
    //   `useRiskReward` on every save of a control the user cannot see.
  ].filter((k) => {
    // Combo-only fields must never reach `changeDCADealSettings`: they are
    // absent from `dcaDealSettingsInputSet`, and an undeclared input field is
    // a hard GraphQL validation error (HTTP 400), not a silently ignored one.
    // See the `gridLevel` note above for how that broke every DCA deal edit.
    if (
      COMBO_ONLY_DEAL_SETTING_KEYS.has(k) &&
      formData.type !== BotTypesEnum.combo
    ) {
      return false;
    }
    // A combo deal has no split, and a deal saved before it existed must not read as changed from unset
    // to the form's '0'.
    if (
      k === 'profitSplitBase' &&
      (formData.type === BotTypesEnum.combo ||
        parseProfitSplit(formData.dca.profitSplitBase) ===
          parseProfitSplit(
            (originalState as DCABotSettings | undefined)?.profitSplitBase
          ))
    ) {
      return false;
    }
    // The custom ladder only means something on a Custom deal, and the form
    // empties `dcaCustom` on every edit while the DCA type is anything else
    // (handleSettingsUpdate). A bulk edit of a mixed selection seeds the type
    // `undefined`, so a take-profit change alone used to send `dcaCustom: []`
    // to every selected deal and wipe the ladders of the Custom ones.
    if (
      k === 'dcaCustom' &&
      newState.dcaCondition !== DCAConditionEnum.custom
    ) {
      return false;
    }
    return isMultiple ? k !== 'baseOrderSize' && k !== 'orderSize' : true;
  }) as (keyof DCADealsSettings)[];
  const result: DealSettingsInput = keys.reduce((acc, key) => {
    const k = key as keyof DCADealsSettings;
    if (!(k in newState)) {
      return acc;
    }
    const original =
      originalState && k in originalState
        ? originalState[k as keyof typeof originalState]
        : undefined;
    let newValue = newState[k as keyof typeof newState];
    // Execution objects: compare by value (a fresh object never === the
    // original) and ship them without Apollo's __typename, which an input
    // type rejects.
    if (EXECUTION_DEAL_SETTING_KEYS.has(k)) {
      const next = sanitizeExecution(newValue);
      const prev = sanitizeExecution(original);
      if (JSON.stringify(next) === JSON.stringify(prev)) {
        return acc;
      }
      //@ts-expect-error accumulator typing
      acc[k] = reset ? prev : next;
      return acc;
    }
    if (
      newValue === original ||
      (`${newValue}` === 'undefined' && `${original}` === 'null') ||
      (`${original}` === 'undefined' && `${newValue}` === 'null') ||
      ((typeof newValue === 'number' && typeof original === 'string') ||
      (typeof newValue === 'string' && typeof original === 'number')
        ? `${newValue}` === `${original}`
        : false)
    ) {
      return acc;
    }
    if (typeof original === 'number' && typeof newValue === 'string') {
      newValue = parseFloat(newValue);
    }
    let finalValue = reset ? (original ?? newValue) : (newValue ?? original);
    // `ordersCount` / `activeOrdersCount` are `Int` on main-app's deal-settings
    // input sets, so they have to leave here as numbers or the whole mutation
    // is rejected before the resolver runs. The number/string branch above only
    // fires when `original` is already a number, which is true when the caller
    // passed the DEAL's own settings (GraphQL hands them back as `Int`) but
    // false on a single-deal save, where `originalState` falls back to the
    // BOT's settings and the form keeps every numeric field as a string.
    if (INT_DEAL_SETTING_KEY_SET.has(k) && typeof finalValue === 'string') {
      const parsed = parseFloat(finalValue);
      if (Number.isFinite(parsed)) {
        finalValue = parsed;
      }
    }
    //@ts-expect-error accumulator typing
    acc[k] = finalValue;
    return acc;
  }, {} as DealSettingsInput);
  return result;
};

/**
 * Mass edit: what to send ONE of the selected deals — only the fields the user
 * changed in the drawer, and of those only the ones that differ from that deal.
 *
 * The drawer used to diff the form against each deal's own settings and send
 * every difference. The form had been seeded with the new-bot defaults, not the
 * deals, so an untouched save wrote take profit, stop loss, DCA step and order
 * count defaults onto every selected deal. "Changed" is now measured against
 * the seed (`formData.originalBot.settings`, what the drawer showed), and the
 * per-deal diff only filters that set down.
 */
export const pickMassEditChanges = (
  formData: BotFormData,
  dealSettings?: DCADealsSettings
): DealSettingsInput => {
  const changed = mapFromDataToDealSettings(formData, true);
  const forDeal = mapFromDataToDealSettings(formData, true, false, dealSettings);
  const result: DealSettingsInput = {};
  for (const key of Object.keys(changed) as (keyof DealSettingsInput)[]) {
    if (key in forDeal) {
      //@ts-expect-error per-key copy between identical shapes
      result[key] = forDeal[key];
    }
  }
  return result;
};
