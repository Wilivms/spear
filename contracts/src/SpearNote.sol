// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPayoff} from "./interfaces/IPayoff.sol";
import {IFixingOracle} from "./interfaces/IFixingOracle.sol";

contract SpearNote is ERC20 {
    using SafeERC20 for IERC20;

    struct Terms {
        address issuer;
        IERC20 usdc;
        IPayoff payoff;
        IFixingOracle oracle;
        bytes32 termsHash;
        string termsURI;
        uint8 riskClass;
        uint64[] observationDates;
        uint64 issueDate;
        bool anchoredAtIssue;
        uint256 supply;
    }

    uint64 public constant MAX_ISSUE_LEAD = 1 days;

    address public immutable issuer;
    IERC20 public immutable usdc;
    IPayoff public immutable payoff;
    IFixingOracle public immutable oracle;
    bytes32 public immutable termsHash;
    uint8 public immutable riskClass;
    string public termsURI;
    bool public immutable anchoredAtIssue;

    uint64[] private _observationDates;
    uint64 public issueDate;
    bool public issueConfirmed;
    bool public settled;
    uint256 public fullPayoffPerNote;
    uint256 public redemptionPerNote;

    event Funded(address indexed from, uint256 amount);
    event Settled(uint256 fullPayoffPerNote, uint256 redemptionPerNote);
    event Redeemed(address indexed holder, uint256 notes, uint256 usdcAmount);
    event IssueConfirmed(uint64 issueDate, uint64[] observationDates);

    error InvalidSchedule();
    error NotIssuer();
    error NotMatured(uint64 maturity);
    error AlreadySettled();
    error NotSettled();
    error ScheduleFixed();
    error InvalidIssueDate();
    error IssueNotConfirmed();

    constructor(string memory name_, string memory symbol_, Terms memory terms) ERC20(name_, symbol_) {
        uint64[] memory dates = terms.observationDates;
        if (dates.length == 0 || dates[0] <= terms.issueDate) revert InvalidSchedule();
        for (uint256 i = 1; i < dates.length; ++i) {
            if (dates[i] <= dates[i - 1]) revert InvalidSchedule();
        }
        issuer = terms.issuer;
        usdc = terms.usdc;
        payoff = terms.payoff;
        oracle = terms.oracle;
        termsHash = terms.termsHash;
        termsURI = terms.termsURI;
        riskClass = terms.riskClass;
        _observationDates = dates;
        issueDate = terms.issueDate;
        anchoredAtIssue = terms.anchoredAtIssue;
        issueConfirmed = !terms.anchoredAtIssue;
        _mint(terms.issuer, terms.supply);
    }

    function observationDates() external view returns (uint64[] memory) {
        return _observationDates;
    }

    function confirmIssue(uint64 date) external {
        if (msg.sender != issuer) revert NotIssuer();
        if (issueConfirmed) revert ScheduleFixed();
        if (date < block.timestamp || date > block.timestamp + MAX_ISSUE_LEAD) revert InvalidIssueDate();
        uint64 provisional = issueDate;
        for (uint256 i; i < _observationDates.length; ++i) {
            _observationDates[i] = _observationDates[i] - provisional + date;
        }
        issueDate = date;
        issueConfirmed = true;
        emit IssueConfirmed(date, _observationDates);
    }

    function maturity() public view returns (uint64) {
        return _observationDates[_observationDates.length - 1];
    }

    function escrow() external view returns (uint256) {
        return usdc.balanceOf(address(this));
    }

    function fund(uint256 amount) external {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, amount);
    }

    function settle() external {
        if (settled) revert AlreadySettled();
        if (!issueConfirmed) revert IssueNotConfirmed();
        if (block.timestamp < maturity()) revert NotMatured(maturity());
        uint256 full = payoff.payoffPerNote(oracle.fixingsAt(_observationDates));
        uint256 supply = totalSupply();
        uint256 covered = supply == 0 ? full : usdc.balanceOf(address(this)) * 1e18 / supply;
        settled = true;
        fullPayoffPerNote = full;
        redemptionPerNote = full < covered ? full : covered;
        emit Settled(full, redemptionPerNote);
    }

    function redeem(uint256 notes) external returns (uint256 amount) {
        if (!settled) revert NotSettled();
        _burn(msg.sender, notes);
        amount = notes * redemptionPerNote / 1e18;
        usdc.safeTransfer(msg.sender, amount);
        emit Redeemed(msg.sender, notes, amount);
    }

    function withdrawExcess() external returns (uint256 excess) {
        if (msg.sender != issuer) revert NotIssuer();
        if (!settled) revert NotSettled();
        uint256 owed = (totalSupply() * redemptionPerNote + 1e18 - 1) / 1e18;
        uint256 balance = usdc.balanceOf(address(this));
        excess = balance > owed ? balance - owed : 0;
        usdc.safeTransfer(issuer, excess);
    }
}
