import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ethers } from "ethers";
import contractArtifact from "./contracts/LetterOfRecommendation.json";
import {
  encodeLoRTextDataUri,
  fetchLoRTextContent,
  resolveIpfsUrl,
  uploadLoRToPinata,
} from "./utils/ipfs";

const SEPOLIA_CHAIN_ID = 11155111;
const LOCALHOST_CHAIN_ID = 31337;

function LoRCrestLogo({ size = 36 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <polygon points="20,2 37,11 33,29 20,38 7,29 3,11" fill="#F6851B" />
      <polygon points="20,2 37,11 20,19" fill="#FF5C16" />
      <polygon points="20,2 3,11 20,19" fill="#E2761B" />
      <polygon points="3,11 20,19 7,29" fill="#CD6116" />
      <polygon points="37,11 20,19 33,29" fill="#F6851B" />
      <polygon points="20,19 33,29 20,38 7,29" fill="#121314" />
      <polygon points="20,22 25,27 20,33 15,27" fill="#FFFFFF" />
    </svg>
  );
}

function formatAddress(addr) {
  if (!addr || addr === ethers.ZeroAddress) return "—";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function formatTimestamp(ts) {
  const num = Number(ts);
  if (!num) return "—";
  return new Date(num * 1000).toLocaleString();
}

function getStatusBadge(requested, approved) {
  if (approved) {
    return (
      <span className="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-1">
        Approved
      </span>
    );
  }
  if (requested) {
    return (
      <span className="badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-3 py-1">
        Pending Approval
      </span>
    );
  }
  return (
    <span className="badge rounded-pill bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle px-3 py-1">
      Not Requested
    </span>
  );
}

function extractErrorMessage(err) {
  if (!err) return "Transaction failed.";
  if (err.code === 4001 || err.code === "ACTION_REJECTED") {
    return "Transaction rejected in MetaMask.";
  }
  if (err.code === -32002) {
    return "MetaMask already has a pending connection prompt. Click the MetaMask extension icon in your browser toolbar to approve it.";
  }
  if (err.reason) return err.reason;
  if (err.shortMessage) return err.shortMessage;
  if (err.info?.error?.message) return err.info.error.message;
  return err.message || "Unexpected error occurred.";
}

function getInjectedMetaMask(eip6963Provider = null) {
  if (eip6963Provider) return eip6963Provider;
  if (typeof window === "undefined" || !window.ethereum) return null;
  if (Array.isArray(window.ethereum.providers) && window.ethereum.providers.length > 0) {
    const mm = window.ethereum.providers.find((p) => p.isMetaMask);
    if (mm) return mm;
  }
  return window.ethereum;
}

function resolveDefaultAddress(chainId) {
  const stored = localStorage.getItem("lor_contract_address");
  if (stored && ethers.isAddress(stored)) return stored;

  const envAddr = import.meta.env.VITE_CONTRACT_ADDRESS;
  if (envAddr && ethers.isAddress(envAddr)) return envAddr;

  const networks = contractArtifact.networks || {};
  if (chainId) {
    const match = Object.values(networks).find(
      (n) => Number(n.chainId) === Number(chainId) && ethers.isAddress(n.contractAddress)
    );
    if (match) return match.contractAddress;
  }

  if (contractArtifact.defaultAddress && ethers.isAddress(contractArtifact.defaultAddress)) {
    return contractArtifact.defaultAddress;
  }
  return "";
}

export default function App() {
  // Top-level view: "landing" | "app"
  const [viewMode, setViewMode] = useState("landing");
  const [activeTab, setActiveTab] = useState("dashboard");

  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState(null);
  const [networkName, setNetworkName] = useState("");
  const [contractAddress, setContractAddress] = useState(() => resolveDefaultAddress(null));
  const [addressInput, setAddressInput] = useState(() => resolveDefaultAddress(null));
  const [showContractEditor, setShowContractEditor] = useState(false);
  const [showTestGuide, setShowTestGuide] = useState(false);
  const [showNetworkMenu, setShowNetworkMenu] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [eip6963MetaMask, setEip6963MetaMask] = useState(null);
  const [contractDeployed, setContractDeployed] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const [ownerAddress, setOwnerAddress] = useState("");
  const [isApprover, setIsApprover] = useState(false);

  const [students, setStudents] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [approvers, setApprovers] = useState([]);

  // Directory filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Forms
  const [addForm, setAddForm] = useState({ name: "", course: "", email: "" });
  const [requestStudentId, setRequestStudentId] = useState("");
  const [approveStudentId, setApproveStudentId] = useState("");
  const [lorIpfsCid, setLorIpfsCid] = useState("");
  const [lorText, setLorText] = useState("");
  const [lorFile, setLorFile] = useState(null);
  const [pinataJwt, setPinataJwt] = useState("");

  const [lookupId, setLookupId] = useState("");
  const [approverInput, setApproverInput] = useState("");
  const [checkApproverAddr, setCheckApproverAddr] = useState("");
  const [checkApproverResult, setCheckApproverResult] = useState(null);

  // Feedback & Bonus State (Role Login + Inline LoR Text Viewer)
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [uploadingIpfs, setUploadingIpfs] = useState(false);
  const [alert, setAlert] = useState(null);
  const [authSession, setAuthSession] = useState(null);
  const [lorPreview, setLorPreview] = useState({ studentId: null, text: "", error: "" });
  const [loadingLorPreview, setLoadingLorPreview] = useState(false);

  const isOwner = useMemo(
    () => Boolean(account && ownerAddress && account.toLowerCase() === ownerAddress.toLowerCase()),
    [account, ownerAddress]
  );

  const isSepolia = Number(chainId) === SEPOLIA_CHAIN_ID;

  const isLocalHostOrigin =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  const getReadOnlyRpcUrl = useCallback(() => {
    if (import.meta.env.VITE_RPC_URL) return import.meta.env.VITE_RPC_URL;
    if (!isLocalHostOrigin) {
      return "https://ethereum-sepolia-rpc.publicnode.com";
    }
    const targetChain = Number(chainId || contractArtifact.defaultChainId || LOCALHOST_CHAIN_ID);
    return targetChain === SEPOLIA_CHAIN_ID
      ? "https://ethereum-sepolia-rpc.publicnode.com"
      : "http://127.0.0.1:8545";
  }, [chainId, isLocalHostOrigin]);

  const getProviderAndSigner = useCallback(
    async (requireSigner = false) => {
      const injected = getInjectedMetaMask(eip6963MetaMask);
      if (!injected) {
        if (requireSigner) {
          throw new Error("MetaMask is not installed. Please install the MetaMask extension.");
        }
        const provider = new ethers.JsonRpcProvider(getReadOnlyRpcUrl());
        return { provider, signer: null };
      }
      const provider = new ethers.BrowserProvider(injected);
      if (!requireSigner) {
        return { provider, signer: null };
      }
      const signer = await provider.getSigner();
      return { provider, signer };
    },
    [getReadOnlyRpcUrl, eip6963MetaMask]
  );

  const getContract = useCallback(
    async (withSigner = false) => {
      if (!ethers.isAddress(contractAddress)) {
        throw new Error("Please enter a valid deployed contract address first.");
      }
      const { provider, signer } = await getProviderAndSigner(withSigner);
      const code = await provider.getCode(contractAddress);
      if (code === "0x") {
        setContractDeployed(false);
        throw new Error(
          `No contract found at ${contractAddress} on this network (Chain ID ${chainId ?? "unknown"}).`
        );
      }
      setContractDeployed(true);
      return new ethers.Contract(
        contractAddress,
        contractArtifact.abi,
        withSigner ? signer : provider
      );
    },
    [contractAddress, chainId, getProviderAndSigner]
  );

  const loadContractData = useCallback(async () => {
    if (!ethers.isAddress(contractAddress)) {
      setContractDeployed(false);
      return;
    }

    try {
      const contract = await getContract(false);
      const [ownerAddr, allStudents] = await Promise.all([
        contract.owner(),
        contract.getAllStudents(),
      ]);

      setOwnerAddress(ownerAddr);

      const formattedStudents = allStudents.map((s) => ({
        id: Number(s.id),
        name: s.name,
        course: s.course,
        email: s.email,
        studentAddress: s.studentAddress,
        recommendationRequested: s.recommendationRequested,
        recommendationApproved: s.recommendationApproved,
        approvedBy: s.approvedBy,
        requestedAt: s.requestedAt,
        approvedAt: s.approvedAt,
        lorIpfsHash: s.lorIpfsHash,
      }));
      setStudents(formattedStudents);

      if (account) {
        const approverStatus = await contract.isApprover(account);
        setIsApprover(Boolean(approverStatus));
      } else {
        setIsApprover(false);
      }

      try {
        const authEvents = await contract.queryFilter(contract.filters.ApproverAuthorized());
        const deauthEvents = await contract.queryFilter(contract.filters.ApproverDeauthorized());
        const combined = [
          ...authEvents.map((e) => ({
            type: "auth",
            addr: e.args.approver,
            block: e.blockNumber,
            index: e.index,
          })),
          ...deauthEvents.map((e) => ({
            type: "deauth",
            addr: e.args.approver,
            block: e.blockNumber,
            index: e.index,
          })),
        ].sort((a, b) => (a.block !== b.block ? a.block - b.block : a.index - b.index));

        const activeSet = new Set();
        for (const ev of combined) {
          if (ev.type === "auth") activeSet.add(ev.addr);
          else activeSet.delete(ev.addr);
        }
        setApprovers(Array.from(activeSet));
      } catch {
        // Ignore event filter errors on strict RPC nodes
      }
    } catch (err) {
      setContractDeployed(false);
      console.warn("Unable to load contract data:", err.message);
    }
  }, [account, contractAddress, getContract]);

  const syncWalletState = useCallback(async () => {
    const injected = getInjectedMetaMask(eip6963MetaMask);
    if (!injected) {
      const fallbackChainId = isLocalHostOrigin
        ? Number(contractArtifact.defaultChainId || LOCALHOST_CHAIN_ID)
        : SEPOLIA_CHAIN_ID;
      setChainId(fallbackChainId);
      setNetworkName(
        fallbackChainId === SEPOLIA_CHAIN_ID
          ? "Sepolia (Read-only)"
          : fallbackChainId === LOCALHOST_CHAIN_ID
          ? "Hardhat Local (Read-only)"
          : `Chain ${fallbackChainId}`
      );
      return;
    }
    try {
      const [accounts, chainHex] = await Promise.all([
        injected.request({ method: "eth_accounts" }),
        injected.request({ method: "eth_chainId" }),
      ]);
      const currentChainId =
        typeof chainHex === "string" ? parseInt(chainHex, 16) : Number(chainHex);

      setChainId(currentChainId);
      setNetworkName(
        currentChainId === SEPOLIA_CHAIN_ID
          ? "Sepolia Testnet"
          : currentChainId === LOCALHOST_CHAIN_ID
          ? "Hardhat Localhost"
          : `Chain ${currentChainId}`
      );

      setAccount(Array.isArray(accounts) && accounts[0] ? accounts[0] : "");

      const resolved = resolveDefaultAddress(currentChainId);
      if (resolved) {
        setContractAddress(resolved);
        setAddressInput(resolved);
      }
    } catch (err) {
      console.error("Wallet sync error:", err);
    }
  }, [eip6963MetaMask]);

  useEffect(() => {
    const onAnnounce = (event) => {
      const info = event.detail?.info;
      const provider = event.detail?.provider;
      if (provider && (info?.rdns === "io.metamask" || info?.name?.toLowerCase().includes("metamask"))) {
        setEip6963MetaMask(provider);
      }
    };
    const onEthereumInitialized = () => {
      syncWalletState();
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.addEventListener("ethereum#initialized", onEthereumInitialized);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      window.removeEventListener("ethereum#initialized", onEthereumInitialized);
    };
  }, [syncWalletState]);

  useEffect(() => {
    syncWalletState();
    const injected = getInjectedMetaMask(eip6963MetaMask);
    if (!injected || typeof injected.on !== "function") return;

    const handleAccountsChanged = (accounts) => {
      setAccount(Array.isArray(accounts) && accounts[0] ? accounts[0] : "");
      setAuthSession(null);
      setAlert(null);
    };
    const handleChainChanged = () => {
      syncWalletState();
    };

    injected.on("accountsChanged", handleAccountsChanged);
    injected.on("chainChanged", handleChainChanged);
    return () => {
      injected.removeListener?.("accountsChanged", handleAccountsChanged);
      injected.removeListener?.("chainChanged", handleChainChanged);
    };
  }, [syncWalletState, eip6963MetaMask]);

  useEffect(() => {
    loadContractData();
  }, [loadContractData, account, chainId, contractAddress]);

  const openWorkspaceTab = (tab) => {
    setActiveTab(tab);
    setViewMode("app");
    setShowMobileMenu(false);
    setShowNetworkMenu(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const copyContractAddress = async () => {
    if (!contractAddress) return;
    try {
      await navigator.clipboard.writeText(contractAddress);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const connectWallet = async () => {
    setConnecting(true);
    setAlert(null);
    try {
      window.dispatchEvent(new Event("eip6963:requestProvider"));
      const injected = getInjectedMetaMask(eip6963MetaMask);
      if (!injected) {
        setAlert({
          type: "warning",
          text: "MetaMask was not detected in this browser. On desktop, install/enable the MetaMask Chrome extension (not in Incognito). On mobile, tap 'Open in MetaMask App' below.",
          showMetaMaskLinks: true,
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      let accounts = await injected.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts) || accounts.length === 0) {
        await injected.request({
          method: "wallet_requestPermissions",
          params: [{ eth_accounts: {} }],
        });
        accounts = await injected.request({ method: "eth_accounts" });
      }

      const connected = Array.isArray(accounts) && accounts[0] ? accounts[0] : "";
      if (!connected) {
        setAlert({
          type: "warning",
          text: "No MetaMask account was selected. Please unlock MetaMask and select an account.",
        });
        return;
      }

      setAccount(connected);
      await syncWalletState();
      setAlert({ type: "success", text: `MetaMask connected: ${formatAddress(connected)}` });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setConnecting(false);
    }
  };

  const switchAccount = async () => {
    const injected = getInjectedMetaMask(eip6963MetaMask);
    if (!injected) return;
    try {
      await injected.request({
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }],
      });
      await syncWalletState();
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    }
  };

  const switchToLocalhost = async () => {
    const injected = getInjectedMetaMask(eip6963MetaMask);
    if (!injected) {
      setAlert({
        type: "danger",
        text: "MetaMask extension not detected. Install or unlock MetaMask first.",
      });
      return;
    }
    try {
      await injected.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x7a69" }],
      });
      await syncWalletState();
    } catch (err) {
      if (err.code === 4902) {
        try {
          await injected.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: "0x7a69",
                chainName: "Hardhat Localhost",
                nativeCurrency: { name: "HardhatETH", symbol: "ETH", decimals: 18 },
                rpcUrls: ["http://127.0.0.1:8545"],
              },
            ],
          });
          await syncWalletState();
        } catch (addErr) {
          setAlert({ type: "danger", text: extractErrorMessage(addErr) });
        }
      } else {
        setAlert({ type: "danger", text: extractErrorMessage(err) });
      }
    }
  };

  const switchToSepolia = async () => {
    const injected = getInjectedMetaMask(eip6963MetaMask);
    if (!injected) {
      setAlert({
        type: "danger",
        text: "MetaMask extension not detected. Install or unlock MetaMask first.",
      });
      return;
    }
    try {
      await injected.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0xaa36a7" }],
      });
      await syncWalletState();
    } catch (err) {
      if (err.code === 4902) {
        try {
          await injected.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: "0xaa36a7",
                chainName: "Sepolia Testnet",
                nativeCurrency: { name: "SepoliaETH", symbol: "ETH", decimals: 18 },
                rpcUrls: ["https://rpc.sepolia.org"],
                blockExplorerUrls: ["https://sepolia.etherscan.io"],
              },
            ],
          });
          await syncWalletState();
        } catch (addErr) {
          setAlert({ type: "danger", text: extractErrorMessage(addErr) });
        }
      } else {
        setAlert({ type: "danger", text: extractErrorMessage(err) });
      }
    }
  };

  const handleSaveContractAddress = (e) => {
    e.preventDefault();
    const trimmed = addressInput.trim();
    if (!ethers.isAddress(trimmed)) {
      setAlert({ type: "danger", text: "Invalid Ethereum contract address." });
      return;
    }
    localStorage.setItem("lor_contract_address", trimmed);
    setContractAddress(trimmed);
    setShowContractEditor(false);
    setAlert({ type: "info", text: `Loaded contract at ${trimmed}` });
  };

  const handleResetContractAddress = () => {
    localStorage.removeItem("lor_contract_address");
    const fallback = resolveDefaultAddress(chainId);
    setContractAddress(fallback);
    setAddressInput(fallback);
    setShowContractEditor(false);
    setAlert({ type: "info", text: "Reverted to default deployment address." });
  };

  const handleAddStudent = async (e) => {
    e.preventDefault();
    setBusy(true);
    setAlert(null);
    try {
      const contract = await getContract(true);
      const tx = await contract.addStudent(
        addForm.name.trim(),
        addForm.course.trim(),
        addForm.email.trim()
      );
      setAlert({
        type: "info",
        text: "Transaction submitted. Waiting for block confirmation...",
        txHash: tx.hash,
      });
      const receipt = await tx.wait();

      let newId = null;
      for (const log of receipt.logs) {
        try {
          const parsed = contract.interface.parseLog(log);
          if (parsed?.name === "StudentAdded") {
            newId = Number(parsed.args.studentId);
          }
        } catch {
          // Skip unrelated logs
        }
      }

      setAddForm({ name: "", course: "", email: "" });
      await loadContractData();
      if (newId) {
        setLookupId(String(newId));
        const s = await contract.getStudent(newId);
        setSelectedStudent({
          id: Number(s.id),
          name: s.name,
          course: s.course,
          email: s.email,
          studentAddress: s.studentAddress,
          recommendationRequested: s.recommendationRequested,
          recommendationApproved: s.recommendationApproved,
          approvedBy: s.approvedBy,
          requestedAt: s.requestedAt,
          approvedAt: s.approvedAt,
          lorIpfsHash: s.lorIpfsHash,
        });
      }
      setAlert({
        type: "success",
        text: `Student registered on-chain!${newId ? ` Assigned Student ID: #${newId}` : ""}`,
        txHash: tx.hash,
      });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleRequestRecommendation = async (idToRequest) => {
    const id = Number(idToRequest);
    if (!id || id <= 0) {
      setAlert({ type: "danger", text: "Please enter a valid Student ID." });
      return;
    }
    setBusy(true);
    setAlert(null);
    try {
      const contract = await getContract(true);
      const tx = await contract.requestRecommendation(id);
      setAlert({ type: "info", text: "Submitting LoR request...", txHash: tx.hash });
      await tx.wait();
      setRequestStudentId("");
      await loadContractData();
      if (selectedStudent?.id === id) {
        await handleFetchStudent(id, true);
      }
      setAlert({
        type: "success",
        text: `Recommendation requested for Student #${id}.`,
        txHash: tx.hash,
      });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadToIpfs = async () => {
    setUploadingIpfs(true);
    setAlert(null);
    try {
      const uri = await uploadLoRToPinata({
        text: lorText,
        file: lorFile,
        pinataJwt,
        studentId: approveStudentId,
      });
      setLorIpfsCid(uri);
      setAlert({ type: "success", text: `Uploaded LoR to IPFS: ${uri}` });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    } finally {
      setUploadingIpfs(false);
    }
  };

  const handleEncodeDemoLoR = async () => {
    setAlert(null);
    try {
      const uri = await encodeLoRTextDataUri({ text: lorText, file: lorFile });
      setLorIpfsCid(uri);
      setAlert({
        type: "success",
        text: "Encoded LoR text file ready to attach on-chain (no Pinata key required).",
      });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    }
  };

  const handleReadLorText = async (student) => {
    if (!student?.lorIpfsHash) return;
    if (lorPreview.studentId === student.id && lorPreview.text) {
      setLorPreview({ studentId: null, text: "", error: "" });
      return;
    }
    setLoadingLorPreview(true);
    setLorPreview({ studentId: student.id, text: "", error: "" });
    try {
      const text = await fetchLoRTextContent(student.lorIpfsHash);
      setLorPreview({ studentId: student.id, text, error: "" });
    } catch (err) {
      setLorPreview({
        studentId: student.id,
        text: "",
        error: extractErrorMessage(err),
      });
    } finally {
      setLoadingLorPreview(false);
    }
  };

  const handleRoleLogin = async (role) => {
    setAlert(null);
    try {
      const { signer } = await getProviderAndSigner(true);
      const addr = await signer.getAddress();

      if (role === "faculty" && !isApprover) {
        setAlert({
          type: "warning",
          text: `Wallet ${formatAddress(addr)} is not an authorized approver. Ask the contract owner to authorize it in Owner Admin first.`,
        });
        return;
      }
      if (role === "owner" && !isOwner) {
        setAlert({
          type: "warning",
          text: `Wallet ${formatAddress(addr)} is not the contract owner (${formatAddress(ownerAddress)}).`,
        });
        return;
      }

      const timestamp = new Date().toISOString();
      await signer.signMessage(
        `Sign in to Letter of Recommendation DApp\nRole: ${role.toUpperCase()}\nWallet: ${addr}\nTime: ${timestamp}`
      );

      setAuthSession({ account: addr, role, signedAt: timestamp });
      const targetTab =
        role === "faculty" ? "faculty" : role === "owner" ? "admin" : "student";
      setActiveTab(targetTab);
      setViewMode("app");
      setAlert({
        type: "success",
        text: `Signed in with MetaMask as ${role.toUpperCase()} (${formatAddress(addr)}).`,
      });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    }
  };

  const handleLogout = () => {
    setAuthSession(null);
    setAlert({ type: "info", text: "Signed out of role session." });
  };

  const handleApproveRecommendation = async (idToApprove, ipfsHashOverride = "") => {
    const id = Number(idToApprove);
    if (!id || id <= 0) {
      setAlert({ type: "danger", text: "Please enter a valid Student ID." });
      return;
    }
    setBusy(true);
    setAlert(null);
    try {
      const contract = await getContract(true);
      const cid = (ipfsHashOverride || lorIpfsCid).trim();
      const tx = cid
        ? await contract.approveRecommendationWithIPFS(id, cid)
        : await contract.approveRecommendation(id);
      setAlert({ type: "info", text: "Approving recommendation on-chain...", txHash: tx.hash });
      await tx.wait();
      setApproveStudentId("");
      setLorIpfsCid("");
      setLorText("");
      setLorFile(null);
      await loadContractData();
      if (selectedStudent?.id === id) {
        await handleFetchStudent(id, true);
      }
      setAlert({
        type: "success",
        text: `Recommendation approved for Student #${id}!`,
        txHash: tx.hash,
      });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleFetchStudent = async (idToFetch, silent = false) => {
    const id = Number(idToFetch);
    if (!id || id <= 0) {
      if (!silent) setAlert({ type: "danger", text: "Enter a valid positive Student ID." });
      return;
    }
    try {
      const contract = await getContract(false);
      const s = await contract.getStudent(id);
      setSelectedStudent({
        id: Number(s.id),
        name: s.name,
        course: s.course,
        email: s.email,
        studentAddress: s.studentAddress,
        recommendationRequested: s.recommendationRequested,
        recommendationApproved: s.recommendationApproved,
        approvedBy: s.approvedBy,
        requestedAt: s.requestedAt,
        approvedAt: s.approvedAt,
        lorIpfsHash: s.lorIpfsHash,
      });
      if (!silent) setAlert(null);
    } catch (err) {
      setSelectedStudent(null);
      if (!silent) setAlert({ type: "danger", text: extractErrorMessage(err) });
    }
  };

  const handleAuthorizeApprover = async (authorize = true, targetAddress = approverInput) => {
    const addr = targetAddress.trim();
    if (!ethers.isAddress(addr)) {
      setAlert({ type: "danger", text: "Enter a valid Ethereum address." });
      return;
    }
    setBusy(true);
    setAlert(null);
    try {
      const contract = await getContract(true);
      const tx = authorize
        ? await contract.authorizeApprover(addr)
        : await contract.deauthorizeApprover(addr);
      setAlert({
        type: "info",
        text: `${authorize ? "Authorizing" : "Deauthorizing"} approver...`,
        txHash: tx.hash,
      });
      await tx.wait();
      setApproverInput("");
      await loadContractData();
      setAlert({
        type: "success",
        text: `Approver ${formatAddress(addr)} ${authorize ? "authorized" : "deauthorized"}.`,
        txHash: tx.hash,
      });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckApprover = async (e) => {
    e.preventDefault();
    if (!ethers.isAddress(checkApproverAddr.trim())) {
      setAlert({ type: "danger", text: "Enter a valid address to check." });
      return;
    }
    try {
      const contract = await getContract(false);
      const res = await contract.isApprover(checkApproverAddr.trim());
      setCheckApproverResult({ address: checkApproverAddr.trim(), authorized: Boolean(res) });
    } catch (err) {
      setAlert({ type: "danger", text: extractErrorMessage(err) });
    }
  };

  const myStudents = useMemo(() => {
    if (!account) return [];
    return students.filter(
      (s) => s.studentAddress.toLowerCase() === account.toLowerCase()
    );
  }, [students, account]);

  const pendingStudents = useMemo(
    () => students.filter((s) => s.recommendationRequested && !s.recommendationApproved),
    [students]
  );

  const approvedCount = useMemo(
    () => students.filter((s) => s.recommendationApproved).length,
    [students]
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter === "approved" && !s.recommendationApproved) return false;
      if (statusFilter === "pending" && (!s.recommendationRequested || s.recommendationApproved))
        return false;
      if (statusFilter === "none" && s.recommendationRequested) return false;

      if (!q) return true;
      return (
        String(s.id).includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.course.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q)
      );
    });
  }, [students, searchQuery, statusFilter]);

  const renderCredentialCard = (student, dark = false) => (
    <div
      className={dark ? "mm-widget-subtile p-3" : "credential-card-light p-3"}
    >
      <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
        <div className="d-flex align-items-center gap-2">
          <span
            className="badge rounded-pill px-2 py-1 fw-bold"
            style={{ background: "#F6851B", color: "#FFFFFF" }}
          >
            #{student.id}
          </span>
          <div>
            <h6 className={`mb-0 fw-bold ${dark ? "text-white" : "text-dark"}`}>
              {student.name}
            </h6>
            <div className={`small ${dark ? "text-warning" : "text-muted"}`}>
              {student.course}
            </div>
          </div>
        </div>
        {getStatusBadge(student.recommendationRequested, student.recommendationApproved)}
      </div>

      <hr className={dark ? "border-secondary opacity-25 my-2" : "my-2"} />

      <div className={`small d-flex flex-column gap-1 ${dark ? "text-light opacity-75" : "text-secondary"}`}>
        <div className="d-flex justify-content-between">
          <span>Email</span>
          <span className={dark ? "text-white" : "text-dark"}>{student.email}</span>
        </div>
        <div className="d-flex justify-content-between">
          <span>Student Wallet</span>
          <span className={`mono-address ${dark ? "text-white" : "text-dark"}`}>
            {formatAddress(student.studentAddress)}
          </span>
        </div>
        <div className="d-flex justify-content-between">
          <span>Requested At</span>
          <span className={dark ? "text-white" : "text-dark"}>
            {formatTimestamp(student.requestedAt)}
          </span>
        </div>
        <div className="d-flex justify-content-between">
          <span>Approved By</span>
          <span className={`mono-address ${dark ? "text-white" : "text-dark"}`}>
            {formatAddress(student.approvedBy)}
          </span>
        </div>
        <div className="d-flex justify-content-between">
          <span>Approved At</span>
          <span className={dark ? "text-white" : "text-dark"}>
            {formatTimestamp(student.approvedAt)}
          </span>
        </div>
        {student.lorIpfsHash && (
          <div className="pt-2">
            <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
              <span>LoR Document</span>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary py-0 px-2"
                  disabled={loadingLorPreview}
                  onClick={() => handleReadLorText(student)}
                >
                  {loadingLorPreview && lorPreview.studentId === student.id
                    ? "Loading..."
                    : lorPreview.studentId === student.id && lorPreview.text
                    ? "Hide Text"
                    : "Read LoR Text"}
                </button>
                {!student.lorIpfsHash.startsWith("data:") && (
                  <a
                    href={resolveIpfsUrl(student.lorIpfsHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm btn-mm-orange py-0 px-2 mono-address"
                  >
                    Open IPFS ↗
                  </a>
                )}
              </div>
            </div>
            {lorPreview.studentId === student.id && lorPreview.error && (
              <div className="alert alert-warning small mt-2 mb-0 py-2">
                {lorPreview.error}
              </div>
            )}
            {lorPreview.studentId === student.id && lorPreview.text && (
              <pre
                className="mt-2 mb-0 p-2 rounded border small"
                style={{
                  whiteSpace: "pre-wrap",
                  maxHeight: "180px",
                  overflowY: "auto",
                  background: dark ? "#0f1113" : "#ffffff",
                  color: dark ? "#f8fafc" : "#121314",
                }}
              >
                {lorPreview.text}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`min-vh-100 d-flex flex-column mm-page-offset ${
        viewMode === "app" ? "mm-app-bg" : ""
      }`}
    >
      {/* Fixed Centered Boxed Navbar */}
      <header className="mm-navbar-shell">
        <nav className="mm-navbar-box">
          <div className="d-flex align-items-center justify-content-between gap-2 flex-nowrap">
            {/* Brand */}
            <button
              type="button"
              className="btn p-0 border-0 bg-transparent d-flex align-items-center gap-2 text-start flex-shrink-0"
              onClick={() => {
                setViewMode("landing");
                setShowMobileMenu(false);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <LoRCrestLogo size={32} />
              <span className="fw-bold font-display fs-6 text-dark text-nowrap">
                Letter of <span className="mm-orange-accent">Recommendation</span>
              </span>
            </button>

            {/* Center Nav Links (Desktop) */}
            <div className="mm-nav-group d-none d-lg-inline-flex flex-shrink-0">
              <button
                type="button"
                className={`mm-nav-link ${viewMode === "landing" ? "active" : ""}`}
                onClick={() => {
                  setViewMode("landing");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                Home
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "dashboard" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("dashboard")}
              >
                Explorer
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "student" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("student")}
              >
                Student
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "faculty" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("faculty")}
              >
                Faculty
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "admin" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("admin")}
              >
                Admin
              </button>
            </div>

            {/* Right Controls */}
            <div className="d-flex align-items-center gap-2 flex-shrink-0">
              <button
                type="button"
                className={`btn btn-sm d-none d-md-inline-flex ${
                  showTestGuide ? "btn-mm-dark" : "btn-mm-outline"
                }`}
                onClick={() => {
                  setShowTestGuide((prev) => !prev);
                  setShowNetworkMenu(false);
                }}
              >
                How to Test
              </button>

              {/* Network Switcher Dropdown Pill */}
              <div className="position-relative d-none d-sm-block">
                <button
                  type="button"
                  className="wallet-pill d-inline-flex align-items-center gap-2 small text-dark fw-semibold"
                  onClick={() => setShowNetworkMenu((prev) => !prev)}
                  title="Switch Ethereum Network"
                >
                  <span
                    className="pulse-dot"
                    style={{
                      background: contractDeployed ? "#10b981" : "#f59e0b",
                    }}
                  />
                  <span className="text-nowrap">{networkName || "Network"}</span>
                  <span style={{ fontSize: "0.68rem" }}>▾</span>
                </button>

                {showNetworkMenu && (
                  <div className="mm-network-menu">
                    <div className="px-2 py-1 text-secondary" style={{ fontSize: "0.72rem" }}>
                      SELECT NETWORK
                    </div>
                    <button
                      type="button"
                      className="mm-network-item"
                      onClick={() => {
                        setShowNetworkMenu(false);
                        switchToLocalhost();
                      }}
                    >
                      <span>Hardhat Local (31337)</span>
                      {Number(chainId) === LOCALHOST_CHAIN_ID && (
                        <span className="badge bg-success">Active</span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="mm-network-item"
                      onClick={() => {
                        setShowNetworkMenu(false);
                        switchToSepolia();
                      }}
                    >
                      <span>Sepolia Testnet</span>
                      {isSepolia && <span className="badge bg-success">Active</span>}
                    </button>
                  </div>
                )}
              </div>

              {account ? (
                <button
                  type="button"
                  className="wallet-pill d-flex align-items-center gap-2 text-dark"
                  onClick={switchAccount}
                  title="Click to switch MetaMask account"
                >
                  <span className="mono-address fw-semibold">{formatAddress(account)}</span>
                  {isOwner && (
                    <span className="badge rounded-pill" style={{ background: "#F6851B" }}>
                      Owner
                    </span>
                  )}
                  {isApprover && <span className="badge rounded-pill bg-success">Approver</span>}
                  {!isOwner && !isApprover && (
                    <span className="badge rounded-pill bg-dark">Student</span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-mm-orange btn-sm px-3 py-2 text-nowrap"
                  disabled={connecting}
                  onClick={connectWallet}
                >
                  {connecting ? "Connecting..." : "Connect MetaMask"}
                </button>
              )}

              {/* Mobile Menu Toggle */}
              <button
                type="button"
                className="btn btn-mm-outline btn-sm d-lg-none px-2 py-1"
                onClick={() => setShowMobileMenu((prev) => !prev)}
                aria-label="Toggle navigation menu"
              >
                {showMobileMenu ? "✕" : "☰"}
              </button>
            </div>
          </div>

          {/* Mobile Collapse Drawer inside the Boxed Navbar */}
          {showMobileMenu && (
            <div className="d-lg-none mt-3 pt-3 border-top d-flex flex-wrap gap-2">
              <button
                type="button"
                className={`mm-nav-link ${viewMode === "landing" ? "active" : ""}`}
                onClick={() => {
                  setViewMode("landing");
                  setShowMobileMenu(false);
                }}
              >
                Home
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "dashboard" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("dashboard")}
              >
                Explorer
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "student" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("student")}
              >
                Student
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "faculty" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("faculty")}
              >
                Faculty
              </button>
              <button
                type="button"
                className={`mm-nav-link ${
                  viewMode === "app" && activeTab === "admin" ? "active" : ""
                }`}
                onClick={() => openWorkspaceTab("admin")}
              >
                Admin
              </button>
              <button
                type="button"
                className="btn btn-mm-outline btn-sm"
                onClick={() => {
                  setShowTestGuide((prev) => !prev);
                  setShowMobileMenu(false);
                }}
              >
                How to Test
              </button>
              <button
                type="button"
                className="btn btn-mm-outline btn-sm"
                onClick={() => {
                  switchToLocalhost();
                  setShowMobileMenu(false);
                }}
              >
                Hardhat (31337)
              </button>
              <button
                type="button"
                className="btn btn-mm-outline btn-sm"
                onClick={() => {
                  switchToSepolia();
                  setShowMobileMenu(false);
                }}
              >
                Sepolia
              </button>
            </div>
          )}
        </nav>
      </header>

      {/* Collapsible Step-by-Step MetaMask Test Guide */}
      {showTestGuide && (
        <div className="container-fluid px-3 px-lg-5 mt-3">
          <div className="mm-card p-4 border-warning">
            <div className="d-flex justify-content-between align-items-start gap-3 mb-2">
              <div>
                <h5 className="fw-bold mb-1">How to Connect MetaMask &amp; Test Everything</h5>
                <div className="small text-secondary">
                  Follow these 4 quick steps to test all roles on your local Hardhat blockchain
                  (or switch to Sepolia after deploying).
                </div>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close guide"
                onClick={() => setShowTestGuide(false)}
              />
            </div>
            <div className="row g-3 mt-1 small">
              <div className="col-md-3">
                <div className="credential-card-light p-3 h-100">
                  <div className="fw-bold mb-1" style={{ color: "#E2761B" }}>
                    1. Connect &amp; Switch Network
                  </div>
                  Click <strong>Connect MetaMask</strong>, then click{" "}
                  <strong>Use Hardhat (31337)</strong> in the navbar to auto-add{" "}
                  <code>http://127.0.0.1:8545</code> (Chain ID <code>31337</code>).
                </div>
              </div>
              <div className="col-md-3">
                <div className="credential-card-light p-3 h-100">
                  <div className="fw-bold mb-1" style={{ color: "#E2761B" }}>
                    2. Import Test Accounts
                  </div>
                  In MetaMask &rarr; Account &rarr; <em>Import account</em>, paste a private key
                  from your <code>hardhat node</code> terminal (Account #0 = Owner &amp; Approver,
                  Account #1 = Faculty, Account #2 = Student).
                </div>
              </div>
              <div className="col-md-3">
                <div className="credential-card-light p-3 h-100">
                  <div className="fw-bold mb-1" style={{ color: "#E2761B" }}>
                    3. Add &amp; Request LoR
                  </div>
                  Open <strong>Student</strong> tab &rarr; register a student via{" "}
                  <code>addStudent</code>, note the assigned ID, and submit{" "}
                  <strong>Request Recommendation</strong>.
                </div>
              </div>
              <div className="col-md-3">
                <div className="credential-card-light p-3 h-100">
                  <div className="fw-bold mb-1" style={{ color: "#E2761B" }}>
                    4. Approve &amp; Verify
                  </div>
                  Switch MetaMask to Owner/Approver &rarr; open <strong>Faculty</strong> tab &rarr;
                  click <strong>Approve</strong>, then verify details in{" "}
                  <strong>Explorer</strong>.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Helpful Network Mismatch Banner when MetaMask is on wrong chain */}
      {account && !contractDeployed && (
        <div className="container-fluid px-3 px-lg-5 mt-3">
          <div className="alert alert-warning d-flex flex-wrap justify-content-between align-items-center gap-2 mb-0 rounded-4 shadow-sm">
            <div className="small">
              <strong>Contract not found on {networkName || `Chain ${chainId}`}:</strong>{" "}
              {isLocalHostOrigin ? (
                <>
                  No contract found at{" "}
                  <span className="mono-address">{formatAddress(contractAddress)}</span>. Switch to
                  Hardhat (31337) or Sepolia.
                </>
              ) : (
                <>
                  This live site is on <strong>{window.location.host}</strong>. Deploy to Sepolia (
                  <code>npm run deploy:sepolia</code>) or paste your Sepolia contract address in{" "}
                  <strong>Explorer &rarr; Change Contract</strong>.
                </>
              )}
            </div>
            <div className="d-flex flex-wrap gap-2">
              {isLocalHostOrigin && (
                <button
                  type="button"
                  className="btn btn-mm-orange btn-sm py-1 px-3"
                  onClick={switchToLocalhost}
                >
                  Switch to Hardhat (31337)
                </button>
              )}
              <button
                type="button"
                className="btn btn-mm-dark btn-sm py-1 px-3"
                onClick={switchToSepolia}
              >
                Switch to Sepolia
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Alert Banner */}
      {alert && (
        <div className="container-fluid px-3 px-lg-5 mt-3">
          <div
            className={`alert alert-${alert.type} d-flex justify-content-between align-items-start gap-3 mb-0 rounded-4 shadow-sm`}
            role="alert"
          >
            <div>
              <span>{alert.text}</span>
              {alert.showMetaMaskLinks && typeof window !== "undefined" && (
                <div className="d-flex flex-wrap gap-2 mt-2">
                  <a
                    href={`https://metamask.app.link/dapp/${window.location.host}${window.location.pathname}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-mm-orange btn-sm py-1 px-3"
                  >
                    Open in MetaMask App ↗
                  </a>
                  <a
                    href="https://metamask.io/download/"
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-mm-dark btn-sm py-1 px-3"
                  >
                    Install MetaMask Extension ↗
                  </a>
                </div>
              )}
              {alert.txHash && (
                <div className="small mt-1 mono-address">
                  Tx: {alert.txHash}{" "}
                  {isSepolia && (
                    <a
                      href={`https://sepolia.etherscan.io/tx/${alert.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="ms-2 fw-semibold"
                    >
                      View on Etherscan ↗
                    </a>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn-close"
              aria-label="Close"
              onClick={() => setAlert(null)}
            />
          </div>
        </div>
      )}

      {/* ==================== METAMASK-INSPIRED LANDING PAGE ==================== */}
      {viewMode === "landing" && (
        <main className="flex-grow-1">
          {/* Hero Section */}
          <section className="mm-hero border-bottom">
            <div className="container-fluid px-3 px-lg-5 py-5">
              <div className="row align-items-center g-5 py-lg-3">
                <div className="col-lg-6">
                  <div className="mm-hero-badge mb-3">
                    <span className="pulse-dot" />
                    <span>Letter of Recommendation · Ethereum DApp</span>
                  </div>

                  <h1 className="mm-hero-title mb-3">
                    Letters of Recommendation,{" "}
                    <span className="mm-orange-accent">verified on-chain.</span>
                  </h1>

                  <p className="fs-5 text-secondary mb-4" style={{ maxWidth: "600px" }}>
                    A decentralized Letter of Recommendation portal. Register student profiles,
                    request endorsements by ID, and verify authorized faculty approvals with
                    optional IPFS document storage.
                  </p>

                  <div className="d-flex flex-wrap gap-3 mb-4">
                    <button
                      type="button"
                      className="btn btn-mm-orange"
                      onClick={() => openWorkspaceTab("dashboard")}
                    >
                      Launch LoR DApp &rarr;
                    </button>

                    {!account ? (
                      <button
                        type="button"
                        className="btn btn-mm-dark d-inline-flex align-items-center gap-2"
                        onClick={connectWallet}
                      >
                        <LoRCrestLogo size={20} />
                        <span>Connect MetaMask</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-mm-dark"
                        onClick={() => openWorkspaceTab("student")}
                      >
                        Open Student Portal
                      </button>
                    )}

                    <a href="#workflow-bento" className="btn btn-mm-outline">
                      How It Works &darr;
                    </a>
                  </div>

                  <div className="d-flex flex-wrap gap-4 small text-secondary pt-1">
                    <div>
                      <strong className="text-dark">Solidity 0.8.24</strong> &middot; Role-Gated
                    </div>
                    <div>
                      <strong className="text-dark">ethers.js v6</strong> &middot; MetaMask Ready
                    </div>
                    <div>
                      <strong className="text-dark">IPFS + Etherscan</strong> &middot; Verifiable
                    </div>
                  </div>
                </div>

                {/* Dark Floating MetaMask-Style Showcase Widget */}
                <div className="col-lg-6">
                  <div className="mm-widget-dark p-4 p-lg-5">
                    <div className="d-flex justify-content-between align-items-center mb-3">
                      <div className="d-flex align-items-center gap-2">
                        <LoRCrestLogo size={28} />
                        <span className="fw-bold font-display">
                          Letter of Recommendation Vault
                        </span>
                      </div>
                      <span
                        className={`badge rounded-pill px-3 py-2 ${
                          contractDeployed ? "bg-success" : "bg-danger"
                        }`}
                      >
                        {contractDeployed ? "Connected On-Chain" : "Not Deployed"}
                      </span>
                    </div>

                    <div className="row g-3 mb-3">
                      <div className="col-6">
                        <div className="mm-widget-subtile p-3">
                          <div className="small text-secondary">Total Students</div>
                          <div className="fs-3 fw-bold font-display text-white">
                            {students.length}
                          </div>
                        </div>
                      </div>
                      <div className="col-6">
                        <div className="mm-widget-subtile p-3">
                          <div className="small text-secondary">Approved LoRs</div>
                          <div className="fs-3 fw-bold font-display" style={{ color: "#34D399" }}>
                            {approvedCount}
                          </div>
                        </div>
                      </div>
                      <div className="col-6">
                        <div className="mm-widget-subtile p-3">
                          <div className="small text-secondary">Pending Requests</div>
                          <div className="fs-3 fw-bold font-display" style={{ color: "#F6851B" }}>
                            {pendingStudents.length}
                          </div>
                        </div>
                      </div>
                      <div className="col-6">
                        <div className="mm-widget-subtile p-3">
                          <div className="small text-secondary">Faculty Approvers</div>
                          <div className="fs-3 fw-bold font-display" style={{ color: "#D6B4FC" }}>
                            {approvers.length}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mm-widget-subtile p-3 mb-3">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <span className="small text-secondary">Smart Contract Address</span>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light py-0 px-2"
                            onClick={copyContractAddress}
                            disabled={!contractAddress}
                          >
                            {copiedAddr ? "Copied!" : "Copy"}
                          </button>
                          {isSepolia && ethers.isAddress(contractAddress) && (
                            <a
                              href={`https://sepolia.etherscan.io/address/${contractAddress}`}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-sm btn-mm-orange py-0 px-2"
                            >
                              Etherscan ↗
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="mono-address text-white text-truncate">
                        {contractAddress || "No contract address configured"}
                      </div>
                    </div>

                    {/* Quick Verify Student ID directly in Hero Widget */}
                    <form
                      className="d-flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleFetchStudent(lookupId);
                      }}
                    >
                      <input
                        type="number"
                        min="1"
                        className="form-control bg-dark text-white border-secondary"
                        placeholder="Instant Verify Student ID (e.g. 1)"
                        value={lookupId}
                        onChange={(e) => setLookupId(e.target.value)}
                        required
                      />
                      <button type="submit" className="btn btn-mm-orange px-4 py-2 text-nowrap">
                        Verify
                      </button>
                    </form>

                    {selectedStudent && (
                      <div className="mt-3">{renderCredentialCard(selectedStudent, true)}</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* MetaMask-Style Color-Blocked Bento Section */}
          <section id="workflow-bento" className="container-fluid px-3 px-lg-5 py-5">
            <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
              <div>
                <span className="text-uppercase small fw-bold mm-orange-accent">
                  Everything You Need
                </span>
                <h2 className="fw-bold display-6 mt-1 mb-0 text-dark">
                  Built like a modern Web3 credential wallet.
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-mm-dark"
                onClick={() => openWorkspaceTab("dashboard")}
              >
                Open Full Explorer &rarr;
              </button>
            </div>

            <div className="row g-4">
              <div className="col-md-6">
                <div
                  className="bento-card bento-dark h-100 d-flex flex-column justify-content-between"
                  role="button"
                  onClick={() => openWorkspaceTab("student")}
                >
                  <div>
                    <span
                      className="bento-step-pill mb-3"
                      style={{ background: "rgba(246,133,27,0.2)", color: "#F6851B" }}
                    >
                      STEP 01 · STUDENT REGISTRATION
                    </span>
                    <h3 className="fw-bold text-white mb-2">
                      Mint verifiable student records on-chain
                    </h3>
                    <p className="text-secondary mb-4">
                      Register name, course, and academic email via{" "}
                      <code>addStudent(name, course, email)</code> to receive a permanent,
                      sequential Student ID.
                    </p>
                  </div>
                  <span className="fw-semibold" style={{ color: "#F6851B" }}>
                    Go to Student Portal &rarr;
                  </span>
                </div>
              </div>

              <div className="col-md-6">
                <div
                  className="bento-card bento-lavender h-100 d-flex flex-column justify-content-between"
                  role="button"
                  onClick={() => openWorkspaceTab("dashboard")}
                >
                  <div>
                    <span
                      className="bento-step-pill mb-3"
                      style={{ background: "rgba(18,19,20,0.08)", color: "#121314" }}
                    >
                      STEP 02 · REQUEST &amp; LOOKUP
                    </span>
                    <h3 className="fw-bold mb-2">Request &amp; verify recommendations by ID</h3>
                    <p className="opacity-75 mb-4">
                      Submit <code>requestRecommendation(studentId)</code> and allow universities
                      or employers to inspect status and timestamps anytime with{" "}
                      <code>getStudent(id)</code>.
                    </p>
                  </div>
                  <span className="fw-semibold text-dark">Open Overview &amp; Lookup &rarr;</span>
                </div>
              </div>

              <div className="col-md-6">
                <div
                  className="bento-card bento-peach h-100 d-flex flex-column justify-content-between"
                  role="button"
                  onClick={() => openWorkspaceTab("faculty")}
                >
                  <div>
                    <span
                      className="bento-step-pill mb-3"
                      style={{ background: "rgba(18,19,20,0.08)", color: "#121314" }}
                    >
                      STEP 03 · FACULTY APPROVAL + IPFS
                    </span>
                    <h3 className="fw-bold mb-2">
                      Role-gated faculty sign-off &amp; IPFS letters
                    </h3>
                    <p className="opacity-75 mb-4">
                      Authorized faculty approve pending LoRs on-chain and optionally attach the
                      signed recommendation document stored on IPFS via Pinata.
                    </p>
                  </div>
                  <span className="fw-semibold text-dark">Open Faculty Portal &rarr;</span>
                </div>
              </div>

              <div className="col-md-6">
                <div
                  className="bento-card bento-mint h-100 d-flex flex-column justify-content-between"
                  role="button"
                  onClick={() => openWorkspaceTab("admin")}
                >
                  <div>
                    <span
                      className="bento-step-pill mb-3"
                      style={{ background: "rgba(18,19,20,0.08)", color: "#121314" }}
                    >
                      STEP 04 · OWNER GOVERNANCE
                    </span>
                    <h3 className="fw-bold mb-2">Authorize &amp; audit faculty approvers</h3>
                    <p className="opacity-75 mb-4">
                      Contract owner controls exactly which faculty wallets can sign approvals
                      using <code>authorizeApprover</code> and <code>deauthorizeApprover</code>.
                    </p>
                  </div>
                  <span className="fw-semibold text-dark">Open Owner Admin &rarr;</span>
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* ==================== DAPP WORKSPACE ==================== */}
      {viewMode === "app" && (
        <main className="container-fluid px-3 px-lg-5 my-4 flex-grow-1">
          {/* Compact Contract Status Strip */}
          <div className="mm-card p-3 mb-4">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div className="d-flex flex-wrap align-items-center gap-2">
                <span className="text-secondary small fw-semibold">Contract Address:</span>
                <span className="mono-address text-dark fw-medium">
                  {contractAddress || "Not configured"}
                </span>
                <span
                  className={`badge rounded-pill ${
                    contractDeployed ? "bg-success" : "bg-danger"
                  }`}
                >
                  {contractDeployed ? "Connected On-Chain" : "Not Deployed"}
                </span>
              </div>

              <div className="d-flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-mm-outline btn-sm py-1 px-3"
                  onClick={copyContractAddress}
                  disabled={!contractAddress}
                >
                  {copiedAddr ? "Copied!" : "Copy"}
                </button>
                <button
                  type="button"
                  className="btn btn-mm-outline btn-sm py-1 px-3"
                  onClick={() => setShowContractEditor((prev) => !prev)}
                >
                  {showContractEditor ? "Close" : "Change Contract"}
                </button>
                {isSepolia && ethers.isAddress(contractAddress) && (
                  <a
                    href={`https://sepolia.etherscan.io/address/${contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-mm-orange btn-sm py-1 px-3"
                  >
                    Etherscan ↗
                  </a>
                )}
              </div>
            </div>

            {showContractEditor && (
              <form
                className="row g-2 align-items-center mt-3 pt-3 border-top"
                onSubmit={handleSaveContractAddress}
              >
                <div className="col-md-8">
                  <input
                    type="text"
                    className="form-control mono-address"
                    placeholder="0x... Paste deployed LetterOfRecommendation contract address"
                    value={addressInput}
                    onChange={(e) => setAddressInput(e.target.value)}
                  />
                </div>
                <div className="col-md-4 d-flex gap-2">
                  <button type="submit" className="btn btn-mm-orange btn-sm flex-grow-1">
                    Load Contract
                  </button>
                  <button
                    type="button"
                    className="btn btn-mm-outline btn-sm"
                    onClick={handleResetContractAddress}
                  >
                    Reset
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Stats Row */}
          <div className="row g-3 mb-4">
            <div className="col-md-3 col-6">
              <div className="mm-stat-tile">
                <div className="text-secondary small">Total Students</div>
                <div className="mm-stat-value">{students.length}</div>
              </div>
            </div>
            <div className="col-md-3 col-6">
              <div className="mm-stat-tile">
                <div className="text-secondary small">Pending Requests</div>
                <div className="mm-stat-value" style={{ color: "#E2761B" }}>
                  {pendingStudents.length}
                </div>
              </div>
            </div>
            <div className="col-md-3 col-6">
              <div className="mm-stat-tile">
                <div className="text-secondary small">Approved LoRs</div>
                <div className="mm-stat-value text-success">{approvedCount}</div>
              </div>
            </div>
            <div className="col-md-3 col-6">
              <div className="mm-stat-tile">
                <div className="text-secondary small">Authorized Approvers</div>
                <div className="mm-stat-value" style={{ color: "#0376C9" }}>
                  {approvers.length}
                </div>
              </div>
            </div>
          </div>

          {/* Role-Based Login Bar (Bonus) */}
          <div className="mm-card p-3 mb-4 d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <span className="fw-semibold small text-dark">Role Login View:</span>
              {authSession ? (
                <>
                  <span className="badge rounded-pill bg-success px-3 py-2">
                    Signed in as {authSession.role.toUpperCase()} ({formatAddress(authSession.account)})
                  </span>
                  <button
                    type="button"
                    className="btn btn-mm-outline btn-sm py-1 px-3"
                    onClick={handleLogout}
                  >
                    Logout
                  </button>
                </>
              ) : (
                <span className="small text-secondary">
                  {account
                    ? "Sign a quick MetaMask message to enter a role-verified view:"
                    : "Connect MetaMask to sign in as Student, Faculty, or Owner."}
                </span>
              )}
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className={`btn btn-sm ${
                  authSession?.role === "student" ? "btn-mm-dark" : "btn-mm-outline"
                }`}
                disabled={!account}
                onClick={() => handleRoleLogin("student")}
              >
                Student Login
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  authSession?.role === "faculty" ? "btn-mm-dark" : "btn-mm-outline"
                }`}
                disabled={!account}
                onClick={() => handleRoleLogin("faculty")}
              >
                Faculty Login
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  authSession?.role === "owner" ? "btn-mm-dark" : "btn-mm-outline"
                }`}
                disabled={!account}
                onClick={() => handleRoleLogin("owner")}
              >
                Owner Login
              </button>
            </div>
          </div>

          {/* Workspace Tabs */}
          <div className="mb-4">
            <ul className="nav mm-tabs">
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link ${activeTab === "dashboard" ? "active" : ""}`}
                  onClick={() => setActiveTab("dashboard")}
                >
                  Overview &amp; Lookup
                </button>
              </li>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link ${activeTab === "student" ? "active" : ""}`}
                  onClick={() => setActiveTab("student")}
                >
                  Student Portal
                </button>
              </li>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link ${activeTab === "faculty" ? "active" : ""}`}
                  onClick={() => setActiveTab("faculty")}
                >
                  Faculty / Approver Portal{" "}
                  {pendingStudents.length > 0 && (
                    <span
                      className="badge rounded-pill ms-1"
                      style={{ background: "#F6851B", color: "#FFFFFF" }}
                    >
                      {pendingStudents.length}
                    </span>
                  )}
                </button>
              </li>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link ${activeTab === "admin" ? "active" : ""}`}
                  onClick={() => setActiveTab("admin")}
                >
                  Owner Admin
                </button>
              </li>
            </ul>
          </div>

          {/* TAB 1: OVERVIEW & LOOKUP */}
          {activeTab === "dashboard" && (
            <div className="row g-4">
              <div className="col-lg-5 d-flex flex-column gap-4">
                <div className="mm-card">
                  <div className="mm-card-header">View Student Details (by ID)</div>
                  <div className="card-body p-4">
                    <form
                      className="d-flex gap-2 mb-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleFetchStudent(lookupId);
                      }}
                    >
                      <input
                        type="number"
                        min="1"
                        className="form-control"
                        placeholder="Enter Student ID (e.g. 1)"
                        value={lookupId}
                        onChange={(e) => setLookupId(e.target.value)}
                        required
                      />
                      <button type="submit" className="btn btn-mm-orange px-4 py-2">
                        Fetch
                      </button>
                    </form>

                    {selectedStudent ? (
                      renderCredentialCard(selectedStudent, false)
                    ) : (
                      <p className="text-secondary small mb-0">
                        Enter a Student ID or click &ldquo;View&rdquo; on any student row to
                        inspect their on-chain record.
                      </p>
                    )}
                  </div>
                </div>

                <div className="mm-card">
                  <div className="mm-card-header">Quick Recommendation Actions</div>
                  <div className="card-body p-4 d-flex flex-column gap-3">
                    <form
                      className="d-flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRequestRecommendation(requestStudentId);
                      }}
                    >
                      <input
                        type="number"
                        min="1"
                        className="form-control"
                        placeholder="Student ID to Request"
                        value={requestStudentId}
                        onChange={(e) => setRequestStudentId(e.target.value)}
                        required
                      />
                      <button
                        type="submit"
                        className="btn btn-mm-dark px-3 py-2 text-nowrap"
                        disabled={busy || !account}
                      >
                        Request LoR
                      </button>
                    </form>

                    <form
                      className="d-flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleApproveRecommendation(approveStudentId);
                      }}
                    >
                      <input
                        type="number"
                        min="1"
                        className="form-control"
                        placeholder="Student ID to Approve"
                        value={approveStudentId}
                        onChange={(e) => setApproveStudentId(e.target.value)}
                        required
                      />
                      <button
                        type="submit"
                        className="btn btn-success rounded-pill px-3 py-2 text-nowrap fw-semibold"
                        disabled={busy || !account || !isApprover}
                        title={
                          !isApprover
                            ? "Only authorized approvers can approve requests"
                            : "Approve recommendation"
                        }
                      >
                        Approve LoR
                      </button>
                    </form>

                    {!account && (
                      <div className="small text-secondary">
                        Connect MetaMask to submit on-chain requests or approvals.
                      </div>
                    )}
                    {account && !isApprover && (
                      <div className="small text-warning-emphasis">
                        Connected wallet is not an authorized approver.
                      </div>
                    )}
                  </div>
                </div>

                {/* Add Student directly accessible on main screen (Part C) */}
                <div className="mm-card">
                  <div className="mm-card-header">Add Student</div>
                  <div className="card-body p-4">
                    <form onSubmit={handleAddStudent} className="d-flex flex-column gap-2">
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Student Full Name"
                        value={addForm.name}
                        onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                        required
                      />
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Course / Program"
                        value={addForm.course}
                        onChange={(e) => setAddForm({ ...addForm, course: e.target.value })}
                        required
                      />
                      <input
                        type="email"
                        className="form-control"
                        placeholder="Academic Email"
                        value={addForm.email}
                        onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                        required
                      />
                      <button
                        type="submit"
                        className="btn btn-mm-orange mt-1"
                        disabled={busy || !account}
                      >
                        {busy ? "Processing..." : "Add Student"}
                      </button>
                    </form>
                  </div>
                </div>
              </div>

              <div className="col-lg-7">
                <div className="mm-card h-100">
                  <div className="mm-card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <span>All Registered Students</span>
                    <button
                      type="button"
                      className="btn btn-mm-outline btn-sm py-1 px-3"
                      onClick={loadContractData}
                    >
                      Refresh
                    </button>
                  </div>

                  <div className="p-3 border-bottom d-flex flex-wrap gap-2 bg-light bg-opacity-50">
                    <input
                      type="text"
                      className="form-control form-control-sm flex-grow-1"
                      style={{ minWidth: "180px" }}
                      placeholder="Search by ID, name, course, or email..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    <select
                      className="form-select form-select-sm w-auto"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                    >
                      <option value="all">All Statuses</option>
                      <option value="pending">Pending Approval</option>
                      <option value="approved">Approved</option>
                      <option value="none">Not Requested</option>
                    </select>
                  </div>

                  <div className="card-body p-0">
                    {filteredStudents.length === 0 ? (
                      <div className="p-4 text-center text-secondary">
                        {students.length === 0
                          ? "No students registered yet. Add one from the Student Portal."
                          : "No matching students found for your search filter."}
                      </div>
                    ) : (
                      <div className="table-responsive">
                        <table className="table table-hover mb-0">
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>Student</th>
                              <th>Course</th>
                              <th>Status</th>
                              <th className="text-end">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredStudents.map((s) => (
                              <tr key={s.id}>
                                <td className="fw-bold" style={{ color: "#E2761B" }}>
                                  #{s.id}
                                </td>
                                <td>
                                  <div className="fw-semibold text-dark">{s.name}</div>
                                  <div className="small text-secondary">{s.email}</div>
                                </td>
                                <td>{s.course}</td>
                                <td>
                                  {getStatusBadge(
                                    s.recommendationRequested,
                                    s.recommendationApproved
                                  )}
                                </td>
                                <td className="text-end">
                                  <div className="btn-group btn-group-sm">
                                    <button
                                      type="button"
                                      className="btn btn-outline-dark"
                                      onClick={() => {
                                        setLookupId(String(s.id));
                                        setSelectedStudent(s);
                                      }}
                                    >
                                      View
                                    </button>
                                    {!s.recommendationRequested && (
                                      <button
                                        type="button"
                                        className="btn btn-outline-primary"
                                        disabled={busy || !account}
                                        onClick={() => handleRequestRecommendation(s.id)}
                                      >
                                        Request
                                      </button>
                                    )}
                                    {s.recommendationRequested &&
                                      !s.recommendationApproved &&
                                      isApprover && (
                                        <button
                                          type="button"
                                          className="btn btn-outline-success"
                                          disabled={busy}
                                          onClick={() => handleApproveRecommendation(s.id)}
                                        >
                                          Approve
                                        </button>
                                      )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STUDENT PORTAL */}
          {activeTab === "student" && (
            <div className="row g-4">
              <div className="col-lg-5 d-flex flex-column gap-4">
                <div className="mm-card">
                  <div className="mm-card-header">Add New Student</div>
                  <div className="card-body p-4">
                    <form onSubmit={handleAddStudent} className="d-flex flex-column gap-3">
                      <div>
                        <label className="form-label fw-medium">Full Name</label>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="e.g. Alice Johnson"
                          value={addForm.name}
                          onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                          required
                        />
                      </div>
                      <div>
                        <label className="form-label fw-medium">Course / Program</label>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="e.g. B.Tech Computer Science"
                          value={addForm.course}
                          onChange={(e) => setAddForm({ ...addForm, course: e.target.value })}
                          required
                        />
                      </div>
                      <div>
                        <label className="form-label fw-medium">Academic Email</label>
                        <input
                          type="email"
                          className="form-control"
                          placeholder="e.g. alice@university.edu"
                          value={addForm.email}
                          onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                          required
                        />
                      </div>
                      <button
                        type="submit"
                        className="btn btn-mm-orange"
                        disabled={busy || !account}
                      >
                        {busy ? "Processing..." : "Register Student On-Chain"}
                      </button>
                    </form>
                  </div>
                </div>

                <div className="mm-card">
                  <div className="mm-card-header">Request Recommendation (by Student ID)</div>
                  <div className="card-body p-4">
                    <form
                      className="d-flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRequestRecommendation(requestStudentId);
                      }}
                    >
                      <input
                        type="number"
                        min="1"
                        className="form-control"
                        placeholder="Student ID"
                        value={requestStudentId}
                        onChange={(e) => setRequestStudentId(e.target.value)}
                        required
                      />
                      <button
                        type="submit"
                        className="btn btn-mm-dark px-4 py-2 text-nowrap"
                        disabled={busy || !account}
                      >
                        Submit Request
                      </button>
                    </form>
                  </div>
                </div>
              </div>

              <div className="col-lg-7">
                <div className="mm-card h-100">
                  <div className="mm-card-header">
                    My Registered Student Records ({account ? formatAddress(account) : "No Wallet"})
                  </div>
                  <div className="card-body p-4">
                    {!account ? (
                      <div className="text-center py-4">
                        <p className="text-secondary mb-3">
                          Connect your MetaMask wallet to manage student profiles created from
                          your address.
                        </p>
                        <button
                          type="button"
                          className="btn btn-mm-orange"
                          onClick={connectWallet}
                        >
                          Connect MetaMask
                        </button>
                      </div>
                    ) : myStudents.length === 0 ? (
                      <p className="text-secondary mb-0">
                        No student profiles registered from this wallet yet.
                      </p>
                    ) : (
                      <div className="table-responsive">
                        <table className="table table-hover mb-0">
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>Name</th>
                              <th>Course</th>
                              <th>Status</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {myStudents.map((s) => (
                              <tr key={s.id}>
                                <td className="fw-bold" style={{ color: "#E2761B" }}>
                                  #{s.id}
                                </td>
                                <td className="fw-medium">{s.name}</td>
                                <td>{s.course}</td>
                                <td>
                                  {getStatusBadge(
                                    s.recommendationRequested,
                                    s.recommendationApproved
                                  )}
                                </td>
                                <td>
                                  {!s.recommendationRequested ? (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-primary rounded-pill"
                                      disabled={busy}
                                      onClick={() => handleRequestRecommendation(s.id)}
                                    >
                                      Request LoR
                                    </button>
                                  ) : s.lorIpfsHash ? (
                                    <a
                                      href={resolveIpfsUrl(s.lorIpfsHash)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="btn btn-sm btn-outline-success rounded-pill"
                                    >
                                      View LoR ↗
                                    </a>
                                  ) : (
                                    <span className="text-secondary small">Submitted</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: FACULTY / APPROVER PORTAL */}
          {activeTab === "faculty" && (
            <div className="row g-4">
              <div className="col-lg-5">
                <div className="mm-card">
                  <div className="mm-card-header d-flex justify-content-between align-items-center">
                    <span>Approve Recommendation</span>
                    <span className={`badge rounded-pill ${isApprover ? "bg-success" : "bg-secondary"}`}>
                      {isApprover ? "Authorized" : "Locked"}
                    </span>
                  </div>
                  <div className="card-body p-4">
                    {!isApprover && (
                      <div className="alert alert-warning small">
                        {account
                          ? `Connected wallet (${formatAddress(account)}) is not an authorized approver.`
                          : "Connect an authorized faculty MetaMask wallet to approve recommendations."}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleApproveRecommendation(approveStudentId);
                      }}
                      className="d-flex flex-column gap-3"
                    >
                      <div>
                        <label className="form-label fw-medium">Student ID</label>
                        <input
                          type="number"
                          min="1"
                          className="form-control"
                          placeholder="e.g. 1"
                          value={approveStudentId}
                          onChange={(e) => setApproveStudentId(e.target.value)}
                          required
                        />
                      </div>

                      <div className="credential-card-light p-3">
                        <div className="fw-semibold small mb-2" style={{ color: "#CD6116" }}>
                          Bonus: Attach LoR Document via IPFS (Optional)
                        </div>
                        <input
                          type="text"
                          className="form-control form-control-sm mb-2 mono-address"
                          placeholder="Paste ipfs://CID or upload below"
                          value={lorIpfsCid}
                          onChange={(e) => setLorIpfsCid(e.target.value)}
                        />
                        <textarea
                          rows={3}
                          className="form-control form-control-sm mb-2"
                          placeholder="Write Letter of Recommendation text here..."
                          value={lorText}
                          onChange={(e) => setLorText(e.target.value)}
                        />
                        <input
                          type="file"
                          accept=".txt,.md,.pdf"
                          className="form-control form-control-sm mb-2"
                          onChange={(e) => setLorFile(e.target.files?.[0] || null)}
                        />
                        <input
                          type="password"
                          className="form-control form-control-sm mb-2"
                          placeholder="Pinata JWT (optional if VITE_PINATA_JWT set)"
                          value={pinataJwt}
                          onChange={(e) => setPinataJwt(e.target.value)}
                        />
                        <div className="d-flex flex-column gap-2">
                          <button
                            type="button"
                            className="btn btn-mm-dark btn-sm w-100"
                            disabled={uploadingIpfs}
                            onClick={handleUploadToIpfs}
                          >
                            {uploadingIpfs ? "Uploading to IPFS..." : "Upload LoR to IPFS (Pinata)"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-mm-outline btn-sm w-100"
                            onClick={handleEncodeDemoLoR}
                          >
                            Attach LoR Text File (No API Key)
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        className="btn btn-success rounded-pill fw-semibold py-2"
                        disabled={busy || !account || !isApprover}
                      >
                        {busy ? "Approving..." : "Approve Recommendation"}
                      </button>
                    </form>
                  </div>
                </div>
              </div>

              <div className="col-lg-7">
                <div className="mm-card h-100">
                  <div className="mm-card-header">
                    Pending Recommendation Queue ({pendingStudents.length})
                  </div>
                  <div className="card-body p-4">
                    {pendingStudents.length === 0 ? (
                      <p className="text-secondary mb-0">
                        No pending recommendation requests right now.
                      </p>
                    ) : (
                      <div className="table-responsive">
                        <table className="table table-hover mb-0">
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>Student</th>
                              <th>Requested At</th>
                              <th className="text-end">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pendingStudents.map((s) => (
                              <tr key={s.id}>
                                <td className="fw-bold" style={{ color: "#E2761B" }}>
                                  #{s.id}
                                </td>
                                <td>
                                  <div className="fw-semibold text-dark">{s.name}</div>
                                  <div className="small text-secondary">
                                    {s.course} &middot; {s.email}
                                  </div>
                                </td>
                                <td className="small text-secondary">
                                  {formatTimestamp(s.requestedAt)}
                                </td>
                                <td className="text-end">
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-success rounded-pill px-3"
                                    disabled={busy || !isApprover}
                                    onClick={() => handleApproveRecommendation(s.id)}
                                  >
                                    Approve
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: OWNER ADMIN */}
          {activeTab === "admin" && (
            <div className="row g-4">
              <div className="col-lg-6">
                <div className="mm-card">
                  <div className="mm-card-header">
                    Authorize / Deauthorize Approvers (Owner Only)
                  </div>
                  <div className="card-body p-4">
                    <div className="small text-secondary mb-3">
                      Contract Owner:{" "}
                      <span className="mono-address text-dark fw-semibold">
                        {ownerAddress || "—"}
                      </span>
                    </div>

                    {!isOwner && account && (
                      <div className="alert alert-warning small">
                        Only the contract owner can authorize or deauthorize approvers.
                      </div>
                    )}

                    <div className="mb-3">
                      <label className="form-label fw-medium">Approver Wallet Address</label>
                      <input
                        type="text"
                        className="form-control mono-address"
                        placeholder="0x..."
                        value={approverInput}
                        onChange={(e) => setApproverInput(e.target.value)}
                      />
                    </div>
                    <div className="d-flex gap-2">
                      <button
                        type="button"
                        className="btn btn-mm-orange flex-grow-1 py-2"
                        disabled={busy || !isOwner}
                        onClick={() => handleAuthorizeApprover(true)}
                      >
                        Authorize Approver
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-danger rounded-pill flex-grow-1 fw-semibold"
                        disabled={busy || !isOwner}
                        onClick={() => handleAuthorizeApprover(false)}
                      >
                        Deauthorize Approver
                      </button>
                    </div>

                    <hr className="my-4" />

                    <form onSubmit={handleCheckApprover} className="d-flex gap-2">
                      <input
                        type="text"
                        className="form-control mono-address"
                        placeholder="Check address authorization (0x...)"
                        value={checkApproverAddr}
                        onChange={(e) => setCheckApproverAddr(e.target.value)}
                      />
                      <button type="submit" className="btn btn-mm-dark px-4 py-2">
                        Check
                      </button>
                    </form>
                    {checkApproverResult && (
                      <div className="mt-3 small">
                        <span className="mono-address">{checkApproverResult.address}</span>:{" "}
                        {checkApproverResult.authorized ? (
                          <span className="badge bg-success">Authorized Approver</span>
                        ) : (
                          <span className="badge bg-secondary">Not Authorized</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="col-lg-6">
                <div className="mm-card h-100">
                  <div className="mm-card-header">
                    Active Authorized Approvers ({approvers.length})
                  </div>
                  <div className="card-body p-4">
                    {approvers.length === 0 ? (
                      <p className="text-secondary mb-0">No active approvers detected yet.</p>
                    ) : (
                      <ul className="list-group list-group-flush">
                        {approvers.map((addr) => (
                          <li
                            key={addr}
                            className="list-group-item d-flex justify-content-between align-items-center px-0"
                          >
                            <span className="mono-address">{addr}</span>
                            {isOwner && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger rounded-pill px-3"
                                disabled={busy}
                                onClick={() => handleAuthorizeApprover(false, addr)}
                              >
                                Revoke
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {/* MetaMask-Style Dark Footer */}
      <footer className="mm-footer py-4 small mt-auto">
        <div className="container-fluid px-3 px-lg-5 d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div className="d-flex align-items-center gap-2 text-white fw-semibold">
            <LoRCrestLogo size={24} />
            <span>Letter of Recommendation (LoR) DApp</span>
          </div>
          <div>Solidity 0.8.24 · Hardhat · Sepolia · React &amp; ethers.js</div>
        </div>
      </footer>
    </div>
  );
}
