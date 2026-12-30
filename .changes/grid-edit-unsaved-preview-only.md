---
bump: patch
section: Fixed
---
- Grid bot edit page: while there are unsaved changes to the range, budget, levels or other grid settings, the chart shows only the preview of the edited grid. The bot's open orders come back once the change is saved or undone. Before, an open order hid the preview on the same level, so a budget change left the chart unchanged
