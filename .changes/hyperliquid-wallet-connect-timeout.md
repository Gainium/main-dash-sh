---
bump: patch
section: Fixed
---
- Hyperliquid wallet connect and renewal no longer spin forever when the wallet never answers: after 60 seconds they stop, say the wallet did not respond, and can be retried. A request already waiting in the wallet is now named as such.
