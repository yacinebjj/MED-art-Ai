// As tests/explication/setup.mjs, with what only exists inside a real request
// or reaches a phone played by tests/support/stand-ins.ts.
import "../explication/setup.mjs";
import { registerHooks } from "node:module";

const STAND_INS = new URL("./stand-ins.ts", import.meta.url).href;
const REPLACED = ["@/lib/supabase/session-server", "@/lib/push/dispatch", "@/lib/push/admin-alerts", "next/headers"];

registerHooks({
  resolve: (specifier, context, next) => (REPLACED.includes(specifier) ? { url: STAND_INS, shortCircuit: true } : next(specifier, context)),
});
