// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title PYR Rocket Climb
/// @notice One communal rocket. Anyone can burn PYR to push it higher:
///         1 PYR = 1 metre of altitude, forever upward. A share of every
///         boost is burned to the dead address; the rest accumulates in a
///         chest pool. Chests sit at fixed altitude intervals — the boost
///         that pushes the rocket past a chest wins the whole pool.
///         No admin, no owner, no pause: the rocket answers to no one.
interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract RocketClimb {
    // ── Config (fixed at deploy) ────────────────────────────
    IERC20  public immutable pyr;
    uint256 public immutable burnBps;        // share of each boost burned, in basis points
    uint256 public immutable chestSpacing;   // metres between chests, in wei-metres (1e18 = 1 m)
    uint256 public immutable minBoost;       // minimum boost in PYR wei

    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    // ── Rocket state ────────────────────────────────────────
    uint256 public altitude;          // wei-metres: 1e18 = 1 metre (1 PYR = 1 metre)
    uint256 public nextChestAltitude; // wei-metres of the next chest
    uint256 public chestPool;         // PYR wei waiting in the next chest
    uint256 public totalBurned;       // PYR wei sent to DEAD
    uint256 public boostCount;
    uint256 public chestCount;        // chests opened so far
    address public lastBooster;

    mapping(address => uint256) public contributed; // PYR wei spent per pilot
    mapping(address => uint256) public chestsWon;   // PYR wei won per pilot

    // ── Events ──────────────────────────────────────────────
    event Boosted(address indexed pilot, uint256 amount, uint256 newAltitude, uint256 burned);
    event ChestOpened(address indexed pilot, uint256 chestAltitude, uint256 reward, uint256 newNextChest);
    event ChestSeeded(address indexed donor, uint256 amount);

    constructor(address _pyr, uint256 _burnBps, uint256 _chestSpacing, uint256 _minBoost) {
        require(_pyr != address(0), "zero addr");
        require(_burnBps <= 10000, "bps > 10000");
        require(_chestSpacing > 0 && _minBoost > 0, "zero param");
        pyr = IERC20(_pyr);
        burnBps = _burnBps;
        chestSpacing = _chestSpacing;
        minBoost = _minBoost;
        nextChestAltitude = _chestSpacing;
    }

    // ── The only move: up ───────────────────────────────────
    /// @param amount PYR wei to spend. 1 PYR (1e18) lifts the rocket exactly 1 metre.
    function boost(uint256 amount) external {
        require(amount >= minBoost, "boost too small");
        require(pyr.transferFrom(msg.sender, address(this), amount), "PYR transfer failed");

        uint256 burnAmount = (amount * burnBps) / 10000;
        chestPool += amount - burnAmount;
        totalBurned += burnAmount;

        altitude += amount; // 1 PYR wei = 1 wei-metre
        boostCount += 1;
        lastBooster = msg.sender;
        contributed[msg.sender] += amount;

        emit Boosted(msg.sender, amount, altitude, burnAmount);

        if (burnAmount > 0) {
            require(pyr.transfer(DEAD, burnAmount), "burn failed");
        }

        if (altitude >= nextChestAltitude) {
            uint256 reward = chestPool;
            uint256 chestAt = nextChestAltitude;
            chestPool = 0;
            chestCount += 1;
            // Next chest is the first spacing multiple strictly above current altitude,
            // so one giant boost crossing several chests still opens exactly one.
            nextChestAltitude = ((altitude / chestSpacing) + 1) * chestSpacing;
            chestsWon[msg.sender] += reward;
            emit ChestOpened(msg.sender, chestAt, reward, nextChestAltitude);
            if (reward > 0) {
                require(pyr.transfer(msg.sender, reward), "chest payout failed");
            }
        }
    }

    /// @notice Anyone can drop extra PYR into the next chest (launch promos, sponsors).
    function seedChest(uint256 amount) external {
        require(amount > 0, "zero seed");
        require(pyr.transferFrom(msg.sender, address(this), amount), "PYR transfer failed");
        chestPool += amount;
        emit ChestSeeded(msg.sender, amount);
    }

    // ── One-call state for the frontend ─────────────────────
    function getState() external view returns (
        uint256 _altitude,
        uint256 _nextChestAltitude,
        uint256 _chestPool,
        uint256 _totalBurned,
        uint256 _boostCount,
        uint256 _chestCount,
        address _lastBooster
    ) {
        return (altitude, nextChestAltitude, chestPool, totalBurned, boostCount, chestCount, lastBooster);
    }
}
