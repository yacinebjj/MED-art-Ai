/**
 * Observation médicale — everything past the terrain picker, in a single
 * on-demand chunk: the workspace and the saved-observation reader share the
 * document, its exports and the Markdown reader, and one chunk adds a single
 * entry to the webpack runtime that every page of the app downloads.
 */
export { default as Workspace } from "./Workspace";
export { default as SavedView } from "./SavedView";
