// What only exists inside a real request, or belongs to Next.js, for the tests
// that load the app's own sign-in check and file links: played by
// globalThis.requestPlay (who asks, what the services answer).
import { registerHooks } from "node:module";

globalThis.requestPlay = { cookies: new Map(), written: [], getUser: async () => ({ data: { user: null }, error: null }) };
const STAND_INS = {
  "next/headers": `
    export const headers = () => new Headers();
    export const cookies = () => ({
      getAll: () => Array.from(requestPlay.cookies, ([name, value]) => ({ name, value })),
      set: (name, value, options) => void requestPlay.written.push({ name, value, maxAge: options?.maxAge }),
    });`,
  "@supabase/ssr": "export const createServerClient = () => ({ auth: { getUser: () => requestPlay.getUser() } }); export const createBrowserClient = createServerClient;",
  "@/lib/devices": "export const checkDevice = async () => 'ok';",
  // As Next.js: one answer per key, a failure is not kept.
  "next/cache": `
    const kept = new Map();
    export const unstable_cache = (run, parts) => async (...given) => {
      const key = JSON.stringify([parts, given]);
      if (!kept.has(key)) kept.set(key, await run(...given));
      return kept.get(key);
    };`,
};
registerHooks({
  resolve: (specifier, context, next) =>
    Object.hasOwn(STAND_INS, specifier) ? { url: `data:text/javascript,${encodeURIComponent(STAND_INS[specifier])}`, shortCircuit: true } : next(specifier, context),
});
