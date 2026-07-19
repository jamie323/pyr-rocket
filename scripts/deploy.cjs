// Deploy RocketClimb to Elysium mainnet.
// Required env (.env):
//   DEPLOYER_KEY=0x...
// Optional env:
//   TOKEN_ADDRESS   (default: PYR on Elysium)
//   BURN_BPS        (default: 8000  → 80% burned, 20% to chests)
//   CHEST_SPACING_M (default: 100   → a chest every 100 metres)
//   MIN_BOOST_PYR   (default: 1)
const { ethers } = require("hardhat");

async function main() {
  const token = process.env.TOKEN_ADDRESS || "0xa801b1A7846156d4C81bD188F96bfcb621517611";
  const burnBps = BigInt(process.env.BURN_BPS || "8000");
  const spacing = ethers.parseEther(process.env.CHEST_SPACING_M || "100");
  const minBoost = ethers.parseEther(process.env.MIN_BOOST_PYR || "1");

  const [deployer] = await ethers.getSigners();
  console.log("Deployer:", deployer.address);
  console.log("Params:", { token, burnBps: burnBps.toString(), spacingM: ethers.formatEther(spacing), minBoostPyr: ethers.formatEther(minBoost) });

  const rocket = await ethers.deployContract("RocketClimb", [token, burnBps, spacing, minBoost]);
  await rocket.waitForDeployment();
  const addr = await rocket.getAddress();
  console.log("\nRocketClimb deployed:", addr);
  console.log("→ paste this into ROCKET_ADDRESS in site/rocket-client.js");
}

main().catch((e) => { console.error(e); process.exit(1); });
