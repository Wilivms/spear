# Term Sheet — S.P.E.A.R. Capital-Protected Note (sCPN)

| Field | Value |
|---|---|
| Issuer | S.P.E.A.R. demo issuer |
| Underlying | SPX-like index (simulated on Sepolia, 8 decimals) |
| Denomination | 100 USDC per note |
| Settlement currency | USDC |
| Initial level | Index level recorded on the strike date |
| Observation dates | One: the maturity date |
| Risk class | 1 |

## Redemption at maturity

Let *Final* be the index level on the maturity date and *Initial* the initial level.

- The note returns **100% of the denomination** in all cases (capital protection).
- In addition, the holder receives **70% of the rise** of the underlying: `100 × 70% × max(0, Final / Initial − 1)` USDC per note.
- There is no cap on the participation.

## Notes

- No coupon is paid before maturity.
- Settlement is computed onchain by the payoff contract from the oracle fixings. Redemption is limited to the issuer's USDC escrow.
