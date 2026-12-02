/**
 * The variable-binding slice of the bot form (`mode`, `botVars`, setter) on
 * its own, for a settings form that is not a `BotFormProvider` (the Signal
 * Bot form). `useOptionalBotFormBinding` reads it when there is no bot form
 * above, so `FieldVariableBinding` / `InputButtonsSlider` bind the same way.
 */
import { createContext, type Dispatch, type SetStateAction } from 'react';

import type { BotVars } from '@/types';
import type { BotFormMode } from './BotFormProvider';

export interface BotVarBindingContextValue {
  mode: BotFormMode;
  botVars: BotVars | null;
  setBotVars: Dispatch<SetStateAction<BotVars | null>>;
}

export const BotVarBindingContext =
  createContext<BotVarBindingContextValue | null>(null);
