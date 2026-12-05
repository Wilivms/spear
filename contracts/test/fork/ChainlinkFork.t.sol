// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ChainlinkFixingOracle, AggregatorV3Interface} from "../../src/ChainlinkFixingOracle.sol";

contract ChainlinkForkTest is Test {
    AggregatorV3Interface constant ETH_USD = AggregatorV3Interface(0x694AA1769357215DE4FAC081bf1f309aDC325306);

    ChainlinkFixingOracle oracle;
    uint64[] dates;
    uint80 latestRound;
    int256 latestAnswer;
    uint256 latestUpdate;

    function setUp() public {
        vm.createSelectFork(vm.envOr("SEPOLIA_RPC_URL", string("https://ethereum-sepolia-rpc.publicnode.com")));
        (latestRound, latestAnswer,, latestUpdate,) = ETH_USD.latestRoundData();
        dates.push(uint64(block.timestamp + 10 minutes));
        dates.push(uint64(block.timestamp + 20 minutes));
        dates.push(uint64(latestUpdate + 3 hours));
        oracle = new ChainlinkFixingOracle(ETH_USD, "ETH / USD (Chainlink, Sepolia)", dates, 2 hours, 500);
    }

    function test_strikeComesFromTheLiveFeed() public view {
        assertEq(oracle.initialLevel(), uint256(latestAnswer));
        assertEq(oracle.strikeRound(), latestRound);
        assertEq(oracle.strikeDate(), latestUpdate);
        assertEq(oracle.decimals(), 8);
    }

    function test_fixReadsTheRoundInForceOnTheRealFeed() public {
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.TooEarly.selector, dates[0]));
        oracle.fix(0);
        vm.warp(dates[0]);
        vm.prank(makeAddr("judge"));
        assertEq(oracle.fix(0), uint256(latestAnswer));
        assertEq(oracle.fixing(dates[0]).roundId, latestRound);
        vm.warp(dates[1]);
        assertEq(oracle.fixAtRound(1, latestRound), uint256(latestAnswer));
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.AlreadyFixed.selector, dates[1]));
        oracle.fix(1);
    }

    function test_rejectsTheFrozenFeedAsStale() public {
        vm.warp(dates[2]);
        vm.expectRevert(
            abi.encodeWithSelector(ChainlinkFixingOracle.StalePrice.selector, dates[2], uint64(latestUpdate))
        );
        oracle.fix(2);
    }
}
