/**
 * Chaîne EVM LOCALE (Hardhat, chainId 31337) pour le développement de bout en bout
 * du parcours BSC. Aucune valeur réelle. Lancer ensuite `npm run contracts:deploy:local`.
 */
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Sous Windows, `npx` est un script `.cmd` : il doit être lancé via le shell.
const child = spawn('npx', ['hardhat', 'node', '--hostname', '127.0.0.1', '--port', '8545'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 0));
