// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {
    ValidationHookIntrospection
} from "continuous-clearing-auction/periphery/validationHooks/ValidationHookIntrospection.sol";
import {IEnsRegistryV2, IEnsExtendedResolver, IEnsProfiles} from "./interfaces/IEnsV2.sol";
import {IBasicFactory, IBloxOwner} from "./interfaces/IBasicFactory.sol";

contract SpearValidationHook is ValidationHookIntrospection {
    struct Mandate {
        uint256 maxNotional;
        uint8 maxRiskClass;
        uint64 expiry;
    }

    bytes32 public constant ETH_NODE = 0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae;
    string public constant MANDATE_KEY = "spear.mandate";

    IEnsRegistryV2 public immutable ethRegistry;
    bytes32 public immutable fleetNode;
    IBasicFactory public immutable bloxFactory;
    uint8 public immutable riskClass;
    address public immutable deployer;

    string public fleetLabel;
    address public auction;
    mapping(address account => uint256 amount) public notionalOf;

    event AuctionBound(address indexed auction);
    event BidValidated(address indexed account, string label, uint128 amount, uint256 cumulativeNotional);

    error AuctionAlreadyBound();
    error NotDeployer();
    error NotAuction();
    error SenderMustBeOwner();
    error NotBloxchainAccount();
    error MissingEnsLabel();
    error NoFleetRegistry();
    error EnsNameMismatch();
    error PrincipalMismatch();
    error NoMandate();
    error MandateExpired(uint64 expiry);
    error RiskClassTooHigh(uint8 productRiskClass, uint8 maxRiskClass);
    error NotionalCapExceeded(uint256 requested, uint256 maxNotional);

    constructor(IEnsRegistryV2 ethRegistry_, string memory fleetLabel_, IBasicFactory bloxFactory_, uint8 riskClass_) {
        ethRegistry = ethRegistry_;
        fleetLabel = fleetLabel_;
        fleetNode = keccak256(abi.encodePacked(ETH_NODE, keccak256(bytes(fleetLabel_))));
        bloxFactory = bloxFactory_;
        riskClass = riskClass_;
        deployer = msg.sender;
    }

    function bindAuction(address auction_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (auction != address(0)) revert AuctionAlreadyBound();
        auction = auction_;
        emit AuctionBound(auction_);
    }

    function validate(uint256, uint128 amount, address owner, address sender, bytes calldata hookData) external {
        if (msg.sender != auction) revert NotAuction();
        (string memory label,) = check(amount, owner, sender, hookData);
        uint256 cumulative = notionalOf[sender] + amount;
        notionalOf[sender] = cumulative;
        emit BidValidated(sender, label, amount, cumulative);
    }

    function check(uint128 amount, address owner, address sender, bytes calldata hookData)
        public
        view
        returns (string memory label, Mandate memory mandate)
    {
        if (sender != owner) revert SenderMustBeOwner();
        if (!bloxFactory.isClone(sender)) revert NotBloxchainAccount();
        if (hookData.length == 0) revert MissingEnsLabel();
        label = abi.decode(hookData, (string));
        if (bytes(label).length == 0 || bytes(label).length > 63) revert EnsNameMismatch();
        IEnsRegistryV2 fleet = IEnsRegistryV2(ethRegistry.getSubregistry(fleetLabel));
        if (address(fleet) == address(0)) revert NoFleetRegistry();
        IEnsExtendedResolver resolver = IEnsExtendedResolver(fleet.getResolver(label));
        if (address(resolver) == address(0)) revert EnsNameMismatch();
        if (fleet.getOwner(uint256(keccak256(bytes(label)))) != IBloxOwner(sender).owner()) {
            revert PrincipalMismatch();
        }
        bytes memory name = dnsEncode(label);
        bytes32 node = nodeOf(label);
        if (_resolveAddr(resolver, name, node) != sender) revert EnsNameMismatch();
        mandate = _decodeMandate(_resolveData(resolver, name, node));
        if (block.timestamp > mandate.expiry) revert MandateExpired(mandate.expiry);
        if (riskClass > mandate.maxRiskClass) revert RiskClassTooHigh(riskClass, mandate.maxRiskClass);
        uint256 requested = notionalOf[sender] + amount;
        if (requested > mandate.maxNotional) revert NotionalCapExceeded(requested, mandate.maxNotional);
    }

    function nodeOf(string memory label) public view returns (bytes32) {
        return keccak256(abi.encodePacked(fleetNode, keccak256(bytes(label))));
    }

    function dnsEncode(string memory label) public view returns (bytes memory) {
        return abi.encodePacked(
            uint8(bytes(label).length), label, uint8(bytes(fleetLabel).length), fleetLabel, hex"03657468", hex"00"
        );
    }

    function _resolveAddr(IEnsExtendedResolver resolver, bytes memory name, bytes32 node)
        internal
        view
        returns (address)
    {
        try resolver.resolve(name, abi.encodeCall(IEnsProfiles.addr, (node))) returns (bytes memory result) {
            return result.length == 32 ? abi.decode(result, (address)) : address(0);
        } catch {
            return address(0);
        }
    }

    function _resolveData(IEnsExtendedResolver resolver, bytes memory name, bytes32 node)
        internal
        view
        returns (bytes memory)
    {
        try resolver.resolve(
            name, abi.encodeCall(IEnsProfiles.data, (node, MANDATE_KEY))
        ) returns (bytes memory result) {
            return result.length >= 64 ? abi.decode(result, (bytes)) : bytes("");
        } catch {
            return bytes("");
        }
    }

    function _decodeMandate(bytes memory raw) internal pure returns (Mandate memory mandate) {
        if (raw.length != 96) revert NoMandate();
        (uint256 maxNotional, uint256 maxRiskClass, uint256 expiry) = abi.decode(raw, (uint256, uint256, uint256));
        if (maxRiskClass > type(uint8).max || expiry > type(uint64).max) revert NoMandate();
        mandate = Mandate(maxNotional, uint8(maxRiskClass), uint64(expiry));
    }
}
