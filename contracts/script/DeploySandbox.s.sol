// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IEnsRegistryV2} from "../src/interfaces/IEnsV2.sol";
import {IBasicFactory} from "../src/interfaces/IBasicFactory.sol";
import {SpearOracle} from "../src/SpearOracle.sol";
import {SpearNote} from "../src/SpearNote.sol";
import {SpearValidationHook} from "../src/SpearValidationHook.sol";
import {CapitalProtectedNote} from "../src/payoffs/CapitalProtectedNote.sol";
import {
    AuctionParameters,
    IContinuousClearingAuction
} from "continuous-clearing-auction/interfaces/IContinuousClearingAuction.sol";
import {
    IContinuousClearingAuctionFactory
} from "continuous-clearing-auction/interfaces/IContinuousClearingAuctionFactory.sol";

contract DeploySandbox is Script {
    IERC20 constant USDC = IERC20(0x240b0316Df57887DBBE58b586508b19e633a14aa);
    IEnsRegistryV2 constant ETH_REGISTRY = IEnsRegistryV2(0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4);
    IBasicFactory constant BLOX_FACTORY = IBasicFactory(0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8);
    IContinuousClearingAuctionFactory constant CCA_FACTORY =
        IContinuousClearingAuctionFactory(0x000000001F26a0044BaA66024e7b6599c61963F8);
    string constant TERMS_FILE = "capital-protected-note.md";
    string constant TERMS_BASE = "https://raw.githubusercontent.com/Wilivms/spear/main/contracts/terms/";

    uint256 constant NOTIONAL = 100e6;
    uint256 constant INITIAL_LEVEL = 5_000e8;
    uint256 constant TICK = (uint256(1e4) << 96) / 1e18;
    uint256 constant TICKS_PER_USDC = 100;
    uint256 constant FLOOR_USDC = 90;
    uint24 constant MPS_TOTAL = 1e7;
    uint256 constant SECONDS_PER_BLOCK = 12;

    struct Deployed {
        SpearOracle oracle;
        SpearNote note;
        SpearValidationHook hook;
        address auction;
        uint64 startBlock;
        uint64 endBlock;
        uint64 maturity;
        uint256 supply;
    }

    function run() external returns (Deployed memory d) {
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        uint256 fixingKey = vm.envUint("FIXING_AGENT_PRIVATE_KEY");
        address issuer = vm.addr(key);
        uint64 blocks = uint64(vm.envOr("SANDBOX_BLOCKS", uint256(62_500)));
        require(MPS_TOTAL % blocks == 0, "SANDBOX_BLOCKS must divide 1e7");
        d.supply = vm.envOr("SANDBOX_NOTES", uint256(10)) * 1e18;
        d.startBlock = uint64(block.number + vm.envOr("SANDBOX_START_DELAY_BLOCKS", uint256(5)));
        d.endBlock = d.startBlock + blocks;
        uint64 strikeDate = uint64(block.timestamp);
        d.maturity = strikeDate + uint64((blocks + 600) * SECONDS_PER_BLOCK) + 1 days;

        vm.startBroadcast(key);
        d.oracle = new SpearOracle(vm.addr(fixingKey), "SPX-like index (simulated)");
        vm.stopBroadcast();
        vm.broadcast(fixingKey);
        d.oracle.recordFixing(strikeDate, INITIAL_LEVEL);

        vm.startBroadcast(key);
        uint64[] memory dates = new uint64[](1);
        dates[0] = d.maturity;
        bytes32 termsHash = keccak256(bytes(vm.readFile(string.concat("terms/", TERMS_FILE))));
        d.note = new SpearNote(
            "SPEAR Sandbox Capital-Protected Note",
            "sCPN-SBX",
            SpearNote.Terms(
                issuer,
                USDC,
                new CapitalProtectedNote(NOTIONAL, INITIAL_LEVEL, 10_000, 7_000),
                d.oracle,
                termsHash,
                string.concat(TERMS_BASE, TERMS_FILE),
                1,
                dates,
                0,
                false,
                d.supply
            )
        );
        d.hook = new SpearValidationHook(ETH_REGISTRY, vm.envOr("FLEET_LABEL", string("spear")), BLOX_FACTORY, 1);
        AuctionParameters memory params = AuctionParameters({
            currency: address(USDC),
            tokensRecipient: issuer,
            fundsRecipient: issuer,
            startBlock: d.startBlock,
            endBlock: d.endBlock,
            claimBlock: d.endBlock,
            tickSpacing: TICK,
            validationHook: address(d.hook),
            floorPrice: FLOOR_USDC * TICKS_PER_USDC * TICK,
            requiredCurrencyRaised: 0,
            auctionStepsData: abi.encodePacked(uint24(MPS_TOTAL / blocks), uint40(blocks))
        });
        d.auction = address(
            CCA_FACTORY.create(
                address(d.note), d.supply, abi.encode(params), keccak256(abi.encode("sandbox", strikeDate))
            )
        );
        IERC20(address(d.note)).transfer(d.auction, d.supply);
        IContinuousClearingAuction(d.auction).onTokensReceived();
        d.hook.bindAuction(d.auction);
        vm.stopBroadcast();

        string memory k = "sandbox";
        vm.serializeAddress(k, "oracle", address(d.oracle));
        vm.serializeAddress(k, "note", address(d.note));
        vm.serializeAddress(k, "hook", address(d.hook));
        vm.serializeAddress(k, "auction", d.auction);
        vm.serializeUint(k, "auctionStartBlock", d.startBlock);
        vm.serializeUint(k, "auctionEndBlock", d.endBlock);
        vm.serializeUint(k, "auctionNotes", d.supply / 1e18);
        vm.serializeUint(k, "floorUsdc", FLOOR_USDC);
        vm.serializeUint(k, "riskClass", 1);
        vm.serializeUint(k, "maturity", d.maturity);
        string memory out = vm.serializeString(k, "termsFile", string.concat("contracts/terms/", TERMS_FILE));
        string memory file = vm.envOr("DEPLOYMENTS_FILE", string(""));
        if (bytes(file).length > 0) vm.writeJson(out, file);
    }
}
