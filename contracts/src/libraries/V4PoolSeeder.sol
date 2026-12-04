// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";

interface IPositionManagerLite {
    function initializePool(PoolKey calldata key, uint160 sqrtPriceX96) external payable returns (int24);
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
}

interface IPermit2Lite {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

library V4PoolSeeder {
    address internal constant POSITION_MANAGER = 0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4;
    address internal constant POOL_MANAGER = 0xE03A1074c86CFeDd5C142C4F04F1a1536e203543;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint24 internal constant FEE = 3000;
    int24 internal constant TICK_SPACING = 60;
    uint256 internal constant MINT_POSITION = 0x02;
    uint256 internal constant SETTLE_PAIR = 0x0d;

    struct Seed {
        address note;
        address currency;
        uint256 priceQ96;
        uint256 noteAmount;
        uint256 currencyAmount;
        address owner;
    }

    function poolKey(address note, address currency) internal pure returns (PoolKey memory key) {
        (address token0, address token1) = note < currency ? (note, currency) : (currency, note);
        key = PoolKey(Currency.wrap(token0), Currency.wrap(token1), FEE, TICK_SPACING, IHooks(address(0)));
    }

    function sqrtPriceX96(address note, address currency, uint256 priceQ96) internal pure returns (uint160) {
        if (note < currency) return uint160(FixedPointMathLib.sqrt(priceQ96 << 96));
        return uint160((uint256(1) << 144) / FixedPointMathLib.sqrt(priceQ96));
    }

    function seed(Seed memory s) internal returns (PoolKey memory key, uint256 tokenId, uint128 liquidity) {
        key = poolKey(s.note, s.currency);
        uint160 sqrtPrice = sqrtPriceX96(s.note, s.currency, s.priceQ96);
        IPositionManagerLite(POSITION_MANAGER).initializePool(key, sqrtPrice);

        (uint256 amount0, uint256 amount1) =
            s.note < s.currency ? (s.noteAmount, s.currencyAmount) : (s.currencyAmount, s.noteAmount);
        int24 tickLower = TickMath.minUsableTick(TICK_SPACING);
        int24 tickUpper = TickMath.maxUsableTick(TICK_SPACING);
        liquidity = LiquidityAmounts.getLiquidityForAmounts(
            sqrtPrice, TickMath.getSqrtPriceAtTick(tickLower), TickMath.getSqrtPriceAtTick(tickUpper), amount0, amount1
        );

        _approve(s.note);
        _approve(s.currency);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            key, tickLower, tickUpper, uint256(liquidity), uint128(amount0), uint128(amount1), s.owner, bytes("")
        );
        params[1] = abi.encode(key.currency0, key.currency1);
        tokenId = IPositionManagerLite(POSITION_MANAGER).nextTokenId();
        IPositionManagerLite(POSITION_MANAGER)
            .modifyLiquidities(
                abi.encode(abi.encodePacked(uint8(MINT_POSITION), uint8(SETTLE_PAIR)), params), block.timestamp + 600
            );
    }

    function _approve(address token) private {
        IERC20(token).approve(PERMIT2, type(uint256).max);
        IPermit2Lite(PERMIT2).approve(token, POSITION_MANAGER, type(uint160).max, type(uint48).max);
    }
}
