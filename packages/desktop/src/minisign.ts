// Checks the signature of an update: minisign, prehashed (BLAKE2b-512 + Ed25519), the format of the updater key this app has used since its first
// release (docs/desktop-release.md). Key and signature are the base64 of the minisign text files, as `tauri signer` writes them.
// BLAKE2b is not from node:crypto: Electron's (BoringSSL) has none.
import { createPublicKey, verify } from "node:crypto";
import { blake2b } from "@noble/hashes/blake2.js";

const text = (b64: string) => Buffer.from(b64, "base64").toString("utf8").split(/\r?\n/);
/** DER prefix of an Ed25519 public key (SPKI). */
const SPKI = Buffer.from("302a300506032b6570032100", "hex");

/** The trusted comment (`timestamp:…\tfile:…\tversion:…`) when `data` is signed by `publicKey`; throws otherwise. */
export function verified(data: Buffer, signature: string, publicKey: string): string {
  const key = Buffer.from(text(publicKey)[1] ?? "", "base64");
  const [, line = "", trusted = "", global = ""] = text(signature);
  const sig = Buffer.from(line, "base64");
  const comment = trusted.replace(/^trusted comment: /, "");
  if (key.length !== 42 || sig.length !== 74 || sig.toString("latin1", 0, 2) !== "ED") throw new Error("the update has no valid signature");
  if (!sig.subarray(2, 10).equals(key.subarray(2, 10))) throw new Error("the update is signed with another key");
  const pub = createPublicKey({ key: Buffer.concat([SPKI, key.subarray(10)]), format: "der", type: "spki" });
  const own = sig.subarray(10);
  if (!verify(null, blake2b(data, { dkLen: 64 }), pub, own)) throw new Error("the update does not match its signature");
  if (!verify(null, Buffer.concat([own, Buffer.from(comment, "utf8")]), pub, Buffer.from(global, "base64"))) throw new Error("the comment of the update does not match its signature");
  return comment;
}
