// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {
    AuctionParameters,
    IContinuousClearingAuction
} from "continuous-clearing-auction/interfaces/IContinuousClearingAuction.sol";
import {
    IContinuousClearingAuctionFactory
} from "continuous-clearing-auction/interfaces/IContinuousClearingAuctionFactory.sol";
import {Checkpoint} from "continuous-clearing-auction/libraries/CheckpointLib.sol";
import {Bid} from "continuous-clearing-auction/libraries/BidLib.sol";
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
    uint256 constant TICK = (uint256(1e4) << 96) / 1e18;
    uint256 constant ONE_USDC = 100 * TICK;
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
        (alpha,) = setupAgent("alpha", 100_000e6, 3, expiry);
        (beta,) = setupAgent("beta", 20_000e6, 2, expiry);
        (rogue,) = setupAgent("rogue", 1_000e6, 1, expiry);

        _launch(SUPPLY, keccak256("spear-fork"));
    }

    function _launch(uint256 supply, bytes32 salt) internal {
        SpearOracle oracle = new SpearOracle(human, "SPX-like index (simulated)");
        CapitalProtectedNote payoff = new CapitalProtectedNote(100e6, 5_000e8, 10_000, 7_000);
        uint64[] memory dates = new uint64[](1);
        dates[0] = uint64(block.timestamp + 7 days);
        note = new SpearNote(
            "SPEAR Capital-Protected Note",
            "sCPN",
            SpearNote.Terms(human, USDC, payoff, oracle, keccak256("cpn"), "terms/cpn.md", 1, dates, 0, false, supply)
        );
        hook = new SpearValidationHook(ETH_REGISTRY, FLEET, BLOX_FACTORY, 1);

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
            floorPrice: 90 * ONE_USDC,
            requiredCurrencyRaised: 0,
            auctionStepsData: abi.encodePacked(uint24(100_000), uint40(DURATION))
        });
        vm.startPrank(human);
        auction = IContinuousClearingAuction(
            address(
                IContinuousClearingAuctionFactory(CCA_FACTORY).create(address(note), supply, abi.encode(params), salt)
            )
        );
        IERC20(address(note)).transfer(address(auction), supply);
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
        return _bidCents(account, label, priceUsdc * 100, amount);
    }

    function _bidCents(address account, string memory label, uint256 cents, uint128 amount) internal returns (uint256) {
        vm.prank(account);
        return auction.submitBid(cents * TICK, amount, account, 90 * ONE_USDC, abi.encode(label));
    }

    function _exitHints(uint256 maxPrice) internal view returns (uint64 lastFullyFilled, uint64 outbid) {
        uint64 cursor = auction.lastCheckpointedBlock();
        Checkpoint memory checkpoint = auction.checkpoints(cursor);
        while (checkpoint.clearingPrice >= maxPrice && checkpoint.prev != 0) {
            cursor = checkpoint.prev;
            checkpoint = auction.checkpoints(cursor);
        }
        lastFullyFilled = cursor;
        uint64 next = checkpoint.next;
        while (next != 0 && next != type(uint64).max) {
            Checkpoint memory later = auction.checkpoints(next);
            if (later.clearingPrice > maxPrice) return (lastFullyFilled, next);
            next = later.next;
        }
    }

    function _exit(uint256 bidId) internal {
        Bid memory bid = auction.bids(bidId);
        if (bid.maxPrice > auction.clearingPrice()) return auction.exitBid(bidId);
        (uint64 lastFullyFilled, uint64 outbid) = _exitHints(bid.maxPrice);
        auction.exitPartiallyFilledBid(bidId, lastFullyFilled, outbid);
    }

    function test_sizedSupplyServesAlphaAndBeta() public {
        uint256 supply = 133e18;
        _launch(supply, keccak256("spear-fork-sized"));
        _fund(alpha, 10_000e6);
        _fund(beta, 10_000e6);
        uint256 alphaBid = _bidCents(alpha, "alpha", 10_092, 10_000e6);
        vm.roll(block.number + 10);
        uint256 betaBid = _bidCents(beta, "beta", 10_089, 10_000e6);

        vm.roll(startBlock + DURATION);
        auction.checkpoint();
        assertTrue(auction.isGraduated());
        uint256 clearing = auction.clearingPrice();
        assertGt(clearing, 90 * ONE_USDC);
        assertLe(clearing, 10_092 * TICK);
        assertGe(clearing, 10_089 * TICK);

        _exit(alphaBid);
        _exit(betaBid);
        auction.claimTokens(alphaBid);
        auction.claimTokens(betaBid);
        uint256 alphaNotes = note.balanceOf(alpha);
        uint256 betaNotes = note.balanceOf(beta);
        assertGt(alphaNotes, 90e18);
        assertGt(betaNotes, 20e18);
        assertApproxEqRel(alphaNotes + betaNotes, supply, 0.01e18);
        assertLt(USDC.balanceOf(alpha), 1e6);
        assertGt(USDC.balanceOf(beta), 1_000e6);
    }

    function _hookError(bytes memory reason) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(ValidationHookLib.ValidationHookCallFailed.selector, reason);
    }

    function test_fullLifecycle() public {
        _fund(alpha, 100_000e6);
        _fund(beta, 20_000e6);
        _fund(rogue, 5_000e6);

        uint256 alphaBid = _bid(alpha, "alpha", 101, 50_000e6);
        vm.roll(block.number + 10);
        uint256 betaBid = _bid(beta, "beta", 98, 15_000e6);

        vm.roll(block.number + 10);
        vm.prank(rogue);
        vm.expectRevert(
            _hookError(abi.encodeWithSelector(SpearValidationHook.NotionalCapExceeded.selector, 5_000e6, 1_000e6))
        );
        auction.submitBid(95 * ONE_USDC, 5_000e6, rogue, 90 * ONE_USDC, abi.encode("rogue"));

        USDC.mint(human, 1_000e6);
        vm.startPrank(human);
        USDC.approve(PERMIT2, type(uint256).max);
        IPermit2Allowance(PERMIT2).approve(address(USDC), address(auction), type(uint160).max, type(uint48).max);
        vm.expectRevert(_hookError(abi.encodeWithSelector(SpearValidationHook.NotBloxchainAccount.selector)));
        auction.submitBid(95 * ONE_USDC, 1_000e6, human, 90 * ONE_USDC, abi.encode("alpha"));
        vm.stopPrank();

        vm.prank(alpha);
        vm.expectRevert(_hookError(abi.encodeWithSelector(SpearValidationHook.EnsNameMismatch.selector)));
        auction.submitBid(95 * ONE_USDC, 1_000e6, alpha, 90 * ONE_USDC, abi.encode("beta"));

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
        (PoolKey memory key, uint256 tokenId, uint128 liquidity) =
            V4PoolSeeder.seed(V4PoolSeeder.Seed(address(note), address(USDC), clearing, notes, usdc, human));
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
        auction.submitBid(95 * ONE_USDC, 1_000e6, alpha, 90 * ONE_USDC, abi.encode("alpha"));
    }

    function test_timeTravel_mandateExpiresDuringAuction() public {
        _fund(alpha, 2_000e6);
        _bid(alpha, "alpha", 95, 1_000e6);
        vm.warp(block.timestamp + 31 days);
        vm.roll(block.number + 1);
        vm.prank(alpha);
        vm.expectRevert();
        auction.submitBid(95 * ONE_USDC, 1_000e6, alpha, 90 * ONE_USDC, abi.encode("alpha"));
    }
}
