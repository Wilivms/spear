// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPayoff} from "../src/interfaces/IPayoff.sol";
import {IEnsRegistryV2} from "../src/interfaces/IEnsV2.sol";
import {IBasicFactory} from "../src/interfaces/IBasicFactory.sol";
import {SpearOracle} from "../src/SpearOracle.sol";
import {ChainlinkFixingOracle, AggregatorV3Interface} from "../src/ChainlinkFixingOracle.sol";
import {IFixingOracle} from "../src/interfaces/IFixingOracle.sol";
import {SpearNote} from "../src/SpearNote.sol";
import {SpearValidationHook} from "../src/SpearValidationHook.sol";
import {CapitalProtectedNote} from "../src/payoffs/CapitalProtectedNote.sol";
import {KnockInReverseConvertible} from "../src/payoffs/KnockInReverseConvertible.sol";
import {SharkFinNote} from "../src/payoffs/SharkFinNote.sol";
import {AuctionParameters} from "continuous-clearing-auction/interfaces/IContinuousClearingAuction.sol";
import {
    IContinuousClearingAuctionFactory
} from "continuous-clearing-auction/interfaces/IContinuousClearingAuctionFactory.sol";
import {IContinuousClearingAuction} from "continuous-clearing-auction/interfaces/IContinuousClearingAuction.sol";

