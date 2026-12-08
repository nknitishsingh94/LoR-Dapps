const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const deploymentsPath = path.join(__dirname, "..", "deployments.json");
  if (!fs.existsSync(deploymentsPath)) {
    throw new Error("deployments.json not found. Deploy the contract first.");
  }

  const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
  const info = deployments[hre.network.name];
  if (!info || !info.contractAddress) {
    throw new Error(`No deployed address found for network "${hre.network.name}".`);
  }

  console.log(`Verifying ${info.contractAddress} on ${hre.network.name}...`);
  await hre.run("verify:verify", {
    address: info.contractAddress,
    constructorArguments: [],
  });
  console.log("Verification complete!");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
