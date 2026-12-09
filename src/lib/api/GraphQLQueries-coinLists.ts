import type {
  CreateCoinListInput,
  UpdateCoinListInput,
} from '@/types/coinLists';

/** Spec 404 — GraphQL operations for coin lists. */
const COIN_LIST_FIELDS = `
  id
  name
  role
  source
  quote
  coins { asset addedAt }
  updated
  version
  pending { coins quote at }
  followers { id name type }
`;

export const coinListQueries = {
  getCoinLists: () => ({
    query: `
      query GetCoinLists {
        getCoinLists { status reason data { ${COIN_LIST_FIELDS} } }
      }
    `,
    variables: {},
  }),

  getBuiltInCoinLists: () => ({
    query: `
      query GetBuiltInCoinLists {
        getBuiltInCoinLists { status reason data { key name description coins } }
      }
    `,
    variables: {},
  }),

  createCoinList: (input: CreateCoinListInput) => ({
    query: `
      mutation CreateCoinList($input: CreateCoinListInput!) {
        createCoinList(input: $input) { status reason data { ${COIN_LIST_FIELDS} } }
      }
    `,
    variables: { input },
  }),

  updateCoinList: (input: UpdateCoinListInput) => ({
    query: `
      mutation UpdateCoinList($input: UpdateCoinListInput!) {
        updateCoinList(input: $input) { status reason data { ${COIN_LIST_FIELDS} } }
      }
    `,
    variables: { input },
  }),

  /** Spec 406: apply staged edits and update the bots that follow. */
  commitCoinLists: (ids: string[]) => ({
    query: `
      mutation CommitCoinLists($ids: [ID!]!) {
        commitCoinLists(ids: $ids) { status reason data }
      }
    `,
    variables: { ids },
  }),

  discardCoinListChanges: (ids: string[]) => ({
    query: `
      mutation DiscardCoinListChanges($ids: [ID!]!) {
        discardCoinListChanges(ids: $ids) { status reason data }
      }
    `,
    variables: { ids },
  }),

  deleteCoinList: (id: string) => ({
    query: `
      mutation DeleteCoinList($input: DeleteCoinListInput!) {
        deleteCoinList(input: $input) { status reason }
      }
    `,
    variables: { input: { id } },
  }),
};
