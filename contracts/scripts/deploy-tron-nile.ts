/**
 * Déploiement du séquestre TRON sur NILE (réseau de TEST) UNIQUEMENT.
 *
 * Variables requises (jamais commitées) :
 *   DEPLOYER_PRIVATE_KEY   clé hexadécimale d'un compte de TEST Nile approvisionné en TRX de test (faucet Nile)
 *   ORDER_SIGNER_ADDRESS   adresse T… du signataire des commandes (même clé que le backend pour TRON)
 *   GOVERNANCE_ADDRESS     adresse T… de gouvernance (idéalement un multisig)
 *   FEE_RECIPIENT_ADDRESS  adresse T… destinataire des frais
 *   ARBITRATORS            adresses T… des arbitres, séparées par des virgules (≥ 3)
 * Optionnel : TRON_NILE_API_URL (défaut : config), TRONGRID_API_KEY,
 * USDT_TRC20_TEST_ADDRESS (sinon un jeton de TEST KOLIS à 6 décimales, sans valeur, est déployé).
 *
 * Refuse tout nœud dont le bloc de genèse n'est pas celui de Nile. Seul l'USDT TRC20
 * (de test) est configuré : aucun autre jeton TRON n'est pris en charge.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Abi, Hex } from 'viem';
import { NILE_CHAIN_ID, assertNile, deployContract, httpJsonPost, tronAddressOfKey } from './lib/tron-deploy.ts';
import { isTronAddress } from '../../apps/api/src/chains/tron/address.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = resolve(ROOT, '..', 'config', 'networks', 'tron-nile.json');
const need = (k: string) => {
  const v = process.env[k]?.trim();
  if (!v) {
    console.error(`✖ Variable manquante : ${k}`);
    process.exit(1);
  }
  return v;
};
const tronAddr = (k: string, v: string) => {
  if (!isTronAddress(v)) {
    console.error(`✖ ${k} : adresse TRON invalide (${v}).`);
    process.exit(1);
  }
  return v;
};

const rawKey = need('DEPLOYER_PRIVATE_KEY').replace(/^0x/, '');
if (!/^[0-9a-fA-F]{64}$/.test(rawKey)) {
  console.error('✖ DEPLOYER_PRIVATE_KEY : 64 caractères hexadécimaux attendus.');
  process.exit(1);
}
const key = `0x${rawKey}` as Hex;
const signer = tronAddr('ORDER_SIGNER_ADDRESS', need('ORDER_SIGNER_ADDRESS'));
const governance = tronAddr('GOVERNANCE_ADDRESS', need('GOVERNANCE_ADDRESS'));
const feeRecipient = tronAddr('FEE_RECIPIENT_ADDRESS', need('FEE_RECIPIENT_ADDRESS'));
const arbitrators = need('ARBITRATORS').split(',').map((s) => tronAddr('ARBITRATORS', s.trim()));
if (arbitrators.length < 3) {
  console.error('✖ Au moins 3 arbitres sont nécessaires (quorum 2, quorum d\'appel 3).');
  process.exit(1);
}

const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
if (BigInt(cfg.chainId) !== NILE_CHAIN_ID) {
  console.error('✖ config/networks/tron-nile.json : chainId inattendu.');
  process.exit(1);
}
const post = httpJsonPost(process.env.TRON_NILE_API_URL ?? cfg.apiUrl, process.env.TRONGRID_API_KEY);
await assertNile(post);
const art = (n: string) => JSON.parse(readFileSync(join(ROOT, 'artifacts', `${n}.json`), 'utf8')) as { abi: Abi; bytecode: Hex };
const log = (s: string) => console.log(s);

console.log(`Déploiement TRON Nile depuis ${tronAddressOfKey(key)}`);
let usdt = process.env.USDT_TRC20_TEST_ADDRESS?.trim();
if (usdt) tronAddr('USDT_TRC20_TEST_ADDRESS', usdt);
else {
  const t = art('KolisTestStablecoin');
  usdt = (await deployContract({ post, privateKey: key, name: 'KolisTestStablecoin', abi: t.abi, bytecode: t.bytecode, args: ['KOLIS TEST USDT (TRON Nile, sans valeur)', 'tUSDT', 6], log })).address;
}
const e = art('KolisEscrowTRON');
const escrow = await deployContract({
  post,
  privateKey: key,
  name: 'KolisEscrowTRON',
  abi: e.abi,
  bytecode: e.bytecode,
  args: [usdt, NILE_CHAIN_ID, governance, signer, feeRecipient, arbitrators, 2n, 3n, 86_400n, BigInt(30 * 86_400), BigInt(3 * 86_400)],
  log
});

cfg.escrow = { address: escrow.address, deployBlock: escrow.blockNumber };
cfg.tokens.USDT_TRC20.address = usdt;
writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
console.log(`✔ KolisEscrowTRON : ${escrow.address} (bloc ${escrow.blockNumber})`);
console.log('✔ config/networks/tron-nile.json mis à jour. Les décimales du jeton seront contrôlées au démarrage de l\'API.');
console.log('  Vérifiez le contrat sur nile.tronscan.org.');
