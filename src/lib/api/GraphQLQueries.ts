import * as fragments from './GraphQLQueries-fragments';
import { botQueries } from './GraphQLQueries-bot-queries';
import { dealQueries } from './GraphQLQueries-deal-queries';
import { userQueries } from './GraphQLQueries-user-queries';
import { exchangeQueries } from './GraphQLQueries-exchange-queries';
import { otherQueries } from './GraphQLQueries-other-queries';
import { variableQueries } from './GraphQLQueries-variables';
import { coinListQueries } from './GraphQLQueries-coinLists';
import { userDashboardQueries } from './GraphQLQueries-userDashboards';

const GraphQlQuery = {
  ...fragments,
  ...botQueries,
  ...dealQueries,
  ...userQueries,
  ...exchangeQueries,
  ...otherQueries,
  ...variableQueries,
  ...coinListQueries,
  ...userDashboardQueries,
};

export default GraphQlQuery;
