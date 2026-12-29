---
bump: patch
section: Fixed
---
- Terminal: a trade sized in coins is no longer refused with "Order amount must be more than…" because of a leftover DCA order size while DCA is off
- Terminal and bot forms: a main order sized in coins below the exchange minimum is now refused before it is sent, as it already was for orders sized in the quote currency
