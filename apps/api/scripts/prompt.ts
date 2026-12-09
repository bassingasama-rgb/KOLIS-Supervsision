/** Saisie masquée d'un secret dans le terminal (mots de passe des scripts d'administration). */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

export async function askHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout });
    const v = await rl.question(prompt);
    rl.close();
    return v;
  }
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  let value = '';
  return new Promise((resolve) => {
    // Les caractères arrivent un par un ou par blocs (collage) : chacun est traité.
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          resolve(value);
          return;
        } else if (ch === '\u0003') {
          process.exit(130);
        } else if (ch === '\u007f' || ch === '\b') {
          // Retour arrière : DEL (Linux, macOS) ou BS (console Windows).
          value = value.slice(0, -1);
        } else {
          value += ch;
        }
      }
    };
    stdin.on('data', onData);
  });
}
