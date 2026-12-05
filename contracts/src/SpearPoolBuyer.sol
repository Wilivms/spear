// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";

contract SpearPoolBuyer is IUnlockCallback {
    using SafeERC20 for IERC20;

    uint24 public constant FEE = 3000;
    int24 public constant TICK_SPACING = 60;

    IPoolManager public immutable poolManager;
    IERC20 public immutable usdc;
    mapping(address note => bool) public listed;

    error UnknownNote(address note);
    error OnlyPoolManager();
    error TooExpensive(uint256 cost, uint256 maxUsdcIn);
    error ZeroAmount();

    event Bought(address indexed buyer, address indexed note, uint256 notes, uint256 usdcPaid);

    constructor(IPoolManager poolManager_, IERC20 usdc_, address[] memory notes) {
        poolManager = poolManager_;
        usdc = usdc_;
        for (uint256 i; i < notes.length; ++i) {
            listed[notes[i]] = true;
        }
    }

    function poolKey(address note) public view returns (PoolKey memory key) {
        address currency = address(usdc);
        (address token0, address token1) = note < currency ? (note, currency) : (currency, note);
        key = PoolKey(Currency.wrap(token0), Currency.wrap(token1), FEE, TICK_SPACING, IHooks(address(0)));
    }

    function buy(address note, uint256 maxUsdcIn, uint256 notesOut) external returns (uint256 cost) {
        if (!listed[note]) revert UnknownNote(note);
        if (notesOut == 0) revert ZeroAmount();
        cost = abi.decode(poolManager.unlock(abi.encode(msg.sender, note, maxUsdcIn, notesOut)), (uint256));
        emit Bought(msg.sender, note, notesOut, cost);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        (address buyer, address note, uint256 maxUsdcIn, uint256 notesOut) =
            abi.decode(data, (address, address, uint256, uint256));
        bool usdcIsZero = address(usdc) < note;
        BalanceDelta delta = poolManager.swap(
            poolKey(note),
            SwapParams({
                zeroForOne: usdcIsZero,
                amountSpecified: int256(notesOut),
                sqrtPriceLimitX96: usdcIsZero ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        int128 usdcDelta = usdcIsZero ? delta.amount0() : delta.amount1();
        int128 noteDelta = usdcIsZero ? delta.amount1() : delta.amount0();
        uint256 cost = uint256(uint128(-usdcDelta));
        if (cost > maxUsdcIn) revert TooExpensive(cost, maxUsdcIn);
        poolManager.sync(Currency.wrap(address(usdc)));
        usdc.safeTransferFrom(buyer, address(poolManager), cost);
        poolManager.settle();
        poolManager.take(Currency.wrap(note), buyer, uint256(uint128(noteDelta)));
        return abi.encode(cost);
    }
}
