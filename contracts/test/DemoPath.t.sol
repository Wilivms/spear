// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {CapitalProtectedNote} from "../src/payoffs/CapitalProtectedNote.sol";
import {KnockInReverseConvertible} from "../src/payoffs/KnockInReverseConvertible.sol";
import {SharkFinNote} from "../src/payoffs/SharkFinNote.sol";

contract DemoPathTest is Test {
    uint256 constant NOTIONAL = 100e6;
    uint256 constant INITIAL_LEVEL = 5_000e8;

    function _level(uint256 bps) internal pure returns (uint256) {
        return INITIAL_LEVEL * bps / 10_000;
    }

    function _path() internal pure returns (uint256[] memory fixings) {
        fixings = new uint256[](3);
        fixings[0] = _level(13_200);
        fixings[1] = _level(5_500);
        fixings[2] = _level(8_000);
    }

    function test_demoPathExercisesEveryBarrier() public {
        SharkFinNote fin = new SharkFinNote(NOTIONAL, INITIAL_LEVEL, 10_000, 10_000, 13_000, 500);
        KnockInReverseConvertible kirc = new KnockInReverseConvertible(NOTIONAL, INITIAL_LEVEL, 800, 10_000, 6_000);
        CapitalProtectedNote cpn = new CapitalProtectedNote(NOTIONAL, INITIAL_LEVEL, 10_000, 7_000);
        uint256[] memory path = _path();
        uint256[] memory last = new uint256[](1);
        last[0] = path[2];

        assertTrue(fin.knockedOut(path));
        assertEq(fin.payoffPerNote(path), 105e6);
        assertTrue(kirc.knockedIn(path));
        assertEq(kirc.payoffPerNote(path), 88e6);
        assertEq(cpn.payoffPerNote(last), 100e6);
    }
}
