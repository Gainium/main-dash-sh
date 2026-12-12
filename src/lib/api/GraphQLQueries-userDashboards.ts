/** Spec 424 — GraphQL operations for the user's server-side dashboards. */
const USER_DASHBOARD_FIELDS = `
  key
  value
  version
  updated
  clearedAt
`;

export const userDashboardQueries = {
  getUserDashboards: () => ({
    query: `
      query GetUserDashboards {
        getUserDashboards { status reason data { ${USER_DASHBOARD_FIELDS} } }
      }
    `,
    variables: {},
  }),

  saveUserDashboard: (input: {
    key: string;
    value: string;
    baseVersion: number;
  }) => ({
    query: `
      mutation SaveUserDashboard($input: SaveUserDashboardInput!) {
        saveUserDashboard(input: $input) {
          status
          reason
          data { saved dashboard { ${USER_DASHBOARD_FIELDS} } }
        }
      }
    `,
    variables: { input },
  }),
};
