/**
 * When they leave the server, a module's pages (its courses, its exam) are the
 * same for everyone: who is reading, which course and all of its content come
 * afterwards, in the browser. So they are computed once per module, then
 * served ready-made like the rest of the dashboard, instead of being computed
 * again each time a course is opened — and the app can have them ready before
 * the student taps. (Here and not in the page: a client page cannot export it.)
 */
export function generateStaticParams() {
  return [];
}

export default function ModuleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
