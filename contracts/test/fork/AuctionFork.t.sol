// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {
    AuctionParameters,
    IContinuousClearingAuction
} from "continuous-clearing-auction/interfaces/IContinuousClearingAuction.sol";
import {IContinuousClearingAuctionFactory} from
    "continuous-clearing-auction/interfaces/IContinuousClearingAuctionFactory.sol";
import {IStepStorage} from "continuous-clearing-auction/interfaces/IStepStorage.sol";
import {ValidationHookLib} from "continuous-clearing-auction/libraries/ValidationHookLib.sol";
import {ForkBase} from "./ForkBase.sol";
import {SpearValidationHook} from "../../src/SpearValidationHook.sol";
import {SpearOracle} from "../../src/SpearOracle.sol";
import {SpearNote} from "../../src/SpearNote.sol";
import {CapitalProtectedNote} from "../../src/payoffs/CapitalProtectedNote.sol";
import {V4PoolSeeder} from "../../src/libraries/V4PoolSeeder.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";

interface IERC721Owner {
    function ownerOf(uint256 tokenId) external view returns (address);
}

interface IPermit2Allowance {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

contract AuctionForkTest is ForkBase {
    uint256 constant TICK = (uint256(1e6) << 96) / 1e18;
    uint256 constant SUPPLY = 1_000e18;
    uint64 constant DURATION = 100;

    SpearValidationHook hook;
    SpearNote note;
    IContinuousClearingAuction auction;
    address alpha;
    address beta;
    address rogue;
    uint64 startBlock;

    function setUp() public {
        setUpFork();
        uint64 expiry = uint64(block.timestamp + 30 days);
        (alpha,) = setupAgent("spear-fork-alpha", 100_000e6, 3, expiry);
        (beta,) = setupAgent("spear-fork-beta", 20_000e6, 2, expiry);
        (rogue,) = setupAgent("spear-fork-rogue", 1_000e6, 1, expiry);

        SpearOracle oracle = new SpearOracle(human, "SPX-like index (simulated)");
        CapitalProtectedNote payoff = new CapitalProtectedNote(100e6, 5_000e8, 10_000, 7_000);
        uint64[] memory dates = new uint64[](1);
        dates[0] = uint64(block.timestamp + 7 days);
        note = new SpearNote(
            "SPEAR Capital-Protected Note",
            "sCPN",
            SpearNote.Terms(human, USDC, payoff, oracle, keccak256("cpn"), "terms/cpn.md", 1, dates, SUPPLY)
        );
        hook = new SpearValidationHook(ETH_REGISTRY, BLOX_FACTORY, 1);

        startBlock = uint64(block.number + 1);
        AuctionParameters memory params = AuctionParameters({
            currency: address(USDC),
            tokensRecipient: human,
            fundsRecipient: human,
            startBlock: startBlock,
            endBlock: startBlock + DURATION,
            claimBlock: startBlock + DURATION,
            tickSpacing: TICK,
            validationHook: address(hook),
            floorPrice: 90 * TICK,
            requiredCurrencyRaised: 0,
            auctionStepsData: abi.encodePacked(uint24(100_000), uint40(DURATION))
        });
        vm.startPrank(human);
        auction = IContinuousClearingAuction(
            address(
                IContinuousClearingAuctionFactory(CCA_FACTORY).create(
                    address(note), SUPPLY, abi.encode(params), keccak256("spear-fork")
                )
            )
        );
        IERC20(address(note)).transfer(address(auction), SUPPLY);
        auction.onTokensReceived();
        vm.stopPrank();
        hook.bindAuction(address(auction));
        vm.roll(startBlock);
    }

    function _fund(address account, uint256 amount) internal {
        USDC.mint(account, amount);
        vm.startPrank(account);
        USDC.approve(PERMIT2, type(uint256).max);
        IPermit2Allowance(PERMIT2).approve(address(USDC), address(auction), type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    function _bid(address account, string memory label, uint256 priceUsdc, uint128 amount) internal returns (uint256) {
        vm.prank(account);
        return auction.submitBid(priceUsdc * TICK, amount, account, 90 * TICK, abi.encode(label));
    }

    function _hookError(bytes memory reason) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(ValidationHookLib.ValidationHookCallFailed.selector, reason);
    }

    function test_fullLifecycle() public {
        _fund(alpha, 100_000e6);
        _fund(beta, 20_000e6);
        _fund(rogue, 5_000e6);

        uint256 alphaBid = _bid(alpha, "spear-fork-alpha", 101, 50_000e6);
        vm.roll(block.number + 10);
        uint256 betaBid = _bid(beta, "spear-fork-beta", 98, 15_000e6);

        vm.roll(block.number + 10);
        vm.prank(rogue);
        vm.expectRevert(
            _hookError(abi.encodeWithSelector(SpearValidationHook.NotionalCapExceeded.selector, 5_000e6, 1_000e6))
        );
        auction.submitBid(95 * TICK, 5_000e6, rogue, 90 * TICK, abi.encode("spear-fork-rogue"));

        USDC.mint(human, 1_000e6);
        vm.startPrank(human);
        USDC.approve(PERMIT2, type(uint256).max);
        IPermit2Allowance(PERMIT2).approve(address(USDC), address(auction), type(uint160).max, type(uint48).max);
        vm.expectRevert(_hookError(abi.encodeWithSelector(SpearValidationHook.NotBloxchainAccount.selector)));
        auction.submitBid(95 * TICK, 1_000e6, human, 90 * TICK, abi.encode("spear-fork-alpha"));
        vm.stopPrank();

        vm.prank(alpha);
        vm.expectRevert(_hookError(abi.encodeWithSelector(SpearValidationHook.EnsNameMismatch.selector)));
        auction.submitBid(95 * TICK, 1_000e6, alpha, 90 * TICK, abi.encode("spear-fork-beta"));

        assertEq(hook.notionalOf(alpha), 50_000e6);
        assertEq(hook.notionalOf(beta), 15_000e6);
        assertEq(hook.notionalOf(rogue), 0);

        vm.roll(startBlock + DURATION);
        auction.checkpoint();
        assertTrue(auction.isGraduated());

        auction.exitBid(alphaBid);
        auction.exitBid(betaBid);
        auction.claimTokens(alphaBid);
        auction.claimTokens(betaBid);

        uint256 alphaNotes = note.balanceOf(alpha);
        uint256 betaNotes = note.balanceOf(beta);
        assertGt(alphaNotes, 0);
        assertGt(betaNotes, 0);
        assertLe(alphaNotes + betaNotes, SUPPLY);
        uint256 spentAlpha = 100_000e6 - USDC.balanceOf(alpha);
        assertApproxEqRel(spentAlpha * 1e18 / alphaNotes, 90e6, 0.01e18);

        uint256 usdcBefore = USDC.balanceOf(human);
        vm.startPrank(human);
        auction.sweepCurrency();
        auction.sweepUnsoldTokens();
        vm.stopPrank();
        assertApproxEqRel(USDC.balanceOf(human) - usdcBefore, spentAlpha + (20_000e6 - USDC.balanceOf(beta)), 0.001e18);
        assertApproxEqAbs(note.balanceOf(human), SUPPLY - alphaNotes - betaNotes, 10);

        _seedPoolAtClearingPrice();
    }

    function _seedPoolAtClearingPrice() internal {
        uint256 clearing = auction.clearingPrice();
        uint256 notes = 50e18;
        uint256 usdc = notes * clearing >> 96;
        USDC.mint(human, usdc);
        vm.startPrank(human);
        (PoolKey memory key, uint256 tokenId, uint128 liquidity) = V4PoolSeeder.seed(
            V4PoolSeeder.Seed(address(note), address(USDC), clearing, notes, usdc, human)
        );
        vm.stopPrank();

        PoolId id = PoolIdLibrary.toId(key);
        IPoolManager manager = IPoolManager(V4PoolSeeder.POOL_MANAGER);
        (uint160 sqrtPrice,,,) = StateLibrary.getSlot0(manager, id);
        assertEq(sqrtPrice, V4PoolSeeder.sqrtPriceX96(address(note), address(USDC), clearing));
        assertEq(StateLibrary.getLiquidity(manager, id), liquidity);
        assertGt(liquidity, 0);
        assertEq(IERC721Owner(V4PoolSeeder.POSITION_MANAGER).ownerOf(tokenId), human);
        assertApproxEqRel(note.balanceOf(V4PoolSeeder.POOL_MANAGER), notes, 0.01e18);
    }

    function test_timeTravel_bidsRejectedAfterEnd() public {
        _fund(alpha, 1_000e6);
        vm.roll(startBlock + DURATION);
        vm.prank(alpha);
        vm.expectRevert(IStepStorage.AuctionIsOver.selector);
        auction.submitBid(95 * TICK, 1_000e6, alpha, 90 * TICK, abi.encode("spear-fork-alpha"));
    }

    function test_timeTravel_mandateExpiresDuringAuction() public {
        _fund(alpha, 2_000e6);
        _bid(alpha, "spear-fork-alpha", 95, 1_000e6);
        vm.warp(block.timestamp + 31 days);
        vm.roll(block.number + 1);
        vm.prank(alpha);
        vm.expectRevert();
        auction.submitBid(95 * TICK, 1_000e6, alpha, 90 * TICK, abi.encode("spear-fork-alpha"));
    }
}
