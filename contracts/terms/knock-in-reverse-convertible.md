# Term Sheet — S.P.E.A.R. Knock-In Reverse Convertible (sKIRC)

| Field | Value |
|---|---|
| Issuer | S.P.E.A.R. demo issuer |
| Underlying | SPX-like index (simulated on Sepolia, 8 decimals) |
| Denomination | 100 USDC per note |
| Settlement currency | USDC |
| Initial level | Index level recorded on the strike date |
| Coupon | 8% of the denomination, paid at maturity, unconditional |
| Strike | 100% of the initial level |
| Knock-in barrier | 60% of the initial level |
| Observation dates | Three, the last one is the maturity date |
| Risk class | 3 |

## Barrier event

A barrier event occurs if the index level on **any observation date, including the final one**, is **at or below** 60% of the initial level.

## Redemption at maturity

Let *Final* be the index level on the maturity date.

- If **no barrier event** occurred, or *Final* is **at or above** the strike: the holder receives `100` USDC per note.
- If a barrier event occurred **and** *Final* is **below** the strike: the holder receives `100 × Final / Initial` USDC per note.
- In both cases the coupon of `8` USDC per note is added.

## Notes

- The holder can lose most of the capital. The coupon does not depend on the path.
- Settlement is computed onchain by the payoff contract from the oracle fixings. Redemption is limited to the issuer's USDC escrow.
