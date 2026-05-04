/**
 * Cryptography utilities for DHconnect.
 * Uses Web Crypto API for E2EE.
 */

export async function generateKeyPair() {
  return await crypto.subtle.generateKey(
    {
      name: "ECDH",
      namedCurve: "P-256",
    },
    true,
    ["deriveKey"]
  );
}

export async function exportPublicKey(key: CryptoKey) {
  const exported = await crypto.subtle.exportKey("spki", key);
  return btoa(String.fromCharCode(...new Uint8Array(exported)));
}

export async function importPublicKey(pem: string) {
  const binaryDerString = atob(pem);
  const binaryDer = new Uint8Array(
    binaryDerString.split("").map((c) => c.charCodeAt(0))
  );

  return await crypto.subtle.importKey(
    "spki",
    binaryDer,
    {
      name: "ECDH",
      namedCurve: "P-256",
    },
    true,
    []
  );
}

export async function deriveSharedSecret(privateKey: CryptoKey, publicKey: CryptoKey) {
  return await crypto.subtle.deriveKey(
    {
      name: "ECDH",
      public: publicKey,
    },
    privateKey,
    {
      name: "AES-GCM",
      length: 256,
    },
    true,
    ["encrypt", "decrypt"]
  );
}

export async function encryptMessage(key: CryptoKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    encoded
  );

  return {
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertext))),
    iv: btoa(String.fromCharCode(...iv)),
  };
}

export async function decryptMessage(key: CryptoKey, ciphertextBase64: string, ivBase64: string) {
  const ciphertext = new Uint8Array(
    atob(ciphertextBase64).split("").map((c) => c.charCodeAt(0))
  );
  const iv = new Uint8Array(
    atob(ivBase64).split("").map((c) => c.charCodeAt(0))
  );

  const decrypted = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    ciphertext
  );

  return new TextDecoder().decode(decrypted);
}

export async function encryptFile(key: CryptoKey, data: ArrayBuffer) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    data
  );

  return {
    ciphertext, // ArrayBuffer
    iv: btoa(String.fromCharCode(...iv)),
  };
}

export async function decryptFile(key: CryptoKey, ciphertext: ArrayBuffer, ivBase64: string) {
  const iv = new Uint8Array(
    atob(ivBase64).split("").map((c) => c.charCodeAt(0))
  );

  return await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    ciphertext
  );
}
