/**
 * Déploiement sur BNB Smart Chain TESTNET (chainId 97) UNIQUEMENT.
 *
 * Variables requises (jamais commitées) :
 *   DEPLOYER_PRIVATE_KEY   clé d'un compte de TEST approvisionné en tBNB (faucet officiel)
 *   ORDER_SIGNER_ADDRESS   adresse du signataire des commandes du backend
 *   GOVERNANCE_ADDRESS     adresse de gouvernance (idéalement un multisig)
 *   FEE_RECIPIENT_ADDRESS  destinataire des frais
 *   ARBITRATORS            adresses des arbitres, séparées par des virgules (≥ 3)
 * Optionnel : BSC_TESTNET_RPC_URL, USDT_BEP20_TEST_ADDRESS / USDC_BEP20_TEST_ADDRESS
 * (sinon des jetons de TEST KOLIS sans valeur sont déployés).
 *
 * Refuse tout réseau autre que 97. Aucun déploiement Mainnet n'est prévu.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Abi, type Address, type Hex, createPublicClient, createWalletClient, getAddress, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = resolve(ROOT, '..', 'config', 'networks', 'bsc-testnet.json');
const need = (k: string) => {
  const v = process.env[k];
  if (!v) {
    console.error(`✖ Variable manquante : ${k}`);
    process.exit(1);
  }
  return v;
};
const key = need('DEPLOYER_PRIVATE_KEY') as Hex;
const signer = getAddress(need('ORDER_SIGNER_ADDRESS'));
const governance = getAddress(need('GOVERNANCE_ADDRESS'));
const feeRecipient = getAddress(need('FEE_RECIPIENT_ADDRESS'));
const arbitrators = need('ARBITRATORS').split(',').map((s) => getAddress(s.trim()));
if (arbitrators.length < 3) {
  console.error('✖ Au moins 3 arbitres sont nécessaires (quorum 2, quorum d\'appel 3).');
  process.exit(1);
}
const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
const rpc = process.env.BSC_TESTNET_RPC_URL ?? cfg.rpcUrl;
const pub = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
const chainId = await pub.getChainId();
if (chainId !== 97) {
  console.error(`✖ Refus : chainId ${chainId}. Ce script ne déploie que sur BSC Testnet (97).`);
  process.exit(1);
}
const account = privateKeyToAccount(key);
const wallet = createWalletClient({ chain: bscTestnet, transport: http(rpc), account });
const art = (n: string) => JSON.parse(readFileSync(join(ROOT, 'artifacts', `${n}.json`), 'utf8')) as { abi: Abi; bytecode: Hex };
async function deploy(name: string, args: unknown[]) {
  const a = art(name);
  const hash = await wallet.deployContract({ abi: a.abi, bytecode: a.bytecode, args });
  console.log(`  … ${name} : ${hash}`);
  const r = await pub.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (r.status !== 'success') throw new Error(`${name} : déploiement annulé`);
  return { address: r.contractAddress as Address, block: Number(r.blockNumber) };
}

console.log(`Déploiement BSC Testnet depuis ${account.address}`);
const usdt = process.env.USDT_BEP20_TEST_ADDRESS
  ? getAddress(process.env.USDT_BEP20_TEST_ADDRESS)
  : (await deploy('KolisTestStablecoin', ['KOLIS TEST USDT (BSC Testnet, sans valeur)', 'tUSDT', 18])).address;
const usdc = process.env.USDC_BEP20_TEST_ADDRESS
  ? getAddress(process.env.USDC_BEP20_TEST_ADDRESS)
  : (await deploy('KolisTestStablecoin', ['KOLIS TEST USDC (BSC Testnet, sans valeur)', 'tUSDC', 18])).address;
const escrow = await deploy('KolisEscrowBSC', [usdt, usdc, governance, signer, feeRecipient, arbitrators, 2n, 3n, 86_400n, BigInt(30 * 86_400), BigInt(3 * 86_400)]);

cfg.escrow = { address: escrow.address, deployBlock: escrow.block };
cfg.tokens.USDT_BEP20.address = usdt;
cfg.tokens.USDC_BEP20.address = usdc;
writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
console.log(`✔ KolisEscrowBSC : ${escrow.address} (bloc ${escrow.block})`);
console.log(`✔ config/networks/bsc-testnet.json mis à jour. Vérifiez le contrat sur testnet.bscscan.com.`);
