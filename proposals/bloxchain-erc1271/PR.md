# feat(account): ERC-1271 for BasicAccount

## Summary

`BasicAccount` cannot sign. It has no `isValidSignature`, so any protocol that asks a smart account to prove consent through ERC-1271 gets no answer from a Bloxchain account. This PR adds `ERC1271BasicAccount`, a `BasicAccount` that answers ERC-1271: a signature is valid when the account's current owner produced it. Nothing else changes.

## Why

We hit this while building S.P.E.A.R. (ETHGlobal Agentic Markets, December 2026). Each AI agent acts only through a Bloxchain account, and its ENS name lists that account under ENSIP-28 (owned accounts). ENSIP-28 asks every listed account for a consent proof, and for a smart account that proof is checked with ERC-1271. A `BasicAccount` clone cannot produce one, so the account the agent actually uses is the only one we cannot prove. The same gap blocks EIP-2612 permits to a Bloxchain account, Permit2 signature transfers, SIWE for smart accounts and most offchain order books.

We kept the official clone anyway: our auction hook trusts an account because `BasicFactory.isClone` says it is one of yours, and a fork of the account would lose that.

## Change

```solidity
contract ERC1271BasicAccount is BasicAccount, IERC1271 {
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        if (!initialized()) return 0xffffffff;
        (address signer, ECDSA.RecoverError err, ) = ECDSA.tryRecover(hash, signature);
        if (err == ECDSA.RecoverError.NoError && signer != address(0) && signer == owner()) return IERC1271.isValidSignature.selector;
        return 0xffffffff;
    }
}
```

- Valid signer: `owner()` only. The broadcaster and the recovery address cannot sign for the account, and runtime roles cannot either. Ownership only moves through `SecureOwnable`'s transfer to the recovery address (after the timelock, or at once with the owner's own signed approval), so the signer changes only when the owner does.
- Never reverts: a malformed signature, a high-s signature (OpenZeppelin `ECDSA`) or an uninitialized clone returns `0xffffffff`. `owner()` reverts on a blank clone, hence the `initialized()` check.
- `BasicAccount`'s guard, roles, timelock bounds and payment rules are inherited untouched.

The same body could go directly into `BasicAccount`, or into `Account` so every pattern gets it. We kept it as a subclass to make the review small; we can move it wherever you prefer.

## Replay across accounts of the same owner

With owner-only validation, one owner signature is valid for every account that owner controls. That is harmless for typed data that names the account: ENSIP-28 `Consent` includes `account`, EIP-2612 and Permit2 include the owner address. It is not harmless for a raw hash that does not name the verifying contract. The standard fix is ERC-7739 defensive rehashing (nested typed data). We left it out to keep this PR minimal and would be happy to add it here or in a follow-up.

## Tests

`test/ERC1271BasicAccount.t.sol`, 11 tests, all passing with solc 0.8.35, `via_ir`, `osaka`, like this repo:

- owner signature valid; stranger, wrong hash, empty, short, bad `v` and high-s signatures invalid, without reverting
- fuzz: only the owner key ever validates
- uninitialized clone accepts nothing
- ENSIP-28 end to end: an owner-signed `Consent` digest verifies through OpenZeppelin `SignatureChecker` for the extended account, and does not for today's `BasicAccount`
- a consent signed for one account does not verify for a sibling account of the same owner
- `BasicAccount` behaviour unchanged (owner, timelock bounds)

## Deployment

A new implementation would have to be registered with `BasicFactory` so that its clones pass `isClone`. Existing clones point to the current implementation and keep it.

## Disclosure

Written with Claude (Anthropic) during the hackathon, reviewed and submitted by Wiliams.
