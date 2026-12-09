/** Self-serve feature betas (main-app spec 395). Cloud only. */
const programSelection = `
  alpha
  features {
    key
    label
    status
    startDate
    selfServe
    paperOnly
    description
    docsUrl
    tryUrl
    tryLabel
    access
    liveAllowed
    via
  }`;

export const betaQueries = {
  betaProgram: () => ({
    query: `query betaProgram { betaProgram {${programSelection}} }`,
    variables: {},
  }),
  joinBeta: (key: string) => ({
    query: `mutation joinBeta($input: betaKeyInput!) {
      joinBeta(input: $input) { status reason data {${programSelection}} }
    }`,
    variables: { input: { key } },
  }),
  leaveBeta: (key: string) => ({
    query: `mutation leaveBeta($input: betaKeyInput!) {
      leaveBeta(input: $input) { status reason data {${programSelection}} }
    }`,
    variables: { input: { key } },
  }),
};
