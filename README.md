# Letter of Recommendation (LoR) DApp

A decentralized application (DApp) built with **Solidity**, **Hardhat**, **Sepolia Testnet**, **React**, **Bootstrap 5**, and **ethers.js v6** for managing student records, Letter of Recommendation requests, and authorized faculty approvals on Ethereum.

---

## Features

### Smart Contract ([contracts/LetterOfRecommendation.sol](./contracts/LetterOfRecommendation.sol))
- `addStudent(string name, string course, string email)` — Register a student and assign a sequential Student ID.
- `requestRecommendation(uint256 studentId)` — Submit an LoR request for a registered student.
- `approveRecommendation(uint256 studentId)` — Approve a pending request (restricted to authorized approvers).
- `approveRecommendationWithIPFS(uint256 studentId, string lorIpfsHash)` — *(Bonus)* Approve an LoR request and attach an IPFS document URI (`ipfs://...`).
- `getStudent(uint256 studentId)` — Return full student and LoR status details.
- `authorizeApprover(address approver)` & `deauthorizeApprover(address approver)` — Owner-only management of authorized faculty/approvers.
- Helper view methods: `getAllStudents()`, `getStudentCount()`, `getRecommendationStatus(uint256)`, `isApprover(address)`.

### React Frontend (`frontend/`)
- Live Demo: https://lo-r-dapps.vercel.app/ · Repository: https://github.com/nknitishsingh94/LoR-Dapps
- MetaMask wallet connection (`ethers.js` v6) with EIP-6963 provider detection, account switching, and mobile deep-link support.
- **Overview & Lookup**: Add students, search any student by ID, view all registered students, and perform quick Request/Approve actions.
- **Role-Based Login Views** *(Bonus)*:
  - **Wallet Signature Login (`personal_sign`)**: Sign in with MetaMask as **Student**, **Faculty (Authorized Approver)**, or **Owner**.
  - **Student Portal**: Register new students, submit LoR requests by ID, and track records registered from your wallet.
  - **Faculty / Approver Portal**: Review the pending queue, approve requests, and upload/attach LoR text files to **IPFS via Pinata** (with inline text preview) *(Bonus)*.
  - **Owner Admin Panel**: Authorize/deauthorize approver addresses, check approver permissions, and view active approvers.

---

## Project Structure

```text
LOR Dapp/
├── contracts/
│   └── LetterOfRecommendation.sol   # Solidity smart contract
├── scripts/
│   ├── deploy.js                    # Deploys contract & exports ABI/address to frontend
│   └── verify.js                    # Verifies deployed contract on Etherscan
├── test/
│   └── LetterOfRecommendation.test.js # Hardhat unit tests
├── frontend/
│   ├── src/
│   │   ├── contracts/
│   │   │   └── LetterOfRecommendation.json
│   │   ├── utils/
│   │   │   └── ipfs.js              # Optional Pinata IPFS upload helper
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── styles.css
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── screenshots/                     # Place Sepolia Etherscan & UI screenshots here
├── hardhat.config.js
├── .env.example
└── README.md
```

---

## 1. Install Dependencies & Run Tests

From the project root:

```bash
npm install
npx hardhat compile
npx hardhat test
```

---

## 2. Local Hardhat Deployment (Optional Quick Test)

1. Start a local Hardhat node in terminal 1:
   ```bash
   npm run node
   ```
2. Deploy to localhost in terminal 2:
   ```bash
   npm run deploy:local
   ```
   This automatically saves the deployment address to `deployments.json` and updates `frontend/src/contracts/LetterOfRecommendation.json`.
3. Import one of the test private keys printed by `hardhat node` into MetaMask and connect MetaMask to `http://127.0.0.1:8545` (Chain ID `31337`).

---

## 3. Deploy to Sepolia Testnet

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in `.env`:
   - `SEPOLIA_RPC_URL`: Your Alchemy or Infura Sepolia HTTPS endpoint.
   - `PRIVATE_KEY`: Private key of a Sepolia wallet funded with test ETH.
   - `ETHERSCAN_API_KEY`: *(Optional)* Etherscan API key for contract verification.
3. Deploy to Sepolia:
   ```bash
   npm run deploy:sepolia
   ```
   The script prints the deployed contract address and Etherscan URL, saves it to `deployments.json`, and updates `frontend/src/contracts/LetterOfRecommendation.json`.
4. *(Bonus)* Verify the contract on Sepolia Etherscan:
   ```bash
   npm run verify:sepolia
   ```

---

## 4. Start the React Frontend

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`), click **Connect MetaMask**, switch to **Sepolia** (or paste your deployed contract address into the Contract Address bar if needed), and interact with the DApp.

*(Optional)* To enable direct IPFS uploads in the Faculty Portal, create `frontend/.env` from `frontend/.env.example` and set `VITE_PINATA_JWT`, or paste a Pinata JWT directly in the UI.

---

## Submission Checklist

- [ ] Contract deployed on Sepolia and address recorded in `deployments.json`
- [ ] Screenshots saved in `screenshots/`:
  - Sepolia Etherscan page showing the deployed contract
  - Working frontend showing **Add Student**, **Request/Approve Recommendation**, and **View Student Details**
- [ ] Complete project pushed to GitHub
- [ ] Main commit or Pull Request named: `<YourName> - LoR DApp`
