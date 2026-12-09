/**
 * The coin a base asset stands for, ignoring a contract size multiplier
 * (`1000PEPE`, `1MBABYDOGE`, `SHIB1000` → PEPE, BABYDOGE, SHIB). Same rule
 * as the engine's blacklist check.
 */
export const coinKey = (asset: string) =>
  `${asset ?? ''}`
    .toUpperCase()
    .replace(/^(?:10{2,}|1M)(?=[A-Z][A-Z0-9]+$)/, '')
    .replace(/([A-Z]{2})10{2,}$/, '$1');
