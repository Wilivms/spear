// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {SpearPoolBuyer} from "../src/SpearPoolBuyer.sol";

contract DeployPoolBuyer is Script {
    IPoolManager constant POOL_MANAGER = IPoolManager(0xE03A1074c86CFeDd5C142C4F04F1a1536e203543);
    IERC20 constant USDC = IERC20(0x240b0316Df57887DBBE58b586508b19e633a14aa);

    function run() external {
        address[] memory notes = vm.envAddress("POOL_NOTES", ",");
        vm.startBroadcast(vm.envUint("DEPLOYER_PRIVATE_KEY"));
        SpearPoolBuyer buyer = new SpearPoolBuyer(POOL_MANAGER, USDC, notes);
        vm.stopBroadcast();
        vm.writeJson(vm.serializeAddress("buyer", "poolBuyer", address(buyer)), vm.envString("DEPLOYMENTS_FILE"));
    }
}
