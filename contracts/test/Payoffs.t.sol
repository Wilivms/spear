// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IPayoff} from "../src/interfaces/IPayoff.sol";
import {CapitalProtectedNote} from "../src/payoffs/CapitalProtectedNote.sol";
import {KnockInReverseConvertible} from "../src/payoffs/KnockInReverseConvertible.sol";
import {SharkFinNote} from "../src/payoffs/SharkFinNote.sol";

contract PayoffsTest is Test {
    uint256 constant N = 100e6;
    uint256 constant I = 5000e8;

    CapitalProtectedNote cpn;
    KnockInReverseConvertible kirc;
    SharkFinNote shark;

    function setUp() public {
        cpn = new CapitalProtectedNote(N, I, 10_000, 7_000);
        kirc = new KnockInReverseConvertible(N, I, 800, 10_000, 6_000);
        shark = new SharkFinNote(N, I, 10_000, 10_000, 13_000, 500);
    }

    function _pct(uint256 bps) internal pure returns (uint256) {
        return I * bps / 10_000;
    }

    function _path(uint256 a, uint256 b, uint256 c) internal pure returns (uint256[] memory f) {
        f = new uint256[](3);
        f[0] = _pct(a);
        f[1] = _pct(b);
        f[2] = _pct(c);
    }

    function test_emptyFixingsRevert() public {
        uint256[] memory empty;
        vm.expectRevert(IPayoff.NoFixings.selector);
        cpn.payoffPerNote(empty);
    }

    function test_cpn_grid() public view {
        assertEq(cpn.payoffPerNote(_path(10_000, 10_000, 5_000)), 100e6);
        assertEq(cpn.payoffPerNote(_path(10_000, 10_000, 10_000)), 100e6);
        assertEq(cpn.payoffPerNote(_path(10_000, 10_000, 12_000)), 114e6);
        assertEq(cpn.payoffPerNote(_path(20_000, 5_000, 15_000)), 135e6);
        assertEq(cpn.payoffPerNote(_path(10_000, 10_000, 20_000)), 170e6);
    }

    function test_kirc_noKnockIn() public view {
        assertEq(kirc.payoffPerNote(_path(9_000, 7_000, 8_000)), 108e6);
        assertEq(kirc.payoffPerNote(_path(9_000, 6_001, 12_000)), 108e6);
    }

    function test_kirc_barrierExactlyHit() public view {
        assertEq(kirc.payoffPerNote(_path(9_000, 6_000, 8_000)), 80e6 + 8e6);
        assertTrue(kirc.knockedIn(_path(9_000, 6_000, 8_000)));
    }

    function test_kirc_knockedInButRecovered() public view {
        assertEq(kirc.payoffPerNote(_path(5_000, 9_000, 10_000)), 108e6);
        assertEq(kirc.payoffPerNote(_path(5_000, 9_000, 11_000)), 108e6);
    }

    function test_kirc_knockInOnlyOnFinalFixing() public view {
        assertEq(kirc.payoffPerNote(_path(9_000, 8_000, 5_500)), 55e6 + 8e6);
        assertEq(kirc.payoffPerNote(_path(9_000, 8_000, 6_000)), 60e6 + 8e6);
        assertEq(kirc.payoffPerNote(_path(9_000, 8_000, 6_001)), 108e6);
    }

    function test_shark_grid() public view {
        assertEq(shark.payoffPerNote(_path(10_000, 10_000, 8_000)), 100e6);
        assertEq(shark.payoffPerNote(_path(10_000, 11_000, 12_000)), 120e6);
        assertEq(shark.payoffPerNote(_path(10_000, 12_999, 12_999)), 129.99e6);
    }

    function test_shark_knockOutExactlyAtCap() public view {
        assertEq(shark.payoffPerNote(_path(10_000, 13_000, 12_000)), 105e6);
        assertTrue(shark.knockedOut(_path(10_000, 13_000, 12_000)));
    }

    function test_shark_knockOutOnFinalFixing() public view {
        assertEq(shark.payoffPerNote(_path(10_000, 11_000, 13_000)), 105e6);
        assertEq(shark.payoffPerNote(_path(10_000, 11_000, 15_000)), 105e6);
    }

    function test_shark_knockOutThenCrash() public view {
        assertEq(shark.payoffPerNote(_path(14_000, 5_000, 5_000)), 105e6);
    }

    function testFuzz_cpnNeverBelowProtection(uint256 finalBps) public view {
        finalBps = bound(finalBps, 1, 50_000);
        assertGe(cpn.payoffPerNote(_path(10_000, 10_000, finalBps)), 100e6);
    }

    function testFuzz_kircBounded(uint256 a, uint256 b, uint256 c) public view {
        a = bound(a, 1, 30_000);
        b = bound(b, 1, 30_000);
        c = bound(c, 1, 30_000);
        assertLe(kirc.payoffPerNote(_path(a, b, c)), 108e6);
    }

    function testFuzz_sharkBounded(uint256 a, uint256 b, uint256 c) public view {
        a = bound(a, 1, 30_000);
        b = bound(b, 1, 30_000);
        c = bound(c, 1, 30_000);
        uint256 p = shark.payoffPerNote(_path(a, b, c));
        assertGe(p, 100e6);
        assertLt(p, 130e6);
    }
}
