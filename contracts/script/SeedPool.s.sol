// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IMockUsdc} from "../test/fork/ForkBase.sol";
import {V4PoolSeeder} from "../src/libraries/V4PoolSeeder.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";

contract SeedPool is Script {
    address constant USDC = 0x240b0316Df57887DBBE58b586508b19e633a14aa;

    function run() external {
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address note = vm.envAddress("POOL_NOTE");
        uint256 priceQ96 = vm.envUint("POOL_PRICE_Q96");
        uint256 notes = vm.envUint("POOL_NOTE_AMOUNT");
        uint256 usdc = notes * priceQ96 >> 96;

        vm.startBroadcast(key);
        IMockUsdc(USDC).mint(vm.addr(key), usdc);
        (PoolKey memory poolKey, uint256 tokenId, uint128 liquidity) =
            V4PoolSeeder.seed(V4PoolSeeder.Seed(note, USDC, priceQ96, notes, usdc, vm.addr(key)));
        vm.stopBroadcast();

        console.log("POOL_ID=%s", vm.toString(PoolId.unwrap(PoolIdLibrary.toId(poolKey))));
        console.log("POSITION_ID=%s", tokenId);
        console.log("LIQUIDITY=%s", uint256(liquidity));
        console.log("USDC_AMOUNT=%s", usdc);
    }
}
