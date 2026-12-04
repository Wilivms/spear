// SPDX-License-Identifier: MPL-2.0
pragma solidity 0.8.35;

import "@openzeppelin/contracts/interfaces/IERC1271.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@bloxchain/account/BasicAccount.sol";

/**
 * @title ERC1271BasicAccount
 * @dev BasicAccount that answers ERC-1271: a signature is valid for this account when it was
 *      produced by the account's current owner. Nothing else changes: the guard, the roles,
 *      the timelocks and the payment rules are BasicAccount's.
 *
 *      Typed data that names the account (ENSIP-28 Consent, EIP-2612 permits, Permit2) cannot
 *      be replayed on another account of the same owner. Raw hashes that do not name the
 *      account can be: see the replay note in the PR text (ERC-7739 nesting is the follow-up).
 */
contract ERC1271BasicAccount is BasicAccount, IERC1271 {
    bytes4 internal constant INVALID_SIGNATURE = 0xffffffff;

    function isValidSignature(bytes32 hash, bytes calldata signature) external view override returns (bytes4) {
        if (!initialized()) return INVALID_SIGNATURE;
        (address signer, ECDSA.RecoverError recoverError, ) = ECDSA.tryRecover(hash, signature);
        if (recoverError == ECDSA.RecoverError.NoError && signer != address(0) && signer == owner()) {
            return IERC1271.isValidSignature.selector;
        }
        return INVALID_SIGNATURE;
    }
}
