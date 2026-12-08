/**
 * Upload a Letter of Recommendation text or File to IPFS via Pinata API.
 * Falls back gracefully if no Pinata JWT is supplied.
 */
export async function uploadLoRToPinata({ text, file, pinataJwt, studentId }) {
  const token = (pinataJwt || import.meta.env.VITE_PINATA_JWT || "").trim();
  if (!token) {
    throw new Error(
      "Pinata JWT is required for live IPFS upload. You can also paste an existing ipfs:// CID manually."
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

export function resolveIpfsUrl(uri) {
  if (!uri) return "";
  if (uri.startsWith("ipfs://")) {
    return `https://ipfs.io/ipfs/${uri.slice(7)}`;
  }
  return uri;
}
