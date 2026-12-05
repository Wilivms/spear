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

    function test_fixAtRoundRefusesEveryRoundButTheOneInForce() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC_URL", string("https://ethereum-sepolia-rpc.publicnode.com"));
        uint256 head = block.number;
        uint80 inForce = latestRound - 1;
        (,,, uint256 inForceAt,) = ETH_USD.getRoundData(inForce);
        (,,, uint256 nextAt,) = ETH_USD.getRoundData(latestRound);
        uint64 date = uint64(inForceAt + (nextAt - inForceAt) / 2);
        uint256 target = inForceAt + (date - inForceAt) / 2;
        uint256 back = (block.timestamp - target) / 12;
        for (uint256 tries; tries < 6; ++tries) {
            vm.createSelectFork(rpc, head - back);
            if (block.timestamp >= inForceAt && block.timestamp < date) break;
            if (block.timestamp > target) back += (block.timestamp - target) / 12 + 1;
            else back -= (target - block.timestamp) / 12 + 1;
        }
        require(block.timestamp >= inForceAt && block.timestamp < date, "fork block outside the round window");
        uint64[] memory schedule = new uint64[](2);
        schedule[0] = date;
        schedule[1] = date + 1;
        ChainlinkFixingOracle early =
            new ChainlinkFixingOracle(ETH_USD, "ETH / USD (Chainlink, Sepolia)", schedule, 2 hours, 500);
        vm.makePersistent(address(early));
        vm.rollFork(head);
        assertGt(block.timestamp, nextAt);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.NotInForce.selector, date, inForce - 1));
        early.fixAtRound(0, inForce - 1);
        vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.NotInForce.selector, date, inForce + 1));
        early.fixAtRound(0, inForce + 1);
        (, int256 answer,,,) = ETH_USD.getRoundData(inForce);
        if (date - inForceAt > 2 hours) {
            vm.expectRevert(abi.encodeWithSelector(ChainlinkFixingOracle.StalePrice.selector, date, uint64(inForceAt)));
            early.fixAtRound(0, inForce);
            return;
        }
        assertEq(early.fixAtRound(0, inForce), uint256(answer));
        assertEq(early.fixing(date).roundId, inForce);
        assertEq(early.fix(1), uint256(answer));
        assertEq(early.fixing(date + 1).roundId, inForce);
    }
}
