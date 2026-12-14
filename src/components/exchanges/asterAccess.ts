/**
 * Who is offered Aster when adding an exchange.
 *
 * Aster opens on the cloud first, to an invited group: the beta `aster`, which
 * only an admin can grant (it is never listed to join). The pickers hide every
 * Aster pick unless the user has access; existing Aster connections are not
 * affected. Self-hosted does not offer Aster yet, so it is hidden there too.
 * The server refuses the add on its own; this only keeps the picker honest.
 */
import { IS_CLOUD } from '@/config/mode';
import {
  gateOf,
  useBetaProgram,
  type BetaProgram,
} from '@/hooks/useBetaProgram';
import { ExchangeEnum } from '@/types/exchange.types';

export const ASTER_BETA_KEY = 'aster';

/** Every Aster pick, the dashboard-only combined ones included. */
export const ASTER_PROVIDER_IDS: readonly ExchangeEnum[] = [
  ExchangeEnum.aster,
  ExchangeEnum.asterUsdm,
  ExchangeEnum.asterAll,
  ExchangeEnum.paperAster,
  ExchangeEnum.paperAsterUsdm,
  ExchangeEnum.paperAsterAll,
];

export const isAsterProvider = (id: ExchangeEnum | string | null | undefined) =>
  !!id && (ASTER_PROVIDER_IDS as readonly string[]).includes(`${id}`);

/** Pure: may this user add Aster, given the edition and the loaded program. */
export const asterOffered = (
  cloud: boolean,
  program: BetaProgram | null | undefined,
): boolean => cloud && gateOf(program, ASTER_BETA_KEY) === 'allowed';

/**
 * Pure: the picks without Aster unless `allowed`. `keep` is the provider of the
 * connection being edited, which stays so the form can show it.
 */
export const withoutAsterUnlessAllowed = <T extends { id: ExchangeEnum }>(
  configs: readonly T[],
  allowed: boolean,
  keep?: ExchangeEnum | null,
): T[] =>
  allowed
    ? [...configs]
    : configs.filter((c) => !isAsterProvider(c.id) || c.id === keep);

/** False until the beta program has loaded (never flashes Aster). */
export function useAsterOffered(): boolean {
  const { program } = useBetaProgram();
  return asterOffered(IS_CLOUD, program);
}
