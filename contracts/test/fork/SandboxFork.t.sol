// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IContinuousClearingAuction} from "continuous-clearing-auction/interfaces/IContinuousClearingAuction.sol";
import {IStepStorage} from "continuous-clearing-auction/interfaces/IStepStorage.sol";
import {ValidationHookLib} from "continuous-clearing-auction/libraries/ValidationHookLib.sol";
import {ForkBase} from "./ForkBase.sol";
import {DeploySandbox} from "../../script/DeploySandbox.s.sol";
import {SpearValidationHook} from "../../src/SpearValidationHook.sol";

interface IPermit2Approve {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

contract SandboxForkTest is ForkBase {
    uint256 constant ONE_USDC = 100 * ((uint256(1e4) << 96) / 1e18);
    uint256 constant DEC_11_END = 1_797_033_599;
    uint256 constant DEPLOYER_KEY = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant FIXING_KEY = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f7603b6b78690d;

    DeploySandbox.Deployed d;
    IContinuousClearingAuction auction;
    address alpha;
    address judge = makeAddr("judge");

    function setUp() public {
        setUpFork();
        vm.setEnv("DEPLOYER_PRIVATE_KEY", vm.toString(DEPLOYER_KEY));
        vm.setEnv("FIXING_AGENT_PRIVATE_KEY", vm.toString(FIXING_KEY));
        vm.setEnv("FLEET_LABEL", FLEET);
        vm.setEnv("DEPLOYMENTS_FILE", "");
        d = new DeploySandbox().run();
        auction = IContinuousClearingAuction(d.auction);
        (alpha,) = setupAgent("alpha", 100_000e6, 3, uint64(DEC_11_END + 30 days));
        _fund(alpha);
        _fund(judge);
    }

    function _fund(address who) internal {
        USDC.mint(who, 10_000e6);
        vm.startPrank(who);
        USDC.approve(PERMIT2, type(uint256).max);
        IPermit2Approve(PERMIT2).approve(address(USDC), d.auction, type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    function _travelTo(uint256 timestamp) internal {
        uint256 blocks = (timestamp - block.timestamp) / 12;
        vm.warp(timestamp);
        vm.roll(block.number + blocks);
    }

    function test_scheduleIsRelativeToDeployment() public view {
        assertEq(d.endBlock - d.startBlock, 62_500);
        assertGt(d.maturity, block.timestamp + 62_500 * 12);
        assertEq(auction.totalSupply(), 10e18);
    }

    function test_timeTravel_judgeRefusedAndAgentAcceptedUntilDec11() public {
        vm.roll(d.startBlock);
        for (uint256 day = 0; day < 8; ++day) {
            uint256 target = block.timestamp + 1 days;
            if (target > DEC_11_END) target = DEC_11_END;
            _travelTo(target);
            assertLt(block.number, d.endBlock);

            vm.prank(judge);
            vm.expectRevert(
                abi.encodeWithSelector(
                    ValidationHookLib.ValidationHookCallFailed.selector,
                    abi.encodeWithSelector(SpearValidationHook.NotBloxchainAccount.selector)
                )
            );
            auction.submitBid(95 * ONE_USDC, 100e6, judge, abi.encode("alpha"));

            vm.prank(alpha);
            auction.submitBid(95 * ONE_USDC, 100e6, alpha, abi.encode("alpha"));
            if (block.timestamp == DEC_11_END) break;
        }
        assertEq(block.timestamp, DEC_11_END);
    }

    function test_timeTravel_closesAfterEndBlock() public {
        vm.roll(d.endBlock);
        vm.prank(alpha);
        vm.expectRevert(IStepStorage.AuctionIsOver.selector);
        auction.submitBid(95 * ONE_USDC, 100e6, alpha, abi.encode("alpha"));
    }
}
