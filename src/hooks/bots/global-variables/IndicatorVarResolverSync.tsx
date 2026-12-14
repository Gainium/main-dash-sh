import { useContext, useEffect } from 'react';
import { QueryClientContext } from '@tanstack/react-query';

import type { IndicatorStore } from '@/stores/indicatorStore';
import type { IndicatorConfig } from '@/types/indicators/indicators';

import { useIndicatorVarValues } from './useIndicatorVarValues';

/**
 * Keeps the bot form's chart store resolving indicator fields bound to a
 * global variable. The form writes its saved literals to the store on every
 * update, so without this the chart drew those (an ATH threshold of 80) while
 * the bot ran on the variable (50). Bindings come from the form itself, so an
 * unbind or rebind in the form shows on the chart at once.
 */
export function IndicatorVarResolverSync({ store }: { store: IndicatorStore }) {
  // The variable values are fetched through React Query; a form mounted
  // without a client (isolated renders) just draws the saved literals.
  const client = useContext(QueryClientContext);
  return client ? <ResolverSync store={store} /> : null;
}

function ResolverSync({ store }: { store: IndicatorStore }) {
  const resolve = useIndicatorVarValues();
  useEffect(() => {
    store.setIndicatorResolver(
      resolve as unknown as (i: IndicatorConfig) => IndicatorConfig
    );
    return () => store.setIndicatorResolver(null);
  }, [store, resolve]);
  return null;
}
