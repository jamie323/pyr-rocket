const { expect } = require("chai");
const { ethers } = require("hardhat");

const ONE = 10n ** 18n; // 1 PYR = 1 metre
const BURN_BPS = 8000n; // 80% burn
const SPACING = 100n * ONE; // chest every 100 m
const MIN_BOOST = ONE; // 1 PYR minimum
const DEAD = "0x000000000000000000000000000000000000dEaD";

describe("RocketClimb", () => {
  let pyr, rocket, alice, bob;

  beforeEach(async () => {
    [, alice, bob] = await ethers.getSigners();
    pyr = await ethers.deployContract("MockPYR");
    rocket = await ethers.deployContract("RocketClimb", [
      await pyr.getAddress(), BURN_BPS, SPACING, MIN_BOOST,
    ]);
    for (const u of [alice, bob]) {
      await pyr.mint(u.address, 10_000n * ONE);
      await pyr.connect(u).approve(await rocket.getAddress(), ethers.MaxUint256);
    }
  });

  it("1 PYR moves the rocket exactly 1 metre", async () => {
    await rocket.connect(alice).boost(ONE);
    expect(await rocket.altitude()).to.equal(ONE);
    await rocket.connect(bob).boost(41n * ONE);
    expect(await rocket.altitude()).to.equal(42n * ONE);
  });

  it("splits each boost 80% burn / 20% chest pool", async () => {
    await rocket.connect(alice).boost(10n * ONE);
    expect(await rocket.totalBurned()).to.equal(8n * ONE);
    expect(await rocket.chestPool()).to.equal(2n * ONE);
    expect(await pyr.balanceOf(DEAD)).to.equal(8n * ONE);
    expect(await pyr.balanceOf(await rocket.getAddress())).to.equal(2n * ONE);
  });

  it("rejects boosts below the minimum", async () => {
    await expect(rocket.connect(alice).boost(ONE / 2n)).to.be.revertedWith("boost too small");
  });

  it("pays the whole chest pool to the boost that crosses a chest", async () => {
    await rocket.connect(alice).boost(60n * ONE); // altitude 60, pool 12
    const before = await pyr.balanceOf(bob.address);
    await rocket.connect(bob).boost(50n * ONE); // altitude 110, crosses 100 m chest
    const after = await pyr.balanceOf(bob.address);
    // bob spent 50, won pool of 12 + his own 10 chest share = 22
    expect(after - before).to.equal(-50n * ONE + 22n * ONE);
    expect(await rocket.chestPool()).to.equal(0n);
    expect(await rocket.chestCount()).to.equal(1n);
    expect(await rocket.chestsWon(bob.address)).to.equal(22n * ONE);
    expect(await rocket.nextChestAltitude()).to.equal(200n * ONE);
  });

  it("a giant boost crossing several chests opens exactly one and skips ahead", async () => {
    await rocket.connect(alice).boost(350n * ONE); // crosses 100, 200, 300
    expect(await rocket.chestCount()).to.equal(1n);
    expect(await rocket.chestsWon(alice.address)).to.equal(70n * ONE); // 20% of 350
    expect(await rocket.nextChestAltitude()).to.equal(400n * ONE);
  });

  it("landing exactly on a chest altitude opens it", async () => {
    await rocket.connect(alice).boost(100n * ONE);
    expect(await rocket.chestCount()).to.equal(1n);
    // altitude 100 exactly → next chest must be 200, not 100
    expect(await rocket.nextChestAltitude()).to.equal(200n * ONE);
  });

  it("seedChest fattens the pool and the next crosser takes it", async () => {
    await rocket.connect(alice).seedChest(500n * ONE);
    expect(await rocket.chestPool()).to.equal(500n * ONE);
    const before = await pyr.balanceOf(bob.address);
    await rocket.connect(bob).boost(100n * ONE);
    const after = await pyr.balanceOf(bob.address);
    expect(after - before).to.equal(-100n * ONE + 520n * ONE);
  });

  it("tracks per-pilot contributions and global counters", async () => {
    await rocket.connect(alice).boost(3n * ONE);
    await rocket.connect(alice).boost(4n * ONE);
    await rocket.connect(bob).boost(5n * ONE);
    expect(await rocket.contributed(alice.address)).to.equal(7n * ONE);
    expect(await rocket.contributed(bob.address)).to.equal(5n * ONE);
    expect(await rocket.boostCount()).to.equal(3n);
    expect(await rocket.lastBooster()).to.equal(bob.address);
    const s = await rocket.getState();
    expect(s[0]).to.equal(12n * ONE); // altitude
    expect(s[4]).to.equal(3n); // boostCount
  });

  it("contract balance always equals chestPool (nothing can get stuck)", async () => {
    await rocket.connect(alice).boost(37n * ONE);
    await rocket.connect(bob).boost(88n * ONE); // crosses chest → pool drained
    await rocket.connect(alice).boost(9n * ONE);
    expect(await pyr.balanceOf(await rocket.getAddress())).to.equal(await rocket.chestPool());
  });
});
