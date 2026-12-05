// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {IMockUsdc} from "./ForkBase.sol";
import {SpearPoolBuyer} from "../../src/SpearPoolBuyer.sol";

contract PoolBuyerForkTest is Test {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for *;

    IPoolManager constant MANAGER = IPoolManager(0xE03A1074c86CFeDd5C142C4F04F1a1536e203543);
    IMockUsdc constant USDC = IMockUsdc(0x240b0316Df57887DBBE58b586508b19e633a14aa);
    address constant CPN = 0xa7d0236E064951356D7990CA6950e6fdc51a39d8;
    address constant FIN = 0xdB9b43fC51f97924E4Df4b9e4a8f508950e14d45;
    address constant KIRC = 0xEFB6F4170AB8d98061c1EBcB433896E151C85e87;
    bytes32 constant CPN_POOL = 0xcd228d452ee964e1589ea36e4b806df95c4e765f8d4f71e5a48b37ba98b8143d;
    bytes32 constant FIN_POOL = 0x6df4e256ffffdec00f4ad0ddf75f039caa9ff2249db176921269ac734801775a;
    bytes32 constant KIRC_POOL = 0x9899a2addb72b4dda9b3e234f64c214948fe02455a7178cf015ae84af904862a;

    SpearPoolBuyer buyer;
    address agent = makeAddr("agent");

    function setUp() public {
        vm.createSelectFork(vm.envOr("SEPOLIA_RPC_URL", string("https://ethereum-sepolia-rpc.publicnode.com")));
        address[] memory notes = new address[](3);
        notes[0] = CPN;
        notes[1] = FIN;
        notes[2] = KIRC;
        buyer = new SpearPoolBuyer(MANAGER, IERC20(address(USDC)), notes);
        USDC.mint(agent, 1_000e6);
        vm.prank(agent);
        USDC.approve(address(buyer), 70e6);
    }

    function test_poolKeysMatchTheSeededMarketPools() public view {
        assertEq(PoolId.unwrap(buyer.poolKey(CPN).toId()), CPN_POOL);
        assertEq(PoolId.unwrap(buyer.poolKey(FIN).toId()), FIN_POOL);
        assertEq(PoolId.unwrap(buyer.poolKey(KIRC).toId()), KIRC_POOL);
    }

    function test_buysAThirdOfANoteOnTheLiveCpnPool() public {
        (uint160 before,,,) = MANAGER.getSlot0(PoolId.wrap(CPN_POOL));
        vm.prank(agent);
        uint256 cost = buyer.buy(CPN, 35e6, 0.3e18);
        assertEq(IERC20(CPN).balanceOf(agent), 0.3e18);
        assertGt(cost, 29e6);
        assertLt(cost, 35e6);
        (uint160 afterBuy,,,) = MANAGER.getSlot0(PoolId.wrap(CPN_POOL));
        assertTrue(afterBuy != before);
    }

    function test_cumulatedBuysStayWithinTheApproval() public {
        vm.startPrank(agent);
        uint256 cpn = buyer.buy(CPN, 35e6, 0.3e18);
        uint256 fin = buyer.buy(FIN, 35e6, 0.3e18);
        vm.stopPrank();
        assertLe(cpn + fin, 70e6);
        assertEq(IERC20(FIN).balanceOf(agent), 0.3e18);
        assertEq(USDC.allowance(agent, address(buyer)), 70e6 - cpn - fin);
    }
}
