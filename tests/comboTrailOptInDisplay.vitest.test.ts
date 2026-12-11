import { expect, test } from 'vitest';

import { mapBotSettingsToFormData } from '@/mappers/bots/dca/map-bot-settings-to-form-data';
import { BotTypesEnum } from '@/types';

/**
 * Spec 408 §12.1: the combo engine trails the take profit only when
 * `trailingTp` is on AND the server-owned `comboTrailOptIn` marker is true.
 * Combo bots saved before the feature can carry a stored `trailingTp: true`
 * without the marker; the engine treats that as off. The combo form has to
 * show what the engine does, so such a dormant flag loads as OFF and a save
 * no longer turns trailing on without the owner choosing it.
 *
 * The backend returns `comboTrailOptIn: null` when the bot has no marker. A
 * settings object that does not carry the key at all (a backend that does not
 * expose it, a backtest result, a template) keeps the stored `trailingTp`.
 */
const cases: Array<{
  trailingTp: boolean;
  optIn: boolean | null;
  shown: boolean;
}> = [
  { trailingTp: true, optIn: true, shown: true },
  { trailingTp: true, optIn: false, shown: false },
  { trailingTp: true, optIn: null, shown: false },
  { trailingTp: false, optIn: true, shown: false },
  { trailingTp: false, optIn: false, shown: false },
  { trailingTp: false, optIn: null, shown: false },
];

for (const { trailingTp, optIn, shown } of cases) {
  test(`combo: trailingTp ${trailingTp} + comboTrailOptIn ${optIn} shows ${shown ? 'ON' : 'OFF'}`, () => {
    const { formData } = mapBotSettingsToFormData(BotTypesEnum.combo, {
      useTp: true,
      trailingTp,
      trailingTpPerc: '0.2',
      comboTrailOptIn: optIn,
    });
    expect(formData.combo.trailingTp).toBe(shown);
  });
}

for (const trailingTp of [true, false]) {
  test(`combo: trailingTp ${trailingTp} without the comboTrailOptIn key keeps the stored value`, () => {
    const { formData } = mapBotSettingsToFormData(BotTypesEnum.combo, {
      useTp: true,
      trailingTp,
      trailingTpPerc: '0.2',
    });
    expect(formData.combo.trailingTp).toBe(trailingTp);
  });
}

test('dca: trailingTp is untouched by the combo opt-in rule', () => {
  const { formData } = mapBotSettingsToFormData(BotTypesEnum.dca, {
    useTp: true,
    trailingTp: true,
    trailingTpPerc: '0.2',
  });
  expect(formData.dca.trailingTp).toBe(true);
});
