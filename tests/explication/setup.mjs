// As tests/slides/setup.mjs, for modules it has not met yet: components
// (.tsx) and their stylesheets, TypeScript that has to be transformed rather than stripped
// (lib/ai/generation-ledger.ts), and routes, which ask the session cookie who
// is signed in: it only exists inside a real request, so
// tests/explication/session.ts answers instead.
import "../slides/setup.mjs";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../../", import.meta.url).href;
const require = createRequire(import.meta.url);

function component(source) {
  const ts = require("typescript");
  return ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/supabase/session-server") return { url: new URL("./session.ts", import.meta.url).href, shortCircuit: true };
    const url = specifier.startsWith("@/") ? new URL(`${specifier.slice(2)}.tsx`, ROOT) : null;
    return url && existsSync(url) ? { url: url.href, shortCircuit: true } : next(specifier, context);
  },
  load(url, context, next) {
    // A stylesheet: every class under its own name.
    if (url.endsWith(".module.css")) return { format: "module", source: "export default new Proxy({}, { get: (_styles, name) => String(name) });", shortCircuit: true };
    if (!url.startsWith(ROOT) || !/\.tsx?$/.test(url) || url.includes("/node_modules/")) return next(url, context);
    const source = readFileSync(fileURLToPath(url), "utf8");
    return { format: "module", source: url.endsWith("x") ? component(source) : stripTypeScriptTypes(source, { mode: "transform" }), shortCircuit: true };
  },
});
