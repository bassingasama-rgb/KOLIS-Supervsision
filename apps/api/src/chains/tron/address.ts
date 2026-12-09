/**
 * Adresses TRON (réseau TRON uniquement — jamais mélangé avec BSC).
 *
 * Une adresse TRON est : 0x41 || 20 octets, encodée en Base58Check (préfixe « T »,
 * 34 caractères). La machine virtuelle TRON manipule les mêmes 20 octets que l'EVM,
 * ce qui permet de décoder les journaux d'événements avec un ABI Solidity.
 */
import { createHash } from 'node:crypto';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function sha256(buf: Buffer): Buffer {
  return createHash('sha256').update(buf).digest();
}

function base58Encode(buf: Buffer): string {
  let n = BigInt('0x' + (buf.toString('hex') || '0'));
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const byte of buf) {
    if (byte !== 0) break;
    out = '1' + out;
  }
  return out;
}

function base58Decode(s: string): Buffer | null {
  let n = 0n;
  for (const ch of s) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    n = n * 58n + BigInt(idx);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  let buf = Buffer.from(hex, 'hex');
  let leading = 0;
  for (const ch of s) {
    if (ch !== '1') break;
    leading++;
  }
  if (leading) buf = Buffer.concat([Buffer.alloc(leading), buf]);
  return buf;
}

/** Vérifie qu'une chaîne est une adresse TRON Base58Check valide (préfixe 0x41). */
export function isTronAddress(s: string): boolean {
  if (typeof s !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return false;
  const buf = base58Decode(s);
  if (!buf || buf.length !== 25 || buf[0] !== 0x41) return false;
  const payload = buf.subarray(0, 21);
  const checksum = buf.subarray(21);
  return sha256(sha256(payload)).subarray(0, 4).equals(checksum);
}

/** Base58 (T…) → 20 octets hexadécimaux préfixés 0x (forme EVM, pour l'ABI). */
export function tronToEvmHex(address: string): `0x${string}` {
  if (!isTronAddress(address)) throw new Error('Adresse TRON invalide');
  return `0x${base58Decode(address)!.subarray(1, 21).toString('hex')}`;
}

/** 20 octets (0x… ou 41…) → Base58Check T…. */
export function evmHexToTron(hex: string): string {
  let clean = hex.toLowerCase().replace(/^0x/, '');
  if (clean.length === 42 && clean.startsWith('41')) clean = clean.slice(2);
  if (!/^[0-9a-f]{40}$/.test(clean)) throw new Error('Adresse hexadécimale invalide');
  const payload = Buffer.concat([Buffer.from([0x41]), Buffer.from(clean, 'hex')]);
  return base58Encode(Buffer.concat([payload, sha256(sha256(payload)).subarray(0, 4)]));
}
