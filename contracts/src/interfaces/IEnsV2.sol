// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IEnsRegistryV2 {
    function getResolver(string calldata label) external view returns (address);

    function getSubregistry(string calldata label) external view returns (address);

    function getOwner(uint256 anyId) external view returns (address);
}

interface IEnsExtendedResolver {
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory);
}

interface IEnsProfiles {
    function addr(bytes32 node) external view returns (address payable);

    function data(bytes32 node, string calldata key) external view returns (bytes memory);
}
