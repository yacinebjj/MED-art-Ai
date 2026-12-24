import { lazyComponent } from "@/lib/lazy-component";

/**
 * A reply's page (the Markdown engine, the study blocks, the pictures: about
 * 70 KB over the network) is its own chunk, for both Copilots. Each host asks
 * for it as soon as its own code runs, alongside the conversation: this module
 * only holds the loader.
 */
export const calmReply = lazyComponent(() => import("@/components/assistant/calm/CalmReply").then((m) => m.CalmReply));
