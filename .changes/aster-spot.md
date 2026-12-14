---
bump: minor
section: Added
---
- Aster spot: live and paper Aster Spot connections and an "Aster Spot & Futures" pick that creates both legs from one API wallet. The API wallet is approved for spot and perpetuals; on the free plan the builder fee is approved on the markets the connection trades, and the connect flow reads the approvals back from Aster before saving, asking once more only for a market whose approval is missing. Re-approving the builder fee covers every market the wallet's connections trade.
