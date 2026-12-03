// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IPayoff {
    error NoFixings();

    function kind() external pure returns (string memory);

    function notional() external view returns (uint256);

    function initialLevel() external view returns (uint256);

    function payoffPerNote(uint256[] calldata fixings) external view returns (uint256 usdcPerNote);
}
