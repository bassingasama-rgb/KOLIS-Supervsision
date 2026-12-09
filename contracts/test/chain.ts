/**
 * Banc de test : réseau Hardhat EN MÉMOIRE (EDR) piloté avec viem.
 * Aucune transaction réelle, aucun testnet : tout se déroule localement.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Abi,
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  custom,
  decodeErrorResult,
  decodeEventLog,
  encodeFunctionData,
  getAddress,
  keccak256,
  toHex
} from 'viem';
import { hardhat } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hre = require('hardhat');
const provider = hre.network.provider;

export const publicClient = createPublicClient({ chain: hardhat, transport: custom(provider) });

export function artifact(name: string): { abi: Abi; bytecode: Hex } {
  return JSON.parse(readFileSync(join(ROOT, 'artifacts', `${name}.json`), 'utf8'));
}

export async function accounts(): Promise<Address[]> {
  return ((await provider.request({ method: 'eth_accounts' })) as string[]).map((a) => getAddress(a));
}

export function wallet(account: Address) {
  return createWalletClient({ chain: hardhat, transport: custom(provider), account });
}

export async function deploy(name: string, from: Address, args: unknown[] = []): Promise<Address> {
  const a = artifact(name);
  const hash = await wallet(from).deployContract({ abi: a.abi, bytecode: a.bytecode, args });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (!r.contractAddress) throw new Error(`déploiement ${name} échoué`);
  return r.contractAddress;
}

export async function send(name: string, address: Address, from: Address, functionName: string, args: unknown[] = []) {
  const { abi } = artifact(name);
  const hash = await wallet(from).sendTransaction({ to: address, data: encodeFunctionData({ abi, functionName, args }), gas: 3_000_000n });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`transaction ${functionName} annulée`);
  const events = receipt.logs.flatMap((l) => {
    try {
      return [decodeEventLog({ abi, data: l.data, topics: l.topics })];
    } catch {
      return [];
    }
  });
  return { receipt, events };
}

/** Extrait le nom de l'erreur personnalisée (ou le message) d'un échec d'appel Hardhat/viem. */
export function revertReason(e: unknown, abi: Abi): string {
  let c: any = e;
  const messages: string[] = [];
  for (let i = 0; c && i < 10; i++, c = c.cause) {
    if (c.data?.errorName) return c.data.errorName;
    const msg = String(c.message ?? '');
    messages.push(msg);
    const m = msg.match(/return data:\s*"?(0x[0-9a-fA-F]*)/);
    const data = (typeof c.data === 'string' ? c.data : null) ?? m?.[1];
    if (data && data.length >= 10) {
      try {
        return decodeErrorResult({ abi, data: data as Hex }).errorName;
      } catch {
        return `données d'erreur non reconnues ${data}`;
      }
    }
    const reason = msg.match(/reverted with reason string '([^']*)'/);
    if (reason) return reason[1]!;
  }
  return messages.join(' | ');
}

/** Vérifie qu'un appel échoue avec l'erreur personnalisée attendue (simulation, aucune transaction). */
export async function expectRevert(name: string, address: Address, from: Address, functionName: string, args: unknown[], errorName: string) {
  const { abi } = artifact(name);
  try {
    await publicClient.simulateContract({ address, abi, functionName, args, account: from });
  } catch (e) {
    const got = revertReason(e, abi);
    if (!got.includes(errorName)) throw new Error(`attendu ${errorName}, obtenu : ${got}`);
    return;
  }
  throw new Error(`l'appel ${functionName} aurait dû échouer (${errorName})`);
}

export async function read<T = unknown>(name: string, address: Address, functionName: string, args: unknown[] = []): Promise<T> {
  return (await publicClient.readContract({ address, abi: artifact(name).abi, functionName, args })) as T;
}

export async function increaseTime(seconds: number | bigint) {
  await provider.request({ method: 'evm_increaseTime', params: [Number(seconds)] });
  await provider.request({ method: 'evm_mine', params: [] });
}

export async function now(): Promise<bigint> {
  return (await publicClient.getBlock()).timestamp;
}

export async function snapshot(): Promise<string> {
  return (await provider.request({ method: 'evm_snapshot', params: [] })) as string;
}

export async function revert(id: string) {
  await provider.request({ method: 'evm_revert', params: [id] });
}

/** Clé de signature des commandes — CLÉ DE TEST PUBLIQUE, sans aucune valeur. */
export const signer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
export const otherSigner = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');

export function ref(label: string): Hex {
  return keccak256(toHex(label));
}

export const DAY = 86_400n;
