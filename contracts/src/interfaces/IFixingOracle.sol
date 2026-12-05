// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IFixingOracle {
    function fixingsAt(uint64[] calldata dates) external view returns (uint256[] memory levels);
}
