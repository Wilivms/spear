// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SpearOracle} from "../src/SpearOracle.sol";
import {SpearNote} from "../src/SpearNote.sol";
import {KnockInReverseConvertible} from "../src/payoffs/KnockInReverseConvertible.sol";

contract MockUsdc is ERC20("Mock USDC", "USDC") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract SpearNoteTest is Test {
    uint256 constant I = 5000e8;
    address issuer = makeAddr("issuer");
    address holder = makeAddr("holder");

    MockUsdc usdc;
    SpearOracle oracle;
    KnockInReverseConvertible payoff;
    SpearNote note;
    uint64 start;
    uint64[] dates;

    function setUp() public {
        start = uint64(block.timestamp);
        usdc = new MockUsdc();
        oracle = new SpearOracle(issuer, "SPX-like index (simulated)");
        payoff = new KnockInReverseConvertible(100e6, I, 800, 10_000, 6_000);
        dates.push(start + 10 days);
        dates.push(start + 20 days);
        dates.push(start + 30 days);
        note = new SpearNote(
            "SPEAR KIRC",
            "sKIRC",
            SpearNote.Terms(
                issuer, IERC20(address(usdc)), payoff, oracle, keccak256("terms"), "ipfs://terms", 3, dates, 1_000e18
            )
        );
        usdc.mint(issuer, 200_000e6);
        vm.startPrank(issuer);
        usdc.approve(address(note), type(uint256).max);
        note.fund(108_000e6);
        note.transfer(holder, 10e18);
        vm.stopPrank();
    }

    function _record(uint256 i, uint256 bps) internal {
        vm.warp(dates[i]);
        vm.prank(issuer);
        oracle.recordFixing(dates[i], I * bps / 10_000);
    }

    function test_schedule() public view {
        assertEq(note.maturity(), start + 30 days);
        assertEq(note.observationDates().length, 3);
        assertEq(note.balanceOf(issuer), 990e18);
    }

    function test_rejectsUnsortedSchedule() public {
        uint64[] memory bad = new uint64[](2);
        bad[0] = start + 2 days;
        bad[1] = start + 1 days;
        vm.expectRevert(SpearNote.InvalidSchedule.selector);
        new SpearNote("x", "x", SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, bad, 1));
    }

    function test_oracleRejectsFutureAndDuplicate() public {
        vm.prank(issuer);
        vm.expectRevert(abi.encodeWithSelector(SpearOracle.FutureFixing.selector, dates[0]));
        oracle.recordFixing(dates[0], I);
        _record(0, 10_000);
        vm.prank(issuer);
        vm.expectRevert(abi.encodeWithSelector(SpearOracle.FixingAlreadySet.selector, dates[0]));
        oracle.recordFixing(dates[0], I);
    }

    function test_oracleOnlyOwner() public {
        vm.warp(dates[0]);
        vm.expectRevert();
        oracle.recordFixing(dates[0], I);
    }

    function test_timeTravel_settleFromTodayToPlus30Days() public {
        for (uint256 day; day < 30; ++day) {
            vm.warp(start + day * 1 days);
            vm.expectRevert(abi.encodeWithSelector(SpearNote.NotMatured.selector, start + 30 days));
            note.settle();
        }
        _record(0, 9_000);
        _record(1, 5_500);
        _record(2, 8_000);
        note.settle();
        assertEq(note.redemptionPerNote(), 88e6);
        vm.prank(holder);
        assertEq(note.redeem(10e18), 880e6);
        assertEq(usdc.balanceOf(holder), 880e6);
    }

    function test_settleRevertsWhenFixingMissing() public {
        _record(0, 9_000);
        vm.warp(dates[2]);
        vm.expectRevert(abi.encodeWithSelector(SpearOracle.FixingMissing.selector, dates[1]));
        note.settle();
    }

    function test_underfundedEscrowPaysProRata() public {
        SpearNote thin = new SpearNote(
            "t", "t", SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, dates, 100e18)
        );
        vm.startPrank(issuer);
        usdc.approve(address(thin), 5_000e6);
        thin.fund(5_000e6);
        vm.stopPrank();
        _record(0, 10_000);
        _record(1, 10_000);
        _record(2, 10_000);
        thin.settle();
        assertEq(thin.fullPayoffPerNote(), 108e6);
        assertEq(thin.redemptionPerNote(), 50e6);
    }

    function test_withdrawExcessOnlyAfterSettleAndOnlyIssuer() public {
        vm.prank(issuer);
        vm.expectRevert(SpearNote.NotSettled.selector);
        note.withdrawExcess();
        _record(0, 10_000);
        _record(1, 10_000);
        _record(2, 7_000);
        note.settle();
        vm.expectRevert(SpearNote.NotIssuer.selector);
        note.withdrawExcess();
        vm.prank(issuer);
        assertEq(note.withdrawExcess(), 0);
        vm.prank(holder);
        note.redeem(10e18);
        assertEq(usdc.balanceOf(holder), 1_080e6);
    }

    function test_redeemBeforeSettleReverts() public {
        vm.prank(holder);
        vm.expectRevert(SpearNote.NotSettled.selector);
        note.redeem(1e18);
    }
}
