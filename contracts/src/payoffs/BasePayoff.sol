// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPayoff} from "../interfaces/IPayoff.sol";

abstract contract BasePayoff is IPayoff {
    uint256 internal constant BPS = 10_000;

    uint256 public immutable notional;
    uint256 public immutable initialLevel;

    constructor(uint256 notional_, uint256 initialLevel_) {
        notional = notional_;
        initialLevel = initialLevel_;
    }

    function payoffPerNote(uint256[] calldata fixings) external view returns (uint256) {
        if (fixings.length == 0) revert NoFixings();
        return _payoff(fixings);
    }

    function _payoff(uint256[] calldata fixings) internal view virtual returns (uint256);

    function _atOrBelow(uint256 level, uint256 bps) internal view returns (bool) {
        return level * BPS <= initialLevel * bps;
    }

    function _atOrAbove(uint256 level, uint256 bps) internal view returns (bool) {
        return level * BPS >= initialLevel * bps;
    }
}
