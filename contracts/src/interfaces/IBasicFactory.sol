// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IBasicFactory {
    function isClone(address cloneAddress) external view returns (bool);

    function cloneBlox(address initialOwner, address broadcaster, address recovery, uint256 timeLockPeriodSec)
        external
        returns (address cloneAddress);
}

interface IBloxOwner {
    function owner() external view returns (address);
}
