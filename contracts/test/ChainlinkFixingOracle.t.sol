// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ChainlinkFixingOracle, AggregatorV3Interface} from "../src/ChainlinkFixingOracle.sol";
import {SpearNote} from "../src/SpearNote.sol";
import {KnockInReverseConvertible} from "../src/payoffs/KnockInReverseConvertible.sol";
import {MockUsdc} from "./SpearNote.t.sol";

contract MockAggregator is AggregatorV3Interface {
    struct Round {
        int256 answer;
        uint256 updatedAt;
    }

    uint80 constant PHASE = uint80(1) << 64;
    Round[] public rounds;

    function push(int256 answer) external {
        rounds.push(Round(answer, block.timestamp));
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return _round(PHASE + uint80(rounds.length));
    }

    function getRoundData(uint80 id) external view returns (uint80, int256, uint256, uint256, uint80) {
        return _round(id);
    }

    function _round(uint80 id) internal view returns (uint80, int256, uint256, uint256, uint80) {
        uint256 n = uint64(id);
        require(n >= 1 && n <= rounds.length, "No data present");
        Round memory r = rounds[n - 1];
        return (id, r.answer, r.updatedAt, r.updatedAt, id);
    }
}

contract ChainlinkFixingOracleTest is Test {
    uint64 constant DEC4 = 1_796_342_400;
    uint64 constant HOUR = 3_600;
    MockAggregator feed;
    ChainlinkFixingOracle oracle;
    uint64[] dates;

    function setUp() public {
        vm.warp(DEC4);
        feed = new MockAggregator();
        feed.push(3_000e8);
        dates.push(DEC4 + 3 days + 14 * HOUR);
        dates.push(DEC4 + 4 days + 14 * HOUR);
        dates.push(DEC4 + 5 days + 14 * HOUR);
        oracle = new ChainlinkFixingOracle(feed, "ETH / USD (Chainlink)", dates, 2 * HOUR, 500);
    }

    function _hourlyUntil(uint64 t, int256 price) internal {
        while (block.timestamp + HOUR <= t) {
            vm.warp(block.timestamp + HOUR);
            feed.push(price);
        }
        vm.warp(t);
    }

    function _roundInForce(uint64 date) internal view returns (uint80 id) {
        (id,,,,) = feed.latestRoundData();
        while (true) {
            (,,, uint256 updatedAt,) = feed.getRoundData(id);
            if (updatedAt <= date) return id;
            id -= 1;
        }
    }

    function test_fixAtRoundAcceptsTheLatestRoundWhenNoNewerOne() public {
        _hourlyUntil(dates[0] - 600, 3_100e8);
        feed.push(3_150e8);
        vm.warp(dates[0] + 60);
        (uint80 latest,,,,) = feed.latestRoundData();
        assertEq(oracle.fixAtRound(0, latest), 3_150e8);
    }

    function test_strikeIsTheFeedPriceAtDeployment() public view {
        assertEq(oracle.initialLevel(), 3_000e8);
        assertEq(oracle.strikeDate(), DEC4);
        assertEq(oracle.lastLevel(), 3_000e8);
        assertEq(oracle.decimals(), 8);
    }

    function test_tooEarlyThenFixesThePriceInForceAtTheDate() public {
        _hourlyUntil(dates[0] - 1, 3_100e8);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.TooEarly.selector, dates[0]));
        oracle.fix(0);
        vm.warp(dates[0] - 600);
        feed.push(3_210e8);
        (uint80 inForce,,,,) = feed.latestRoundData();
        vm.warp(dates[0] + 3 * HOUR);
        feed.push(9_999e8);
        vm.prank(makeAddr("judge"));
        assertEq(oracle.fix(0), 3_210e8);
        ChainlinkFixingOracle.Fixing memory f = oracle.fixing(dates[0]);
        assertEq(f.level, 3_210e8);
        assertEq(f.updatedAt, dates[0] - 600);
        assertEq(f.roundId, inForce);
        assertEq(f.fixer, makeAddr("judge"));
        assertEq(oracle.lastLevel(), 3_210e8);
    }

    function test_noDoubleFixingAndNoRewrite() public {
        _hourlyUntil(dates[0], 3_100e8);
        oracle.fix(0);
        feed.push(1e8);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.AlreadyFixed.selector, dates[0]));
        oracle.fix(0);
        assertEq(oracle.fixingAt(dates[0]), 3_100e8);
    }

    function test_rejectsAStalePrice() public {
        vm.warp(dates[0] - 3 * HOUR);
        feed.push(3_100e8);
        vm.warp(dates[0] + 10);
        vm.expectRevert(
            abi.encodeWithSelector(ChainlinkFixingOracle.StalePrice.selector, dates[0], dates[0] - 3 * HOUR)
        );
        oracle.fix(0);
    }

    function test_rejectsUnknownIndexAndBadSchedule() public {
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.UnknownIndex.selector, 3));
        oracle.fix(3);
        uint64[] memory past = new uint64[](1);
        past[0] = DEC4;
        vm.expectRevert(ChainlinkFixingOracle.InvalidSchedule.selector);
        new ChainlinkFixingOracle(feed, "x", past, 2 * HOUR, 500);
    }

    function test_rejectsDeploymentOnAStaleFeed() public {
        vm.warp(DEC4 + 3 * HOUR);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.StalePrice.selector, DEC4 + 3 * HOUR, DEC4));
        new ChainlinkFixingOracle(feed, "x", dates, 2 * HOUR, 500);
    }

    function test_timeTravel_fromDec4ToPlus30Days_settleAndRedeem() public {
        MockUsdc usdc = new MockUsdc();
        address issuer = makeAddr("issuer");
        address holder = makeAddr("holder");
        KnockInReverseConvertible payoff =
            new KnockInReverseConvertible(100e6, oracle.initialLevel(), 800, 10_000, 6_000);
        SpearNote note = new SpearNote(
            "SPEAR KIRC ETH",
            "sKIRC-ETH",
            SpearNote.Terms(issuer, IERC20(address(usdc)), payoff, oracle, 0, "", 3, dates, 0, false, 100e18)
        );
        usdc.mint(issuer, 11_000e6);
        vm.startPrank(issuer);
        usdc.approve(address(note), 11_000e6);
        note.fund(11_000e6);
        note.transfer(holder, 10e18);
        vm.stopPrank();
        int256[3] memory prices = [int256(2_900e8), 1_700e8, 2_400e8];
        for (uint256 i; i < 3; ++i) {
            _hourlyUntil(dates[i] - 1, prices[i]);
            vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.TooEarly.selector, dates[i]));
            oracle.fix(i);
            vm.expectRevert(abi.encodeWithSelector(SpearNote.NotMatured.selector, dates[2]));
            note.settle();
            vm.warp(dates[i]);
        }
        _hourlyUntil(DEC4 + 30 days, 5_000e8);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.NoRoundBefore.selector, dates[0]));
        oracle.fix(0);
        for (uint256 i; i < 3; ++i) {
            uint80 inForce = _roundInForce(dates[i]);
            vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.NotInForce.selector, dates[i], inForce - 1));
            oracle.fixAtRound(i, inForce - 1);
            vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.NotInForce.selector, dates[i], inForce + 1));
            oracle.fixAtRound(i, inForce + 1);
            vm.prank(makeAddr("anyone"));
            assertEq(oracle.fixAtRound(i, inForce), uint256(prices[i]));
            assertEq(oracle.fixing(dates[i]).roundId, inForce);
        }
        uint80 second = _roundInForce(dates[1]);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.AlreadyFixed.selector, dates[1]));
        oracle.fixAtRound(1, second);
        note.settle();
        assertEq(note.fullPayoffPerNote(), 88e6);
        vm.prank(holder);
        assertEq(note.redeem(10e18), 880e6);
        vm.expectRevert(SpearNote.AlreadySettled.selector);
        note.settle();
    }
}
