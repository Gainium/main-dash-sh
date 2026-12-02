/**
 * Field extensions (e.g. Max's section icon) read the bot form's state, so
 * they must never render where only a variable-binding slice is provided —
 * the Signal Bot form provides that slice for its link buttons but has no
 * BotFormProvider. Rendering one there crashed the page.
 */
import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { BotVarBindingContext } from '@/contexts/bots/form/BotVarBindingContext';
import { useBotFormState } from '@/contexts/bots/form/BotFormProvider';
import {
  BotFieldExtensionSlot,
  registerBotFieldExtension,
} from '@/lib/extensions/botFieldExtensions';

const NeedsBotForm: React.FC = () => {
  // Throws outside a BotFormProvider, like the real Max section icon.
  useBotFormState();
  return <span data-testid="needs-form">x</span>;
};

describe('bot field extensions outside a bot form', () => {
  it('renders nothing (and does not throw) with only a binding slice', () => {
    registerBotFieldExtension({
      key: 'test-needs-bot-form',
      match: 'section:tp',
      Component: NeedsBotForm,
    });
    const binding = {
      mode: 'create' as const,
      botVars: null,
      setBotVars: () => undefined,
    };
    const { queryByTestId } = render(
      <BotVarBindingContext.Provider value={binding as never}>
        <BotFieldExtensionSlot path="section:tp" kind="section" />
      </BotVarBindingContext.Provider>
    );
    expect(queryByTestId('needs-form')).toBeNull();
  });
});
