/**
 * Webpack cacheGroups: code used by every page is downloaded once (client production build, wired in next.config.mjs).
 *
 * Next moves a module into a shared file only when that file reaches 20 KB. Below that, each page, layout and error
 * screen keeps its own copy: every dashboard page carried 40 to 54 KB (compressed) of code it already had, spread over
 * a dozen more files. Two groups gather it:
 *
 *   socle     what the root layout and the root error screens use: on every page of the site;
 *   cockpit   what the dashboard's own layouts use, or its three main screens at once, and nothing outside of it.
 *
 * Each comes in two files, "-lib" (node_modules) and the app's own code: libraries rarely change, so a deployment
 * leaves that file in the student's cache.
 *
 * Only JavaScript is grouped. Stylesheets keep the order Next gives them, which the cascade depends on. Moving a
 * module to another file changes neither what runs nor when: webpack runs a module the first time it is imported.
 */
const PUBLIC_ROOTS = ["app/layout", "app/error", "app/not-found", "app/global-error"];
const DASHBOARD_ROOTS = ["app/dashboard/layout", "app/dashboard/template", "app/dashboard/error", "app/dashboard/loading"];
const DASHBOARD_SCREENS = ["app/dashboard/(shell)/layout", "app/dashboard/module/[id]/page", "app/dashboard/workspace/module/[moduleId]/page"];

const isCode = (module) => !String(module.type ?? "").startsWith("css");
const isLibrary = (module) => /[\\/]node_modules[\\/]/.test(module.nameForCondition?.() ?? "");
const chunksOf = (module, chunkGraph) => Array.from(chunkGraph.getModuleChunksIterable(module));

/** The page entries a chunk belongs to; for a chunk loaded on demand, those of the chunks that ask for it. */
function entryNames(chunk) {
  const names = new Set();
  const seen = new Set();
  const visit = (group) => {
    if (seen.has(group)) return;
    seen.add(group);
    if (group.isInitial()) names.add(group.name);
    else for (const parent of group.parentsIterable) visit(parent);
  };
  for (const group of chunk.groupsIterable) visit(group);
  return names;
}

function onEveryPage(module, { chunkGraph }) {
  return isCode(module) && chunksOf(module, chunkGraph).some((chunk) => PUBLIC_ROOTS.includes(chunk.name));
}

function onEveryDashboardPage(module, { chunkGraph }) {
  if (!isCode(module)) return false;
  const chunks = chunksOf(module, chunkGraph);
  const names = new Set(chunks.map((chunk) => chunk.name));
  if (!DASHBOARD_ROOTS.some((name) => names.has(name)) && !DASHBOARD_SCREENS.every((name) => names.has(name))) return false;
  return chunks.every((chunk) => Array.from(entryNames(chunk)).every((name) => String(name).startsWith("app/dashboard/")));
}

module.exports = function sharedChunks() {
  const group = (name, test, priority) => ({
    test,
    name: (module) => (isLibrary(module) ? `${name}-lib` : name),
    chunks: "all",
    enforce: true,
    priority,
    reuseExistingChunk: true,
  });
  return {
    socle: group("socle", onEveryPage, 60),
    cockpit: group("cockpit", onEveryDashboardPage, 50),
  };
};
