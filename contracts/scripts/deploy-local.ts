/**
 * Déploiement sur la chaîne LOCALE (127.0.0.1:8545, chainId 31337) :
 * jetons de TEST (tUSDT, tUSDC — 18 décimales, sans valeur) et KolisEscrowBSC.
 * Écrit config/networks/local.deployed.json (ignoré par git).
 *
 * Le séquestre TRON est testé par la suite automatisée (npm run test:contracts) ;
 * son exécution réelle se fait sur TRON Nile (voir docs/BLOCKCHAIN.md).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Abi, type Hex, createPublicClient, createWalletClient, http, parseUnits } from 'viem';
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RPC = process.env.LOCAL_RPC_URL ?? 'http://127.0.0.1:8545';
// Phrase PUBLIQUE des comptes de test Hardhat — ne JAMAIS utiliser ailleurs qu'en local.
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const acct = (i: number) => mnemonicToAccount(TEST_MNEMONIC, { addressIndex: i });

const art = (n: string) => JSON.parse(readFileSync(join(ROOT, 'artifacts', `${n}.json`), 'utf8')) as { abi: Abi; bytecode: Hex };
const pub = createPublicClient({ chain: hardhat, transport: http(RPC) });

const chainId = await pub.getChainId().catch(() => {
  console.error(`✖ Chaîne locale injoignable (${RPC}). Lancez d'abord : npm run chain:local`);
  process.exit(1);
});
if (chainId !== 31337) {
  console.error(`✖ Refus : chainId ${chainId} ≠ 31337. Ce script ne déploie QUE sur la chaîne locale.`);
  process.exit(1);
}

const gov = acct(0);
const wallet = createWalletClient({ chain: hardhat, transport: http(RPC), account: gov });
async function deploy(name: string, args: unknown[]) {
  const a = art(name);
  const hash = await wallet.deployContract({ abi: a.abi, bytecode: a.bytecode, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  return { address: r.contractAddress!, block: Number(r.blockNumber) };
}

const signerKey = generatePrivateKey();
const orderSigner = privateKeyToAccount(signerKey);
const arbitrators = [acct(4), acct(5), acct(6)];

const usdt = await deploy('KolisTestStablecoin', ['KOLIS tUSDT BEP20 (TEST — sans valeur réelle)', 'tUSDT', 18]);
const usdc = await deploy('KolisTestStablecoin', ['KOLIS tUSDC BEP20 (TEST — sans valeur réelle)', 'tUSDC', 18]);
const escrow = await deploy('KolisEscrowBSC', [
  usdt.address,
  usdc.address,
  gov.address,
  orderSigner.address,
  acct(3).address,
  arbitrators.map((a) => a.address),
  2n,
  3n,
  86_400n,
  BigInt(30 * 86_400),
  BigInt(3 * 86_400)
]);

// Approvisionnement de test des comptes 1 et 2 (acheteur / vendeur de démonstration).
for (const i of [1, 2]) {
  for (const t of [usdt.address, usdc.address]) {
    const w = createWalletClient({ chain: hardhat, transport: http(RPC), account: acct(i) });
    const hash = await w.writeContract({ address: t, abi: art('KolisTestStablecoin').abi, functionName: 'faucet', args: [acct(i).address, parseUnits('1000', 18)] });
    await pub.waitForTransactionReceipt({ hash });
  }
}

const out = {
  _avertissement: 'Chaîne LOCALE de développement — jetons de TEST sans valeur. Fichier généré, ne pas commiter.',
  id: 'local',
  family: 'BSC',
  label: 'Chaîne locale (simulation BSC)',
  isTestnet: true,
  enabled: true,
  chainId: 31337,
  rpcUrl: RPC,
  explorerTxUrl: null,
  explorerAddressUrl: null,
  confirmations: 1,
  orderSignerPrivateKey: signerKey,
  escrow: { address: escrow.address, deployBlock: escrow.block },
  tokens: {
    USDT_BEP20: { address: usdt.address, decimals: 18, isTestToken: true },
    USDC_BEP20: { address: usdc.address, decimals: 18, isTestToken: true }
  },
  arbitrators: arbitrators.map((a, i) => ({ address: a.address, hardhatAccountIndex: 4 + i })),
  governance: gov.address,
  feeRecipient: acct(3).address
};
const file = process.env.LOCAL_DEPLOY_OUT ? resolve(process.env.LOCAL_DEPLOY_OUT) : resolve(ROOT, '..', 'config', 'networks', 'local.deployed.json');
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`✔ KolisEscrowBSC (local) : ${escrow.address}`);
console.log(`✔ tUSDT : ${usdt.address}   tUSDC : ${usdc.address}`);
console.log(`✔ Comptes de test 1 et 2 approvisionnés (1000 tUSDT / tUSDC chacun)`);
console.log(`✔ Configuration écrite : ${file}`);
console.log('  Arbitres locaux = comptes Hardhat #4, #5, #6 (clés de test publiques de Hardhat).');
