// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IFixingOracle} from "./interfaces/IFixingOracle.sol";

interface AggregatorV3Interface {
    function decimals() external view returns (uint8);
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
    function getRoundData(uint80 roundId)
        external
        view
        returns (uint80, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}

contract ChainlinkFixingOracle is IFixingOracle {
    struct Fixing {
        uint256 level;
        uint80 roundId;
        uint64 updatedAt;
        uint64 fixedAt;
        address fixer;
    }

    AggregatorV3Interface public immutable feed;
    uint8 public immutable decimals;
    uint64 public immutable maxStaleness;
    uint256 public immutable maxScan;
    uint64 public immutable strikeDate;
    uint256 public immutable initialLevel;
    uint80 public immutable strikeRound;
    string public underlying;

    uint64[] private _dates;
    mapping(uint64 date => Fixing) private _fixings;
    uint64 public lastDate;
    uint256 public lastLevel;

    event Fixed(
        uint256 indexed index, uint64 indexed date, uint256 level, uint80 roundId, uint64 updatedAt, address fixer
    );

    error InvalidSchedule();
    error UnknownIndex(uint256 index);
    error TooEarly(uint64 date);
    error AlreadyFixed(uint64 date);
    error StalePrice(uint64 date, uint64 updatedAt);
    error NoRoundBefore(uint64 date);
    error BadPrice(int256 answer);
    error FixingMissing(uint64 date);
    error NotInForce(uint64 date, uint80 roundId);

    constructor(
        AggregatorV3Interface feed_,
        string memory underlying_,
        uint64[] memory dates,
        uint64 maxStaleness_,
        uint256 maxScan_
    ) {
        feed = feed_;
        underlying = underlying_;
        decimals = feed_.decimals();
        maxStaleness = maxStaleness_;
        maxScan = maxScan_;
        (uint80 roundId, int256 answer,, uint256 updatedAt,) = feed_.latestRoundData();
        if (answer <= 0) revert BadPrice(answer);
        if (block.timestamp - updatedAt > maxStaleness_) revert StalePrice(uint64(block.timestamp), uint64(updatedAt));
        if (dates.length == 0 || dates[0] <= block.timestamp) revert InvalidSchedule();
        for (uint256 i = 1; i < dates.length; ++i) {
            if (dates[i] <= dates[i - 1]) revert InvalidSchedule();
        }
        _dates = dates;
        strikeDate = uint64(updatedAt);
        initialLevel = uint256(answer);
        strikeRound = roundId;
        _fixings[uint64(updatedAt)] =
            Fixing(uint256(answer), roundId, uint64(updatedAt), uint64(block.timestamp), msg.sender);
        lastDate = uint64(updatedAt);
        lastLevel = uint256(answer);
    }

    function observationDates() external view returns (uint64[] memory) {
        return _dates;
    }

    function fix(uint256 index) external returns (uint256 level) {
        uint64 date = _due(index);
        (uint80 roundId, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        uint256 scanned;
        while (updatedAt > date) {
            if (++scanned > maxScan || uint64(roundId) <= 1) revert NoRoundBefore(date);
            roundId -= 1;
            (, answer,, updatedAt,) = feed.getRoundData(roundId);
        }
        return _record(index, date, roundId, answer, updatedAt);
    }

    function fixAtRound(uint256 index, uint80 roundId) external returns (uint256 level) {
        uint64 date = _due(index);
        (, int256 answer,, uint256 updatedAt,) = feed.getRoundData(roundId);
        if (updatedAt > date) revert NotInForce(date, roundId);
        (uint80 latest,,,,) = feed.latestRoundData();
        if (roundId != latest) {
            (,,, uint256 nextUpdatedAt,) = feed.getRoundData(roundId + 1);
            if (nextUpdatedAt <= date) revert NotInForce(date, roundId);
        }
        return _record(index, date, roundId, answer, updatedAt);
    }

    function _due(uint256 index) internal view returns (uint64 date) {
        if (index >= _dates.length) revert UnknownIndex(index);
        date = _dates[index];
        if (block.timestamp < date) revert TooEarly(date);
        if (_fixings[date].level != 0) revert AlreadyFixed(date);
    }

    function _record(uint256 index, uint64 date, uint80 roundId, int256 answer, uint256 updatedAt)
        internal
        returns (uint256 level)
    {
        if (answer <= 0) revert BadPrice(answer);
        if (date - updatedAt > maxStaleness) revert StalePrice(date, uint64(updatedAt));
        level = uint256(answer);
        _fixings[date] = Fixing(level, roundId, uint64(updatedAt), uint64(block.timestamp), msg.sender);
        if (date >= lastDate) {
            lastDate = date;
            lastLevel = level;
        }
        emit Fixed(index, date, level, roundId, uint64(updatedAt), msg.sender);
    }

    function fixing(uint64 date) external view returns (Fixing memory) {
        return _fixings[date];
    }

    function hasFixing(uint64 date) external view returns (bool) {
        return _fixings[date].level != 0;
    }

    function fixingAt(uint64 date) public view returns (uint256 level) {
        level = _fixings[date].level;
        if (level == 0) revert FixingMissing(date);
    }

    function fixingsAt(uint64[] calldata dates) external view returns (uint256[] memory levels) {
        levels = new uint256[](dates.length);
        for (uint256 i; i < dates.length; ++i) {
            levels[i] = fixingAt(dates[i]);
        }
    }
}
