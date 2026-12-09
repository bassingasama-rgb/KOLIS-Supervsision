/**
 * Chaîne EVM EN MÉMOIRE (Hardhat/EDR) pour les tests d'intégration du backend :
 * vrais contrats compilés (contracts/artifacts), vraies transactions locales.
 * Aucun testnet, aucune valeur.
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Abi, type Address, type Hex, createPublicClient, createWalletClient, custom, encodeFunctionData } from 'viem';
import { hardhat } from 'viem/chains';
import { mnemonicToAccount } from 'viem/accounts';
import { generatePrivateKey } from 'viem/accounts';
import { REPO_ROOT } from '../src/config.ts';
import { buildRuntime, registerNetwork, type NetworkRuntime } from '../src/chains/registry.ts';
import { resetBscClients } from '../src/chains/bsc/client.ts';

const CONTRACTS = join(REPO_ROOT, 'contracts');
const require = createRequire(join(CONTRACTS, 'package.json'));
const cwd = process.cwd();
process.chdir(CONTRACTS); // Hardhat lit hardhat.config.cjs depuis le répertoire courant
const hre = require('hardhat');
process.chdir(cwd);
export const provider = hre.network.provider;
export const transport = custom(provider);
export const pub = createPublicClient({ chain: hardhat, transport });

const MNEMONIC = 'test test test test test test test test test test test junk'; // comptes de test publics Hardhat
export const acct = (i: number) => mnemonicToAccount(MNEMONIC, { addressIndex: i });

export function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const f = join(CONTRACTS, 'artifacts', `${name}.json`);
  if (!existsSync(f)) throw new Error('Contrats non compilés : lancez npm run contracts:compile');
  return JSON.parse(readFileSync(f, 'utf8'));
}

export async function sendAs(i: number, to: Address, abiName: string, functionName: string, args: unknown[]): Promise<Hex> {
  const w = createWalletClient({ chain: hardhat, transport, account: acct(i) });
  const hash = await w.sendTransaction({ to, data: encodeFunctionData({ abi: artifact(abiName).abi, functionName, args }), gas: 3_000_000n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${functionName} annulée`);
  return hash;
}

async function deploy(name: string, args: unknown[]): Promise<{ address: Address; block: number }> {
  const w = createWalletClient({ chain: hardhat, transport, account: acct(0) });
  const a = artifact(name);
  const hash = await w.deployContract({ abi: a.abi, bytecode: a.bytecode, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  return { address: r.contractAddress!, block: Number(r.blockNumber) };
}

export async function increaseTime(seconds: number) {
  await provider.request({ method: 'evm_increaseTime', params: [seconds] });
  await provider.request({ method: 'evm_mine', params: [] });
}

/** Déploie jetons de TEST + KolisEscrowBSC et enregistre le réseau « test-evm » dans le backend. */
export async function setupLocalBsc(): Promise<NetworkRuntime & { usdt: Address; usdc: Address }> {
  const usdt = await deploy('KolisTestStablecoin', ['KOLIS TEST USDT (tests, sans valeur)', 'tUSDT', 18]);
  const usdc = await deploy('KolisTestStablecoin', ['KOLIS TEST USDC (tests, sans valeur)', 'tUSDC', 18]);
  const signerKey = generatePrivateKey();
  const { privateKeyToAccount } = await import('viem/accounts');
  const escrow = await deploy('KolisEscrowBSC', [
    usdt.address,
    usdc.address,
    acct(0).address,
    privateKeyToAccount(signerKey).address,
    acct(3).address,
    [acct(4).address, acct(5).address, acct(6).address],
    2n,
    3n,
    86_400n,
    BigInt(30 * 86_400),
    BigInt(3 * 86_400)
  ]);
  resetBscClients();
  const rt = buildRuntime(
    {
      id: 'test-evm',
      family: 'BSC',
      label: 'Chaîne de test en mémoire (BSC)',
      isTestnet: true,
      enabled: true,
      chainId: 31337,
      confirmations: 1,
      escrow: { address: escrow.address, deployBlock: escrow.block },
      tokens: {
        USDT_BEP20: { address: usdt.address, decimals: 18, isTestToken: true },
        USDC_BEP20: { address: usdc.address, decimals: 18, isTestToken: true }
      }
    },
    signerKey
  );
  rt.transport = transport;
  registerNetwork(rt);
  return Object.assign(rt, { usdt: usdt.address, usdc: usdc.address });
}
