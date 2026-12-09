/**
 * Compilation avec solc-js (paquet npm `solc`, compilateur embarqué : aucun
 * téléchargement). Écrit artifacts/<Contrat>.json (abi + bytecode).
 *  - BSC : evmVersion « shanghai » ;
 *  - TRON, jetons de test et mocks : « paris » (sans PUSH0, compatible TVM).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error — solc-js n'a pas de types
import solc from 'solc';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'artifacts');

const groups: Array<{ evmVersion: string; files: string[] }> = [
  { evmVersion: 'shanghai', files: ['bsc/KolisEscrowBSC.sol'] },
  { evmVersion: 'paris', files: ['tron/KolisEscrowTRON.sol', 'testnet/KolisTestStablecoin.sol', 'mocks/Mocks.sol'] }
];

mkdirSync(OUT, { recursive: true });
let count = 0;
for (const g of groups) {
  const input = {
    language: 'Solidity',
    sources: Object.fromEntries(g.files.map((f) => [f, { content: readFileSync(join(ROOT, f), 'utf8') }])),
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      evmVersion: g.evmVersion,
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } }
    }
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((e: { severity: string }) => e.severity === 'error');
  for (const w of output.errors ?? []) console.error(w.formattedMessage);
  if (errors.length) process.exit(1);
  for (const [file, contracts] of Object.entries<Record<string, any>>(output.contracts)) {
    for (const [name, c] of Object.entries<any>(contracts)) {
      writeFileSync(
        join(OUT, `${name}.json`),
        JSON.stringify({ contractName: name, sourceName: file, compiler: `solc ${solc.version()}`, evmVersion: g.evmVersion, abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }, null, 2)
      );
      count++;
    }
  }
}
console.log(`✔ ${count} contrats compilés (solc ${solc.version()}) → artifacts/`);
