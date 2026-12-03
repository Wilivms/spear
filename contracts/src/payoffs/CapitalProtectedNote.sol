// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BasePayoff} from "./BasePayoff.sol";

contract CapitalProtectedNote is BasePayoff {
    uint256 public immutable protectionBps;
    uint256 public immutable participationBps;

    constructor(uint256 notional_, uint256 initialLevel_, uint256 protectionBps_, uint256 participationBps_)
        BasePayoff(notional_, initialLevel_)
    {
        protectionBps = protectionBps_;
        participationBps = participationBps_;
    }

    function kind() external pure returns (string memory) {
        return "capital-protected-note";
    }

    function _payoff(uint256[] calldata fixings) internal view override returns (uint256) {
        uint256 finalLevel = fixings[fixings.length - 1];
        uint256 gain = finalLevel > initialLevel
            ? notional * participationBps * (finalLevel - initialLevel) / (BPS * initialLevel)
            : 0;
        return notional * protectionBps / BPS + gain;
    }
}
