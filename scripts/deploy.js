const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const network = await hre.ethers.provider.getNetwork();

  console.log("Deploying LetterOfRecommendation...");
  console.log("Network:", hre.network.name, `(chainId: ${network.chainId})`);
  console.log("Deployer:", deployer.address);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("Deployer balance:", hre.ethers.formatEther(balance), "ETH");

  const LoRFactory = await hre.ethers.getContractFactory("LetterOfRecommendation");
  const lor = await LoRFactory.deploy();
  await lor.waitForDeployment();

  const contractAddress = await lor.getAddress();
  const deployTx = lor.deploymentTransaction();

  console.log("\n==========================================");
  console.log("LetterOfRecommendation deployed to:", contractAddress);
  if (deployTx) {
    console.log("Deployment tx hash:", deployTx.hash);
  }
  console.log("==========================================\n");

  // Save deployment record at project root
  const deploymentsPath = path.join(__dirname, "..", "deployments.json");
  let existingDeployments = {};
  if (fs.existsSync(deploymentsPath)) {
    try {
      existingDeployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
    } catch {
      existingDeployments = {};
    }
  }

  existingDeployments[hre.network.name] = {
    contractAddress,
    chainId: Number(network.chainId),
    deployer: deployer.address,
    txHash: deployTx ? deployTx.hash : null,
    deployedAt: new Date().toISOString(),
  };

  fs.writeFileSync(deploymentsPath, JSON.stringify(existingDeployments, null, 2));
  console.log("Saved deployment info to deployments.json");

  // Export ABI + address for the React frontend
  const artifact = await hre.artifacts.readArtifact("LetterOfRecommendation");
  const frontendConfigDir = path.join(__dirname, "..", "frontend", "src", "contracts");
  fs.mkdirSync(frontendConfigDir, { recursive: true });

  const frontendArtifactPath = path.join(frontendConfigDir, "LetterOfRecommendation.json");
  fs.writeFileSync(
    frontendArtifactPath,
    JSON.stringify(
      {
        contractName: "LetterOfRecommendation",
        abi: artifact.abi,
        networks: {
          ...existingDeployments,
        },
        defaultAddress: contractAddress,
        defaultChainId: Number(network.chainId),
      },
      null,
      2
    )
  );
  console.log("Updated frontend contract config at frontend/src/contracts/LetterOfRecommendation.json");

  if (hre.network.name === "sepolia") {
    console.log(`\nEtherscan URL: https://sepolia.etherscan.io/address/${contractAddress}`);
    console.log("To verify on Etherscan (after ~30s for indexing), run:");
    console.log(`npx hardhat verify --network sepolia ${contractAddress}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
