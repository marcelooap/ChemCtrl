/**
 * Resolve aliases e extensões do ChemCtrl para o probe de isolamento em Node.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const aliases = {
  '@transbordo': path.join(root, 'src/modules/transbordo'),
  '@industrializacao': path.join(root, 'src/modules/industrializacao'),
  '@painel': path.join(root, 'src/modules/painel'),
  '@filtracao': path.join(root, 'src/modules/filtracao'),
  '@shared': path.join(root, 'src/shared'),
  '@': path.join(root, 'src'),
};

const EXTENSIONS = ['', '.js', '.mjs', '.jsx', '.ts', '.json'];

function resolveFile(basePath) {
  for (const ext of EXTENSIONS) {
    const candidate = `${basePath}${ext}`;
    if (existsSync(candidate)) return candidate;
  }
  for (const ext of ['.js', '.mjs', '.jsx']) {
    const candidate = path.join(basePath, `index${ext}`);
    if (existsSync(candidate)) return candidate;
  }
  return `${basePath}.js`;
}

export async function resolve(specifier, context, nextResolve) {
  for (const [alias, target] of Object.entries(aliases)) {
    if (specifier === alias || specifier.startsWith(`${alias}/`)) {
      const rest = specifier.slice(alias.length).replace(/^\//, '');
      const resolved = rest ? path.join(target, rest) : target;
      return {
        shortCircuit: true,
        url: pathToFileURL(resolveFile(resolved)).href,
      };
    }
  }

  if (specifier.startsWith('.') && context.parentURL) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const resolved = path.resolve(parentDir, specifier);
    if (!path.extname(specifier) || !existsSync(resolved)) {
      return {
        shortCircuit: true,
        url: pathToFileURL(resolveFile(resolved)).href,
      };
    }
  }

  return nextResolve(specifier, context);
}
