/**
 * Upload a Letter of Recommendation text or File to IPFS via Pinata API.
 */
export async function uploadLoRToPinata({ text, file, pinataJwt, studentId }) {
  const token = (pinataJwt || import.meta.env.VITE_PINATA_JWT || "").trim();
  if (!token) {
    throw new Error(
      "Pinata JWT is required for live IPFS upload. You can also paste an existing ipfs:// CID or use the Demo Text URI option below."
    );
  }

  let uploadBlob;
  let filename;

  if (file) {
    uploadBlob = file;
    filename = file.name;
  } else if (text && text.trim()) {
    uploadBlob = new Blob([text.trim()], { type: "text/plain" });
    filename = `lor-student-${studentId || "record"}.txt`;
  } else {
    throw new Error("Please enter LoR text or choose a file to upload.");
  }

  const formData = new FormData();
  formData.append("file", uploadBlob, filename);
  formData.append(
    "pinataMetadata",
    JSON.stringify({ name: `LoR-Student-${studentId || "unknown"}` })
  );

  const response = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Pinata upload failed (${response.status}): ${errText}`);
  }

  const data = await response.json();
  return `ipfs://${data.IpfsHash}`;
}

/**
 * Fallback helper for local/demo testing without a Pinata API key:
 * encodes a short .txt LoR file as a UTF-8 data URI so it can be stored and previewed cleanly.
 */
export async function encodeLoRTextDataUri({ text, file }) {
  let content = "";
  if (file) {
    content = await file.text();
  } else if (text && text.trim()) {
    content = text.trim();
  } else {
    throw new Error("Please enter LoR text or select a .txt file first.");
  }
  return `data:text/plain;charset=utf-8,${encodeURIComponent(content)}`;
}

export function resolveIpfsUrl(uri) {
  if (!uri) return "";
  if (uri.startsWith("ipfs://")) {
    return `https://ipfs.io/ipfs/${uri.slice(7)}`;
  }
  return uri;
}

/**
 * Fetch and decode an LoR text file from IPFS gateways or a data URI.
 */
export async function fetchLoRTextContent(uri) {
  if (!uri) throw new Error("No LoR URI attached.");

  if (uri.startsWith("data:text/plain")) {
    const commaIdx = uri.indexOf(",");
    if (commaIdx === -1) return "";
    const meta = uri.slice(0, commaIdx);
    const payload = uri.slice(commaIdx + 1);
    if (meta.includes(";base64")) {
      return atob(payload);
    }
    return decodeURIComponent(payload);
  }

  const gateways = uri.startsWith("ipfs://")
    ? [
        `https://ipfs.io/ipfs/${uri.slice(7)}`,
        `https://gateway.pinata.cloud/ipfs/${uri.slice(7)}`,
      ]
    : [uri];

  let lastError = null;
  for (const url of gateways) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(
    `Unable to fetch LoR file from IPFS gateway (${lastError?.message || "network error"}).`
  );
}
