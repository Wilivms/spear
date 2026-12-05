// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IFixingOracle} from "./interfaces/IFixingOracle.sol";

contract SpearOracle is Ownable, IFixingOracle {
    uint8 public constant decimals = 8;
    string public underlying;

    mapping(uint64 date => uint256 level) private _fixings;
    uint64 public lastDate;
    uint256 public lastLevel;

    event FixingRecorded(uint64 indexed date, uint256 level);

    error FutureFixing(uint64 date);
    error FixingAlreadySet(uint64 date);
    error FixingMissing(uint64 date);
    error ZeroLevel();

    constructor(address owner_, string memory underlying_) Ownable(owner_) {
        underlying = underlying_;
    }

    function recordFixing(uint64 date, uint256 level) external onlyOwner {
        if (date > block.timestamp) revert FutureFixing(date);
        if (level == 0) revert ZeroLevel();
        if (_fixings[date] != 0) revert FixingAlreadySet(date);
        _fixings[date] = level;
        if (date >= lastDate) {
            lastDate = date;
            lastLevel = level;
        }
        emit FixingRecorded(date, level);
    }

    function hasFixing(uint64 date) external view returns (bool) {
        return _fixings[date] != 0;
    }

    function fixingAt(uint64 date) public view returns (uint256 level) {
        level = _fixings[date];
        if (level == 0) revert FixingMissing(date);
    }

    function fixingsAt(uint64[] calldata dates) external view returns (uint256[] memory levels) {
        levels = new uint256[](dates.length);
        for (uint256 i; i < dates.length; ++i) {
            levels[i] = fixingAt(dates[i]);
        }
    }
}
