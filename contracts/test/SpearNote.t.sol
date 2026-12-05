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
                issuer,
                IERC20(address(usdc)),
                payoff,
                oracle,
                keccak256("terms"),
                "ipfs://terms",
                3,
                dates,
                0,
                false,
                1_000e18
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
        new SpearNote(
            "x", "x", SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, bad, 0, false, 1)
        );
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
            "t", "t", SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, dates, 0, false, 100e18)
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

    function _anchored(uint64 provisional) internal returns (SpearNote anchored) {
        uint64[] memory planned = new uint64[](3);
        planned[0] = provisional + 300;
        planned[1] = provisional + 900;
        planned[2] = provisional + 1_500;
        anchored = new SpearNote(
            "a",
            "a",
            SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, planned, provisional, true, 10e18)
        );
    }

    function test_confirmIssueShiftsScheduleToTheRealClose() public {
        SpearNote anchored = _anchored(start + 1 hours);
        assertFalse(anchored.issueConfirmed());
        vm.warp(start + 1 hours + 20 minutes);
        uint64 close = uint64(block.timestamp + 60);
        vm.prank(issuer);
        anchored.confirmIssue(close);
        uint64[] memory moved = anchored.observationDates();
        assertEq(moved[0], close + 300);
        assertEq(moved[1] - moved[0], 600);
        assertEq(moved[2] - moved[1], 600);
        assertEq(anchored.maturity(), close + 1_500);
        assertEq(anchored.issueDate(), close);
        assertTrue(anchored.issueConfirmed());
    }

    function test_confirmIssueOnlyOnceOnlyIssuerNoBackdating() public {
        SpearNote anchored = _anchored(start + 1 hours);
        vm.warp(start + 2 hours);
        vm.expectRevert(SpearNote.NotIssuer.selector);
        anchored.confirmIssue(uint64(block.timestamp));
        vm.startPrank(issuer);
        vm.expectRevert(SpearNote.InvalidIssueDate.selector);
        anchored.confirmIssue(uint64(block.timestamp - 1));
        vm.expectRevert(SpearNote.InvalidIssueDate.selector);
        anchored.confirmIssue(uint64(block.timestamp + 1 days + 1));
        anchored.confirmIssue(uint64(block.timestamp));
        vm.expectRevert(SpearNote.ScheduleFixed.selector);
        anchored.confirmIssue(uint64(block.timestamp + 10));
        vm.stopPrank();
        vm.expectRevert(SpearNote.ScheduleFixed.selector);
        vm.prank(issuer);
        note.confirmIssue(uint64(block.timestamp));
    }

    function test_rejectsObservationBeforeIssue() public {
        uint64[] memory early = new uint64[](1);
        early[0] = start + 10;
        vm.expectRevert(SpearNote.InvalidSchedule.selector);
        new SpearNote(
            "x",
            "x",
            SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, early, start + 10, true, 1)
        );
    }

    function test_timeTravel_anchoredNoteFromTodayToPlus30Days() public {
        SpearNote anchored = _anchored(start + 1 hours);
        for (uint256 day; day <= 30; ++day) {
            vm.warp(start + day * 1 days);
            vm.expectRevert(SpearNote.IssueNotConfirmed.selector);
            anchored.settle();
        }
        uint64 close = uint64(block.timestamp);
        vm.prank(issuer);
        anchored.confirmIssue(close);
        uint64[] memory moved = anchored.observationDates();
        uint256[3] memory bps = [uint256(9_000), 5_500, 8_000];
        for (uint256 i; i < 3; ++i) {
            vm.warp(moved[i] - 1);
            vm.prank(issuer);
            vm.expectRevert(abi.encodeWithSelector(SpearOracle.FutureFixing.selector, moved[i]));
            oracle.recordFixing(moved[i], I);
            if (i == 2) {
                vm.expectRevert(abi.encodeWithSelector(SpearNote.NotMatured.selector, moved[2]));
                anchored.settle();
            }
            vm.warp(moved[i]);
            vm.prank(issuer);
            oracle.recordFixing(moved[i], I * bps[i] / 10_000);
        }
        vm.startPrank(issuer);
        usdc.approve(address(anchored), 1_100e6);
        anchored.fund(1_100e6);
        anchored.transfer(holder, 10e18);
        vm.stopPrank();
        anchored.settle();
        assertEq(anchored.redemptionPerNote(), 88e6);
        vm.prank(holder);
        assertEq(anchored.redeem(10e18), 880e6);
    }
}
