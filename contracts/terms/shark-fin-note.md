# Term Sheet — S.P.E.A.R. Shark-Fin Note (sFIN)

| Field | Value |
|---|---|
| Issuer | S.P.E.A.R. demo issuer |
| Underlying | SPX-like index (simulated on Sepolia, 8 decimals) |
| Denomination | 100 USDC per note |
| Settlement currency | USDC |
| Initial level | Index level recorded on the strike date |
| Capital protection | 100% of the denomination |
| Participation | 100% of the rise of the underlying |
| Knock-out level | 130% of the initial level |
| Rebate | 5% of the denomination |
| Observation dates | Three, the last one is the maturity date |
| Risk class | 2 |

## Knock-out event

A knock-out event occurs if the index level on **any observation date, including the final one**, is **at or above** 130% of the initial level.

## Redemption at maturity

Let *Final* be the index level on the maturity date.

- If a **knock-out event** occurred: the holder receives `105` USDC per note (denomination plus the rebate), whatever the final level.
- Otherwise: the holder receives `100 + 100 × 100% × max(0, Final / Initial − 1)` USDC per note.

## Notes

- The payoff is discontinuous: a level just below 130% pays almost 130 USDC, a level at 130% pays 105 USDC.
- Settlement is computed onchain by the payoff contract from the oracle fixings. Redemption is limited to the issuer's USDC escrow.
