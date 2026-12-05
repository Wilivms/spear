// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {ModifyLiquidityParams} from "v4-core/src/types/PoolOperation.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {SpearPoolBuyer} from "../src/SpearPoolBuyer.sol";

contract Token is ERC20 {
    uint8 private immutable _decimals;

    constructor(string memory name, uint8 decimals_) ERC20(name, name) {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract SpearPoolBuyerTest is Test {
    PoolManager manager;
    PoolModifyLiquidityTest router;
    Token usdc;
    Token note;
    Token unlisted;
    SpearPoolBuyer buyer;
    address agent = makeAddr("agent");
    address victim = makeAddr("victim");
    address attacker = makeAddr("attacker");

    function setUp() public {
        manager = new PoolManager(address(this));
        router = new PoolModifyLiquidityTest(IPoolManager(address(manager)));
        usdc = new Token("USDC", 6);
        note = new Token("NOTE", 18);
        unlisted = new Token("OTHER", 18);
        address[] memory notes = new address[](1);
        notes[0] = address(note);
        buyer = new SpearPoolBuyer(IPoolManager(address(manager)), IERC20(address(usdc)), notes);
        _seed(address(note));
        _seed(address(unlisted));
        usdc.mint(agent, 1_000e6);
        usdc.mint(victim, 1_000e6);
        vm.prank(agent);
        usdc.approve(address(buyer), 70e6);
        vm.prank(victim);
        usdc.approve(address(buyer), type(uint256).max);
    }

    function _seed(address token) internal {
        PoolKey memory key = buyer.poolKey(token);
        uint256 priceQ96 = (uint256(98e6) << 96) / 1e18;
        bool noteIsZero = token < address(usdc);
        uint160 sqrtPrice = noteIsZero ? uint160(_sqrt(priceQ96 << 96)) : uint160((uint256(1) << 144) / _sqrt(priceQ96));
        manager.initialize(key, sqrtPrice);
        Token(token).mint(address(this), 40e18);
        usdc.mint(address(this), 3_920e6);
        Token(token).approve(address(router), type(uint256).max);
        usdc.approve(address(router), type(uint256).max);
        router.modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: TickMath.minUsableTick(60),
                tickUpper: TickMath.maxUsableTick(60),
                liquidityDelta: 395e12,
                salt: 0
            }),
            ""
        );
    }

    function _sqrt(uint256 x) internal pure returns (uint256 y) {
        if (x == 0) return 0;
        y = x;
        uint256 z = (x + 1) / 2;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
    }

    function test_buySendsTheNotesToTheCallerAndPullsOnlyTheCost() public {
        uint256 before = usdc.balanceOf(agent);
        vm.prank(agent);
        uint256 cost = buyer.buy(address(note), 40e6, 0.3e18);
        assertEq(note.balanceOf(agent), 0.3e18);
        assertEq(usdc.balanceOf(agent), before - cost);
        assertEq(note.balanceOf(address(buyer)), 0);
        assertEq(usdc.balanceOf(address(buyer)), 0);
        assertGt(cost, 29e6);
        assertLt(cost, 31e6);
    }

    function test_refusesAPriceAboveTheLimit() public {
        vm.prank(agent);
        vm.expectRevert();
        buyer.buy(address(note), 29e6, 0.3e18);
        assertEq(note.balanceOf(agent), 0);
    }

    function test_refusesAnUnlistedNote() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(SpearPoolBuyer.UnknownNote.selector, address(unlisted)));
        buyer.buy(address(unlisted), 40e6, 0.3e18);
    }

    function test_refusesZero() public {
        vm.prank(agent);
        vm.expectRevert(SpearPoolBuyer.ZeroAmount.selector);
        buyer.buy(address(note), 40e6, 0);
    }

    function test_onlyThePoolManagerCallsBack() public {
        vm.expectRevert(SpearPoolBuyer.OnlyPoolManager.selector);
        buyer.unlockCallback(abi.encode(attacker, address(note), uint256(1e9), uint256(1e18)));
    }

    function test_aCallerCannotSpendSomeoneElsesAllowance() public {
        uint256 victimBefore = usdc.balanceOf(victim);
        vm.prank(attacker);
        vm.expectRevert();
        buyer.buy(address(note), 40e6, 0.3e18);
        assertEq(usdc.balanceOf(victim), victimBefore);
        assertEq(note.balanceOf(attacker), 0);
    }

    function test_theAllowanceBoundsWhatCanBeSpent() public {
        vm.prank(agent);
        vm.expectRevert();
        buyer.buy(address(note), 1_000e6, 1e18);
    }
}
