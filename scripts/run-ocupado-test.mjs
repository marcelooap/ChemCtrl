/**
 * Tiny runner: load ocupado tests through vite-node so @transbordo aliases resolve.
 * Usage: npx --yes vite-node@3.2.4 scripts/run-ocupado-test.mjs
 *    or: node scripts/run-ocupado-test.mjs  (uses vite-node/client programmatically)
 */
import { createServer } from "vite";
import { ViteNodeServer } from "vite-node/server";
import { ViteNodeRunner } from "vite-node/client";
import { installSourcemapsSupport } from "vite-node/source-map";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const testFile = path.join(root, "src/modules/transbordo/lib/tankaUnificada.ocupado.test.mjs");

async function main() {
  // Prefer project's vite config (aliases). Fall back if vite-node not resolvable as dep.
  let viteNodePkg;
  try {
    const require = createRequire(path.join(root, "package.json"));
    viteNodePkg = require.resolve("vite-node/package.json");
  } catch {
    // will rely on npx-installed package when this file itself is run via vite-node
  }

  const server = await createServer({
    root,
    configFile: path.join(root, "vite.config.js"),
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    optimizeDeps: { disabled: true },
  });
  await server.pluginContainer.buildStart({});

  const node = new ViteNodeServer(server);
  installSourcemapsSupport({
    getSourceMap: (source) => node.getSourceMap(source),
  });

  const runner = new ViteNodeRunner({
    root: server.config.root,
    base: server.config.base,
    fetchModule(id) {
      return node.fetchModule(id);
    },
    resolveId(id, importer) {
      return node.resolveId(id, importer);
    },
  });

  try {
    await runner.executeFile(testFile);
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
