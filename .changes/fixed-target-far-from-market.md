---
bump: patch
section: Fixed
---
- **The terminal form no longer crashes when you switch a short to a much cheaper coin.** A take profit price left over from the previous coin made the form rewrite its percentage without end, and a saved draft with that price crashed again on every reload. A take profit price almost exactly at the market no longer crashes it either.
