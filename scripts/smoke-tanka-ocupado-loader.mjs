/**
 * Resolve @transbordo / @ / etc. aliases for plain node --import.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const aliases = {
  "@transbordo": path.join(root, "src/modules/transbordo"),
  "@industrializacao": path.join(root, "src/modules/industrializacao"),
  "@painel": path.join(root, "src/modules/painel"),
  "@shared": path.join(root, "src/shared"),
  "@": path.join(root, "src"),
};

export async function resolve(specifier, context, nextResolve) {
  for (const [alias, target] of Object.entries(aliases)) {
    if (specifier === alias || specifier.startsWith(alias + "/")) {
      const rest = specifier.slice(alias.length).replace(/^\//, "");
      const resolved = rest ? path.join(target, rest) : target;
      const withExt =
        resolved.endsWith(".js") ||
        resolved.endsWith(".mjs") ||
        resolved.endsWith(".json")
          ? resolved
          : `${resolved}.js`;
      return {
        shortCircuit: true,
        url: pathToFileURL(withExt).href,
      };
    }
  }
  return nextResolve(specifier, context);
}
