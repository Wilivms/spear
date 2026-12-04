// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IBasicFactory} from "../../src/interfaces/IBasicFactory.sol";
import {IEnsRegistryV2} from "../../src/interfaces/IEnsV2.sol";
import {SpearValidationHook} from "../../src/SpearValidationHook.sol";

interface IMockUsdc is IERC20 {
    function mint(address to, uint256 amount) external;
}

interface IEthRegistrar {
    function commit(bytes32 commitment) external;

    function makeCommitment(
        string calldata label,
        address owner,
        bytes32 secret,
        address subregistry,
        address resolver,
        uint64 duration,
        bytes32 referrer
    ) external pure returns (bytes32);

    function register(
        string calldata label,
        address owner,
        bytes32 secret,
        address subregistry,
        address resolver,
        uint64 duration,
        IERC20 paymentToken,
        bytes32 referrer
    ) external returns (uint256 tokenId);

    function getRegisterPrice(string calldata label, uint64 duration, IERC20 paymentToken)
        external
        view
        returns (uint256 base, uint256 premium);
}

interface IVerifiableFactory {
    function deployProxy(address implementation, uint256 salt, bytes calldata data) external returns (address);
}

struct Grant {
    address account;
    uint256 roleBitmap;
}

interface IPermissionedResolver {
    function initialize(Grant[] calldata grants, bytes[] calldata calls) external;

    function setAddress(bytes calldata name, uint256 coinType, bytes calldata addressBytes) external;

    function setData(bytes calldata name, string calldata key, bytes calldata value) external;

    function setText(bytes calldata name, string calldata key, string calldata value) external;

    function grantSetterRoles(bytes calldata setter, address account) external returns (bool);

    function text(bytes32 node, string calldata key) external view returns (string memory);

    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory);
}

interface IUserRegistry is IEnsRegistryV2 {
    function initialize(Grant[] calldata grants) external;

    function register(
        string calldata label,
        address owner,
        address registry,
        address resolver,
        uint256 roleBitmap,
        uint64 expiry
    ) external returns (uint256);

    function setParent(address parent, string calldata label) external;

    function unregister(uint256 anyId) external;
}

