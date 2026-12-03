// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BasePayoff} from "./BasePayoff.sol";

contract KnockInReverseConvertible is BasePayoff {
    uint256 public immutable couponBps;
    uint256 public immutable strikeBps;
    uint256 public immutable barrierBps;

    constructor(uint256 notional_, uint256 initialLevel_, uint256 couponBps_, uint256 strikeBps_, uint256 barrierBps_)
        BasePayoff(notional_, initialLevel_)
    {
        couponBps = couponBps_;
        strikeBps = strikeBps_;
        barrierBps = barrierBps_;
    }

    function kind() external pure returns (string memory) {
        return "knock-in-reverse-convertible";
    }

    function knockedIn(uint256[] calldata fixings) public view returns (bool) {
        for (uint256 i; i < fixings.length; ++i) {
            if (_atOrBelow(fixings[i], barrierBps)) return true;
        }
        return false;
    }

    function _payoff(uint256[] calldata fixings) internal view override returns (uint256) {
        uint256 finalLevel = fixings[fixings.length - 1];
        uint256 coupon = notional * couponBps / BPS;
        bool belowStrike = finalLevel * BPS < initialLevel * strikeBps;
        if (knockedIn(fixings) && belowStrike) {
            return notional * finalLevel / initialLevel + coupon;
        }
        return notional + coupon;
    }
}
