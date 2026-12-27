// Lets node's own test runner load the app's TypeScript (types are stripped
// by node): "@/x" is the repository root, extensions are optional.
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const find = (base) => [base, `${base}.ts`, path.join(base, "index.ts")].find((file) => existsSync(file) && statSync(file).isFile());

registerHooks({
  resolve(specifier, context, next) {
    // next has no export map: its entry points are plain files.
    if (/^next\/\w+$/.test(specifier)) return next(`${specifier}.js`, context);
    let base = null;
    if (specifier.startsWith("@/")) base = path.join(ROOT, specifier.slice(2));
    else if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/")) base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    const file = base && find(base);
    return file ? { url: pathToFileURL(file).href, shortCircuit: true } : next(specifier, context);
  },
});
