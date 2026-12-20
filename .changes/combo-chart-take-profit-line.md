---
bump: patch
section: Changed
---
- Combo deal charts draw the take profit as a line at the price where it closes the deal now. The line moves as grid orders fill and funding is paid.
- Combo deal charts and order tables with smart grids on no longer show planned grid orders past the point where take profit closes the deal. Orders resting on the exchange are always shown.
- Combo deal charts draw the stop loss at the price where it closes the deal. It was drawn as a price move from the average, but a combo stop loss is a percentage of the deal's profit and loss.