contract Deploy is Script {
    IERC20 constant USDC = IERC20(0x240b0316Df57887DBBE58b586508b19e633a14aa);
    IEnsRegistryV2 constant ETH_REGISTRY = IEnsRegistryV2(0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4);
    IBasicFactory constant BLOX_FACTORY = IBasicFactory(0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8);
    string constant TERMS_BASE = "https://raw.githubusercontent.com/Wilivms/spear/main/contracts/terms/";

    uint256 constant NOTIONAL = 100e6;
    uint256 constant INITIAL_LEVEL = 5_000e8;
    AggregatorV3Interface constant ETH_USD = AggregatorV3Interface(0x694AA1769357215DE4FAC081bf1f309aDC325306);
    uint64 constant MAX_STALENESS = 2 hours;
    uint256 constant MAX_SCAN = 500;
    uint256 constant TICK = (uint256(1e4) << 96) / 1e18;
    uint256 constant TICKS_PER_USDC = 100;
    uint256 constant FLOOR_USDC = 90;
    uint24 constant MPS_TOTAL = 1e7;
    IContinuousClearingAuctionFactory constant CCA_FACTORY =
        IContinuousClearingAuctionFactory(0x000000001F26a0044BaA66024e7b6599c61963F8);

    struct Product {
        string key;
        string name;
        string symbol;
        string termsFile;
        uint8 riskClass;
        IPayoff payoff;
        uint64[] dates;
    }

    address issuer;
    IFixingOracle oracle;
    address oracleOwner;
    uint256 initialLevel;
    uint64 strikeDate;
    string json;
    bool createAuctions;
    uint64 auctionStart;
    uint64 auctionEnd;
    uint64 issueDate;
    bool anchoredAtIssue;

    function run() external {
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        uint256 fixingKey = vm.envUint("FIXING_AGENT_PRIVATE_KEY");
        issuer = vm.addr(key);
        uint64 spacing = uint64(vm.envOr("OBSERVATION_SPACING", uint256(1 days)));
        uint64 firstObservation = uint64(vm.envOr("FIRST_OBSERVATION_DELAY", uint256(spacing)));
        createAuctions = vm.envOr("CREATE_AUCTIONS", false);
        uint64 auctionBlocks = uint64(vm.envOr("AUCTION_BLOCKS", uint256(250)));
        require(MPS_TOTAL % auctionBlocks == 0, "AUCTION_BLOCKS must divide 1e7");
        auctionStart = uint64(block.number + vm.envOr("AUCTION_START_DELAY_BLOCKS", uint256(10)));
        auctionEnd = auctionStart + auctionBlocks;
        strikeDate = uint64(block.timestamp);
        anchoredAtIssue = vm.envOr("ANCHOR_AT_ISSUE", false);
        issueDate = anchoredAtIssue ? strikeDate + uint64(vm.envOr("ISSUE_DELAY", uint256(0))) : 0;

        uint64[] memory three = new uint64[](3);
        uint256[] memory market = vm.envOr("MARKET_DATES", ",", new uint256[](0));
        if (market.length > 0) {
            require(market.length == 3, "MARKET_DATES needs 3 dates");
            for (uint256 i; i < 3; ++i) {
                three[i] = uint64(market[i]);
            }
            vm.startBroadcast(key);
            ChainlinkFixingOracle chainlink =
                new ChainlinkFixingOracle(ETH_USD, "ETH / USD (Chainlink, Sepolia)", three, MAX_STALENESS, MAX_SCAN);
            oracle = chainlink;
            initialLevel = chainlink.initialLevel();
            strikeDate = chainlink.strikeDate();
        } else {
            for (uint256 i; i < 3; ++i) {
                three[i] = strikeDate + firstObservation + uint64(i) * spacing;
            }
            vm.startBroadcast(key);
            SpearOracle simulated = new SpearOracle(vm.addr(fixingKey), "SPX-like index (simulated)");
            vm.stopBroadcast();
            vm.broadcast(fixingKey);
            simulated.recordFixing(strikeDate, INITIAL_LEVEL);
            vm.startBroadcast(key);
            oracle = simulated;
            oracleOwner = simulated.owner();
            initialLevel = INITIAL_LEVEL;
        }

        uint64[] memory single = new uint64[](1);
        single[0] = three[2];

        _deploy(
            Product(
                "cpn",
                "SPEAR Capital-Protected Note",
                "sCPN",
                "capital-protected-note.md",
                1,
                new CapitalProtectedNote(NOTIONAL, initialLevel, 10_000, 7_000),
                single
            )
        );
        _deploy(
            Product(
                "kirc",
                "SPEAR Knock-In Reverse Convertible",
                "sKIRC",
                "knock-in-reverse-convertible.md",
                3,
                new KnockInReverseConvertible(NOTIONAL, initialLevel, 800, 10_000, 6_000),
                three
            )
        );
        _deploy(
            Product(
                "fin",
                "SPEAR Shark-Fin Note",
                "sFIN",
                "shark-fin-note.md",
                2,
                new SharkFinNote(NOTIONAL, initialLevel, 10_000, 10_000, 13_000, 500),
                three
            )
        );
        vm.stopBroadcast();

        vm.serializeUint("root", "chainId", block.chainid);
        vm.serializeAddress("root", "issuer", issuer);
        vm.serializeAddress("root", "oracle", address(oracle));
        vm.serializeAddress("root", "oracleOwner", oracleOwner);
        vm.serializeString("root", "oracleKind", market.length > 0 ? "chainlink" : "simulated");
        if (market.length > 0) vm.serializeAddress("root", "priceFeed", address(ETH_USD));
        vm.serializeUint("root", "strikeDate", strikeDate);
        vm.serializeUint("root", "initialLevel", initialLevel);
        vm.serializeUint("root", "timeScale", vm.envOr("TIME_SCALE", uint256(1)));
        string memory out = vm.serializeString("root", "products", json);
        vm.writeJson(out, vm.envOr("DEPLOYMENTS_FILE", string("../deployments/sepolia.json")));
    }

    function _deploy(Product memory p) internal {
        string memory terms = vm.readFile(string.concat("terms/", p.termsFile));
        uint256 auctionSupply = vm.envOr(string.concat("AUCTION_NOTES_", p.key), uint256(1_000)) * 1e18;
        uint256 poolReserve = vm.envOr("POOL_NOTES", uint256(0)) * 1e18;
        bytes32 termsHash = keccak256(bytes(terms));
        SpearNote note = new SpearNote(
            p.name,
            p.symbol,
            SpearNote.Terms(
                issuer,
                USDC,
                p.payoff,
                oracle,
                termsHash,
                string.concat(TERMS_BASE, p.termsFile),
                p.riskClass,
                p.dates,
                issueDate,
                anchoredAtIssue,
                auctionSupply + poolReserve
            )
        );
        SpearValidationHook hook =
            new SpearValidationHook(ETH_REGISTRY, vm.envOr("FLEET_LABEL", string("spear")), BLOX_FACTORY, p.riskClass);

        string memory k = p.key;
        if (createAuctions) {
            address auction = _auction(note, hook, p.key, auctionSupply);
            vm.serializeAddress(k, "auction", auction);
            vm.serializeUint(k, "auctionStartBlock", auctionStart);
            vm.serializeUint(k, "auctionEndBlock", auctionEnd);
            vm.serializeUint(k, "auctionNotes", auctionSupply / 1e18);
            vm.serializeUint(k, "poolNotes", poolReserve / 1e18);
            vm.serializeUint(k, "floorUsdc", FLOOR_USDC);
        }
        vm.serializeAddress(k, "note", address(note));
        vm.serializeAddress(k, "payoff", address(p.payoff));
        vm.serializeAddress(k, "hook", address(hook));
        vm.serializeUint(k, "riskClass", p.riskClass);
        vm.serializeUint(k, "issueDate", issueDate);
        vm.serializeBool(k, "anchoredAtIssue", anchoredAtIssue);
        vm.serializeString(k, "termsFile", string.concat("contracts/terms/", p.termsFile));
        vm.serializeBytes32(k, "termsHash", termsHash);
        string memory product = vm.serializeUint(k, "observationDates", _toUint(p.dates));
        json = vm.serializeString("products", k, product);
    }

    function _auction(SpearNote note, SpearValidationHook hook, string memory key, uint256 supply)
        internal
        returns (address auction)
    {
        AuctionParameters memory params = AuctionParameters({
            currency: address(USDC),
            tokensRecipient: issuer,
            fundsRecipient: issuer,
            startBlock: auctionStart,
            endBlock: auctionEnd,
            claimBlock: auctionEnd,
            tickSpacing: TICK,
            validationHook: address(hook),
            floorPrice: FLOOR_USDC * TICKS_PER_USDC * TICK,
            requiredCurrencyRaised: 0,
            auctionStepsData: abi.encodePacked(
                uint24(MPS_TOTAL / (auctionEnd - auctionStart)), uint40(auctionEnd - auctionStart)
            )
        });
        bytes32 salt = keccak256(abi.encode(key, strikeDate));
        auction = address(CCA_FACTORY.create(address(note), supply, abi.encode(params), salt));
        IERC20(address(note)).transfer(auction, supply);
        IContinuousClearingAuction(auction).onTokensReceived();
        hook.bindAuction(auction);
    }

    function _toUint(uint64[] memory dates) internal pure returns (uint256[] memory out) {
        out = new uint256[](dates.length);
        for (uint256 i; i < dates.length; ++i) {
            out[i] = dates[i];
        }
    }
}