abstract contract ForkBase is Test {
    IMockUsdc constant USDC = IMockUsdc(0x240b0316Df57887DBBE58b586508b19e633a14aa);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant CCA_FACTORY = 0x000000001F26a0044BaA66024e7b6599c61963F8;
    IEthRegistrar constant REGISTRAR = IEthRegistrar(0xf633e7FC17e2bbE0D0965D18ec1821dcB754a3d3);
    IEnsRegistryV2 constant ETH_REGISTRY = IEnsRegistryV2(0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4);
    IVerifiableFactory constant VERIFIABLE_FACTORY = IVerifiableFactory(0xDa70306C98E97eCe36F997a21368e53298572991);
    address constant RESOLVER_IMPL = 0x115eb53F0c60696633855F90b138178Fb40b2b2C;
    address constant USER_REGISTRY_IMPL = 0x9BD8a88719068D09ecee662f36C0E3856708366a;
    IBasicFactory constant BLOX_FACTORY = IBasicFactory(0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8);

    uint256 constant RESOLVER_ROLES = ((1 | (1 << 4) | (1 << 24)) << 128) | (1 | (1 << 4) | (1 << 24));
    uint256 constant FLEET_ROOT_ROLES = ((1 | (1 << 8)) << 128) | (1 | (1 << 8));
    uint256 constant SUBNAME_ROLES = (1 << 12) | (1 << 16) | (1 << 20) | (1 << 24) | (1 << 28);
    string constant FLEET = "spear-fork-fleet";
    bytes32 constant ETH_NODE = 0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae;

    IUserRegistry fleet;

    address human = makeAddr("human-owner");
    address broadcaster = makeAddr("broadcaster");

    function setUpFork() internal {
        string memory rpc = vm.envOr("SEPOLIA_RPC_URL", string("https://ethereum-sepolia-rpc.publicnode.com"));
        uint256 pinned = vm.envOr("FORK_BLOCK", uint256(0));
        if (pinned == 0) {
            vm.createSelectFork(rpc);
            pinned = block.number - 10;
        }
        vm.createSelectFork(rpc, pinned);
    }

    function cloneAccount() internal returns (address account) {
        vm.prank(human);
        account = BLOX_FACTORY.cloneBlox(human, broadcaster, human, 1 days);
    }

    function deployResolver(bytes32 salt) internal returns (IPermissionedResolver) {
        Grant[] memory grants = new Grant[](1);
        grants[0] = Grant(human, RESOLVER_ROLES);
        bytes memory init = abi.encodeCall(IPermissionedResolver.initialize, (grants, new bytes[](0)));
        vm.prank(human);
        return IPermissionedResolver(VERIFIABLE_FACTORY.deployProxy(RESOLVER_IMPL, uint256(salt), init));
    }

    function deployFleet() internal returns (IUserRegistry registry) {
        Grant[] memory grants = new Grant[](1);
        grants[0] = Grant(human, FLEET_ROOT_ROLES);
        bytes memory init = abi.encodeCall(IUserRegistry.initialize, (grants));
        vm.prank(human);
        registry =
            IUserRegistry(VERIFIABLE_FACTORY.deployProxy(USER_REGISTRY_IMPL, uint256(keccak256(bytes(FLEET))), init));
        registerName(FLEET, address(registry), address(0));
        vm.prank(human);
        registry.setParent(address(ETH_REGISTRY), FLEET);
    }

    function registerName(string memory label, address subregistry, address resolver) internal {
        uint64 duration = 365 days;
        bytes32 secret = keccak256(abi.encode(label, "secret"));
        bytes32 commitment = REGISTRAR.makeCommitment(label, human, secret, subregistry, resolver, duration, bytes32(0));
        (uint256 base, uint256 premium) = REGISTRAR.getRegisterPrice(label, duration, USDC);
        USDC.mint(human, base + premium);
        vm.startPrank(human);
        USDC.approve(address(REGISTRAR), base + premium);
        REGISTRAR.commit(commitment);
        vm.warp(block.timestamp + 61);
        vm.roll(block.number + 5);
        REGISTRAR.register(label, human, secret, subregistry, resolver, duration, USDC, bytes32(0));
        vm.stopPrank();
    }

    function registerAgentName(string memory label, IPermissionedResolver resolver) internal {
        if (address(fleet) == address(0)) fleet = deployFleet();
        vm.prank(human);
        fleet.register(label, human, address(0), address(resolver), SUBNAME_ROLES, uint64(block.timestamp + 365 days));
    }

    function nodeOf(string memory label) internal pure returns (bytes32) {
        bytes32 fleetNode = keccak256(abi.encodePacked(ETH_NODE, keccak256(bytes(FLEET))));
        return keccak256(abi.encodePacked(fleetNode, keccak256(bytes(label))));
    }

    function dnsName(string memory label) internal pure returns (bytes memory) {
        return
            abi.encodePacked(
                uint8(bytes(label).length), label, uint8(bytes(FLEET).length), FLEET, hex"03657468", hex"00"
            );
    }

    function mandate(uint256 maxNotional, uint8 maxRiskClass, uint64 expiry) internal pure returns (bytes memory) {
        return abi.encode(maxNotional, maxRiskClass, expiry);
    }

    function setupAgent(string memory label, uint256 maxNotional, uint8 maxRiskClass, uint64 expiry)
        internal
        returns (address account, IPermissionedResolver resolver)
    {
        account = cloneAccount();
        resolver = deployResolver(keccak256(bytes(label)));
        registerAgentName(label, resolver);
        bytes memory name = dnsName(label);
        vm.startPrank(human);
        resolver.setAddress(name, 60, abi.encodePacked(account));
        resolver.setData(name, "spear.mandate", mandate(maxNotional, maxRiskClass, expiry));
        vm.stopPrank();
    }

    function readText(IPermissionedResolver resolver, string memory label, string memory key)
        internal
        view
        returns (string memory)
    {
        bytes memory call = abi.encodeCall(IPermissionedResolver.text, (nodeOf(label), key));
        return abi.decode(resolver.resolve(dnsName(label), call), (string));
    }
}
