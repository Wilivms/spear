# Proposal: ERC-1271 for Bloxchain accounts

`ERC1271BasicAccount` is a `BasicAccount` that answers ERC-1271 with its owner's signature. S.P.E.A.R. needs it for ENSIP-28: today the Bloxchain account listed in each agent's ENS name has no verifiable consent proof, because `BasicAccount` has no `isValidSignature`.

Not used by S.P.E.A.R. onchain: the hook only accepts official clones (`isClone`), so this has to land upstream first. [`PR.md`](PR.md) is the pull request text for PracticalParticle/Bloxchain-Protocol; it has not been sent.

```bash
npm install
forge test
```

`lib/` holds symlinks to the Bloxchain and forge-std submodules of [`contracts/lib`](../../contracts/lib). Needs solc 0.8.35 (Bloxchain's pragma).
