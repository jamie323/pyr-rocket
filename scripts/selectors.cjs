// Print the 4-byte selectors and event topics the frontend hardcodes.
const { ethers } = require("ethers");

const fns = [
  "boost(uint256)",
  "seedChest(uint256)",
  "getState()",
  "contributed(address)",
  "chestsWon(address)",
  "approve(address,uint256)",
  "balanceOf(address)",
  "allowance(address,address)",
];
for (const f of fns) console.log(ethers.id(f).slice(0, 10), f);

const events = [
  "Boosted(address,uint256,uint256,uint256)",
  "ChestOpened(address,uint256,uint256,uint256)",
  "ChestSeeded(address,uint256)",
];
for (const e of events) console.log(ethers.id(e), e);
