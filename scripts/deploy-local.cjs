// Local dev deploy: MockPYR + RocketClimb on a running `hardhat node`,
// then simulate a handful of pilots boosting so the site has live state.
const { ethers } = require("hardhat");

async function main() {
  const signers = await ethers.getSigners();
  const pyr = await ethers.deployContract("MockPYR");
  const rocket = await ethers.deployContract("RocketClimb", [
    await pyr.getAddress(),
    8000n,                       // 80% burn
    ethers.parseEther("100"),    // chest every 100 m
    ethers.parseEther("1"),      // min boost 1 PYR
  ]);

  const pilots = signers.slice(1, 5);
  for (const p of pilots) {
    await pyr.mint(p.address, ethers.parseEther("10000"));
    await pyr.connect(p).approve(await rocket.getAddress(), ethers.MaxUint256);
  }

  // A little launch history: 4 pilots, one chest crossing at 100 m
  await rocket.connect(pilots[0]).boost(ethers.parseEther("25"));
  await rocket.connect(pilots[1]).boost(ethers.parseEther("40"));
  await rocket.connect(pilots[2]).boost(ethers.parseEther("18"));
  await rocket.connect(pilots[3]).boost(ethers.parseEther("30")); // crosses 100 m → wins chest
  await rocket.connect(pilots[0]).boost(ethers.parseEther("7"));

  console.log("MockPYR:    ", await pyr.getAddress());
  console.log("RocketClimb:", await rocket.getAddress());
  console.log("Altitude:   ", ethers.formatEther(await rocket.altitude()), "m");
  console.log("Chest pool: ", ethers.formatEther(await rocket.chestPool()), "PYR");
  console.log("Burned:     ", ethers.formatEther(await rocket.totalBurned()), "PYR");
}

main().catch((e) => { console.error(e); process.exit(1); });
