// SPDX-License-Identifier: MPL-2.0
pragma solidity 0.8.35;

import "forge-std/Test.sol";
import "@openzeppelin/contracts/proxy/Clones.sol";
import "@openzeppelin/contracts/interfaces/IERC1271.sol";
import "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import "@bloxchain/account/BasicAccount.sol";
import "@bloxchain/core/lib/utils/SharedValidation.sol";
import "../src/ERC1271BasicAccount.sol";

contract ERC1271BasicAccountTest is Test {
    bytes32 internal constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId)");
    bytes32 internal constant CONSENT_TYPEHASH = keccak256("Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)");
    bytes4 internal constant MAGIC = IERC1271.isValidSignature.selector;
    bytes4 internal constant INVALID = 0xffffffff;

    uint256 internal constant OWNER_KEY = 0xA11CE;
    uint256 internal constant STRANGER_KEY = 0xB0B;

    address internal owner;
    ERC1271BasicAccount internal account;
    BasicAccount internal plain;

    function setUp() public {
        owner = vm.addr(OWNER_KEY);
        account = ERC1271BasicAccount(payable(Clones.clone(address(new ERC1271BasicAccount()))));
        account.initialize(owner, vm.addr(2), vm.addr(3), 1 days, address(0));
        plain = BasicAccount(payable(Clones.clone(address(new BasicAccount()))));
        plain.initialize(owner, vm.addr(2), vm.addr(3), 1 days, address(0));
    }

    function _sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _consentDigest(bytes32 node, address listed, uint256 expiresAt) internal view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("ENS Name Owned Accounts"), keccak256("1"), block.chainid));
        bytes32 structHash = keccak256(abi.encode(CONSENT_TYPEHASH, node, block.chainid, listed, expiresAt));
        return MessageHashUtils.toTypedDataHash(domain, structHash);
    }

    function test_ownerSignatureIsValid() public view {
        bytes32 digest = keccak256("any message");
        assertEq(account.isValidSignature(digest, _sign(OWNER_KEY, digest)), MAGIC);
    }

    function test_strangerSignatureIsInvalid() public view {
        bytes32 digest = keccak256("any message");
        assertEq(account.isValidSignature(digest, _sign(STRANGER_KEY, digest)), INVALID);
    }

    function test_signatureOverAnotherHashIsInvalid() public view {
        bytes memory signature = _sign(OWNER_KEY, keccak256("signed"));
        assertEq(account.isValidSignature(keccak256("presented"), signature), INVALID);
    }

    function test_malformedSignatureDoesNotRevert() public view {
        bytes32 digest = keccak256("any message");
        assertEq(account.isValidSignature(digest, hex""), INVALID);
        assertEq(account.isValidSignature(digest, hex"deadbeef"), INVALID);
        bytes memory signature = _sign(OWNER_KEY, digest);
        signature[64] = bytes1(uint8(29));
        assertEq(account.isValidSignature(digest, signature), INVALID);
    }

    function test_highSSignatureIsRejected() public view {
        bytes32 digest = keccak256("any message");
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(OWNER_KEY, digest);
        uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes memory malleable = abi.encodePacked(r, bytes32(n - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        assertEq(account.isValidSignature(digest, malleable), INVALID);
    }

    function test_uninitializedCloneAcceptsNothing() public {
        ERC1271BasicAccount blank = ERC1271BasicAccount(payable(Clones.clone(address(new ERC1271BasicAccount()))));
        bytes32 digest = keccak256("any message");
        assertEq(blank.isValidSignature(digest, _sign(OWNER_KEY, digest)), INVALID);
        assertEq(blank.isValidSignature(digest, hex""), INVALID);
    }

    function test_fuzz_onlyTheOwnerKeySigns(uint256 key, bytes32 digest) public view {
        key = bound(key, 1, 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364140);
        bytes4 expected = vm.addr(key) == owner ? MAGIC : INVALID;
        assertEq(account.isValidSignature(digest, _sign(key, digest)), expected);
    }

    function test_ensip28ConsentVerifiesForTheExtendedAccount() public view {
        bytes32 node = keccak256("alpha.spear.eth");
        uint256 expiresAt = block.timestamp + 365 days;
        bytes32 digest = _consentDigest(node, address(account), expiresAt);
        bytes memory signature = _sign(OWNER_KEY, digest);
        assertTrue(SignatureChecker.isValidSignatureNow(address(account), digest, signature));
    }

    function test_ensip28ConsentCannotVerifyForTodaysBasicAccount() public view {
        bytes32 node = keccak256("alpha.spear.eth");
        uint256 expiresAt = block.timestamp + 365 days;
        bytes32 digest = _consentDigest(node, address(plain), expiresAt);
        bytes memory signature = _sign(OWNER_KEY, digest);
        assertFalse(SignatureChecker.isValidSignatureNow(address(plain), digest, signature));
    }

    function test_consentForOneAccountDoesNotVerifyForAnother() public {
        ERC1271BasicAccount sibling = ERC1271BasicAccount(payable(Clones.clone(address(new ERC1271BasicAccount()))));
        sibling.initialize(owner, vm.addr(2), vm.addr(3), 1 days, address(0));
        bytes32 node = keccak256("alpha.spear.eth");
        uint256 expiresAt = block.timestamp + 365 days;
        bytes memory signature = _sign(OWNER_KEY, _consentDigest(node, address(account), expiresAt));
        assertFalse(SignatureChecker.isValidSignatureNow(address(sibling), _consentDigest(node, address(sibling), expiresAt), signature));
    }

    function test_basicAccountBehaviourIsUnchanged() public {
        assertEq(account.owner(), owner);
        assertEq(account.getTimeLockPeriodSec(), 1 days);
        ERC1271BasicAccount fresh = ERC1271BasicAccount(payable(Clones.clone(address(new ERC1271BasicAccount()))));
        vm.expectRevert(abi.encodeWithSelector(SharedValidation.InvalidTimeLockPeriod.selector, 90 days + 1));
        fresh.initialize(owner, vm.addr(2), vm.addr(3), 90 days + 1, address(0));
    }
}
