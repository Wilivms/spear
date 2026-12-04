// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IValidationHook} from "continuous-clearing-auction/interfaces/IValidationHook.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {ForkBase, IPermissionedResolver} from "./ForkBase.sol";
import {SpearValidationHook} from "../../src/SpearValidationHook.sol";

contract HookForkTest is ForkBase {
    SpearValidationHook hook;
    address auction = makeAddr("auction");
    address alpha;
    IPermissionedResolver alphaResolver;
    uint64 expiry;

    string constant ALPHA = "alpha";

    function setUp() public {
        setUpFork();
        expiry = uint64(block.timestamp + 30 days);
        hook = new SpearValidationHook(ETH_REGISTRY, FLEET, BLOX_FACTORY, 2);
        hook.bindAuction(auction);
        (alpha, alphaResolver) = setupAgent(ALPHA, 1_000e6, 3, expiry);
    }

    function _validate(uint128 amount, address owner, address sender, bytes memory hookData) internal {
        vm.prank(auction);
        hook.validate(0, amount, owner, sender, hookData);
    }

    function test_realEnsAndBloxchainState() public view {
        assertTrue(BLOX_FACTORY.isClone(alpha));
        assertEq(ETH_REGISTRY.getSubregistry(FLEET), address(fleet));
        assertEq(fleet.getResolver(ALPHA), address(alphaResolver));
        assertEq(hook.nodeOf(ALPHA), nodeOf(ALPHA));
        assertEq(hook.dnsEncode(ALPHA), dnsName(ALPHA));
        assertEq(fleet.getOwner(uint256(keccak256(bytes(ALPHA)))), human);
    }

    function test_supportsInterface() public view {
        assertTrue(hook.supportsInterface(type(IValidationHook).interfaceId));
        assertTrue(hook.supportsInterface(type(IERC165).interfaceId));
    }

    function test_allowedBidAccumulates() public {
        _validate(400e6, alpha, alpha, abi.encode(ALPHA));
        _validate(600e6, alpha, alpha, abi.encode(ALPHA));
        assertEq(hook.notionalOf(alpha), 1_000e6);
    }

    function test_revert_notAuction() public {
        vm.expectRevert(SpearValidationHook.NotAuction.selector);
        hook.validate(0, 1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_bindTwiceOrByStranger() public {
        vm.expectRevert(SpearValidationHook.AuctionAlreadyBound.selector);
        hook.bindAuction(address(1));
        SpearValidationHook fresh = new SpearValidationHook(ETH_REGISTRY, FLEET, BLOX_FACTORY, 2);
        vm.prank(human);
        vm.expectRevert(SpearValidationHook.NotDeployer.selector);
        fresh.bindAuction(address(1));
    }

    function test_revert_senderMustBeOwner() public {
        vm.expectRevert(SpearValidationHook.SenderMustBeOwner.selector);
        _validate(1, human, alpha, abi.encode(ALPHA));
    }

    function test_revert_notBloxchainAccount() public {
        vm.expectRevert(SpearValidationHook.NotBloxchainAccount.selector);
        _validate(1, human, human, abi.encode(ALPHA));
    }

    function test_revert_missingLabel() public {
        vm.expectRevert(SpearValidationHook.MissingEnsLabel.selector);
        _validate(1, alpha, alpha, "");
    }

    function test_revert_unregisteredName() public {
        vm.expectRevert(SpearValidationHook.EnsNameMismatch.selector);
        _validate(1, alpha, alpha, abi.encode("nobody"));
    }

    function test_revert_nameOfAnotherAccount() public {
        address other = cloneAccount();
        vm.expectRevert(SpearValidationHook.EnsNameMismatch.selector);
        _validate(1, other, other, abi.encode(ALPHA));
    }

    function test_revert_noMandate() public {
        vm.prank(human);
        alphaResolver.setData(dnsName(ALPHA), "spear.mandate", "");
        vm.expectRevert(SpearValidationHook.NoMandate.selector);
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_malformedMandate() public {
        vm.prank(human);
        alphaResolver.setData(dnsName(ALPHA), "spear.mandate", abi.encode(uint256(1), uint256(300), uint256(expiry)));
        vm.expectRevert(SpearValidationHook.NoMandate.selector);
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_riskClassTooHigh() public {
        vm.prank(human);
        alphaResolver.setData(dnsName(ALPHA), "spear.mandate", mandate(1_000e6, 1, expiry));
        vm.expectRevert(abi.encodeWithSelector(SpearValidationHook.RiskClassTooHigh.selector, 2, 1));
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_notionalCapExceeded() public {
        _validate(700e6, alpha, alpha, abi.encode(ALPHA));
        vm.expectRevert(abi.encodeWithSelector(SpearValidationHook.NotionalCapExceeded.selector, 1_001e6, 1_000e6));
        _validate(301e6, alpha, alpha, abi.encode(ALPHA));
    }

    function test_timeTravel_mandateExpiry() public {
        uint256 start = block.timestamp;
        for (uint256 day; day < 30; ++day) {
            vm.warp(start + day * 1 days);
            _validate(1, alpha, alpha, abi.encode(ALPHA));
        }
        vm.warp(expiry);
        _validate(1, alpha, alpha, abi.encode(ALPHA));
        vm.warp(expiry + 1);
        vm.expectRevert(abi.encodeWithSelector(SpearValidationHook.MandateExpired.selector, expiry));
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_agentCannotEditItsOwnMandate() public {
        bytes memory fat = mandate(type(uint128).max, 255, type(uint64).max);
        vm.prank(alpha);
        vm.expectRevert();
        alphaResolver.setData(dnsName(ALPHA), "spear.mandate", fat);
        vm.prank(makeAddr("agent-key"));
        vm.expectRevert();
        alphaResolver.setData(dnsName(ALPHA), "spear.mandate", fat);
        vm.prank(alpha);
        vm.expectRevert();
        alphaResolver.setAddress(dnsName(ALPHA), 60, abi.encodePacked(alpha));
        _validate(1_000e6, alpha, alpha, abi.encode(ALPHA));
        vm.expectRevert(abi.encodeWithSelector(SpearValidationHook.NotionalCapExceeded.selector, 1_000e6 + 1, 1_000e6));
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_nameOwnedBySomeoneElse() public {
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        address strangerAccount = BLOX_FACTORY.cloneBlox(stranger, broadcaster, stranger, 1 days);
        vm.prank(human);
        alphaResolver.setAddress(dnsName(ALPHA), 60, abi.encodePacked(strangerAccount));
        vm.expectRevert(SpearValidationHook.PrincipalMismatch.selector);
        _validate(1, strangerAccount, strangerAccount, abi.encode(ALPHA));
    }

    function test_humanRevokesAgentByChangingAddr() public {
        _validate(1, alpha, alpha, abi.encode(ALPHA));
        vm.prank(human);
        alphaResolver.setAddress(dnsName(ALPHA), 60, abi.encodePacked(address(0)));
        vm.expectRevert(SpearValidationHook.EnsNameMismatch.selector);
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_noFleetRegistry() public {
        SpearValidationHook orphan = new SpearValidationHook(ETH_REGISTRY, "spear-fork-no-fleet", BLOX_FACTORY, 2);
        vm.expectRevert(SpearValidationHook.NoFleetRegistry.selector);
        orphan.check(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_revert_nameOutsideFleet() public {
        address outsider = cloneAccount();
        IPermissionedResolver outsiderResolver = deployResolver(keccak256("spear-fork-outsider"));
        registerName("spear-fork-outsider", address(0), address(outsiderResolver));
        vm.expectRevert(SpearValidationHook.EnsNameMismatch.selector);
        _validate(1, outsider, outsider, abi.encode("spear-fork-outsider"));
    }

    function test_humanRevokesAgentByUnregisteringSubname() public {
        _validate(1, alpha, alpha, abi.encode(ALPHA));
        vm.prank(human);
        fleet.unregister(uint256(keccak256(bytes(ALPHA))));
        vm.expectRevert(SpearValidationHook.EnsNameMismatch.selector);
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function _delegateStatus() internal {
        bytes memory setter = abi.encodeCall(IPermissionedResolver.setText, (dnsName(ALPHA), "agent-status", ""));
        vm.prank(human);
        alphaResolver.grantSetterRoles(setter, alpha);
    }

    function test_agentWritesOnlyItsStatus() public {
        _delegateStatus();
        vm.prank(alpha);
        alphaResolver.setText(dnsName(ALPHA), "agent-status", "bid 10000 USDC at max 101.00 on Capital-Protected Note");
        assertEq(
            readText(alphaResolver, ALPHA, "agent-status"), "bid 10000 USDC at max 101.00 on Capital-Protected Note"
        );

        bytes memory fat = mandate(type(uint128).max, 255, type(uint64).max);
        vm.prank(alpha);
        vm.expectRevert();
        alphaResolver.setData(dnsName(ALPHA), "spear.mandate", fat);
        vm.prank(alpha);
        vm.expectRevert();
        alphaResolver.setText(dnsName(ALPHA), "description", "unlimited mandate");
        vm.prank(alpha);
        vm.expectRevert();
        alphaResolver.setAddress(dnsName(ALPHA), 60, abi.encodePacked(alpha));

        _validate(1_000e6, alpha, alpha, abi.encode(ALPHA));
        vm.expectRevert(abi.encodeWithSelector(SpearValidationHook.NotionalCapExceeded.selector, 1_000e6 + 1, 1_000e6));
        _validate(1, alpha, alpha, abi.encode(ALPHA));
    }

    function test_agentCannotGrantItselfMore() public {
        _delegateStatus();
        bytes memory setter = abi.encodeCall(IPermissionedResolver.setData, (dnsName(ALPHA), "spear.mandate", ""));
        vm.prank(alpha);
        vm.expectRevert();
        alphaResolver.grantSetterRoles(setter, alpha);
    }
}
