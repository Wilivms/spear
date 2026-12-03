// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BasePayoff} from "./BasePayoff.sol";

contract SharkFinNote is BasePayoff {
    uint256 public immutable protectionBps;
    uint256 public immutable participationBps;
    uint256 public immutable knockOutBps;
    uint256 public immutable rebateBps;

    constructor(
        uint256 notional_,
        uint256 initialLevel_,
        uint256 protectionBps_,
        uint256 participationBps_,
        uint256 knockOutBps_,
        uint256 rebateBps_
    ) BasePayoff(notional_, initialLevel_) {
        protectionBps = protectionBps_;
        participationBps = participationBps_;
        knockOutBps = knockOutBps_;
        rebateBps = rebateBps_;
    }

    function kind() external pure returns (string memory) {
        return "shark-fin-note";
    }

    function knockedOut(uint256[] calldata fixings) public view returns (bool) {
        for (uint256 i; i < fixings.length; ++i) {
            if (_atOrAbove(fixings[i], knockOutBps)) return true;
        }
        return false;
    }

    function _payoff(uint256[] calldata fixings) internal view override returns (uint256) {
        if (knockedOut(fixings)) return notional * (BPS + rebateBps) / BPS;
        uint256 finalLevel = fixings[fixings.length - 1];
        uint256 gain = finalLevel > initialLevel
            ? notional * participationBps * (finalLevel - initialLevel) / (BPS * initialLevel)
            : 0;
        return notional * protectionBps / BPS + gain;
    }
}
