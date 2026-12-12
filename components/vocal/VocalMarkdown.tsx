"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** System Arabic faces (no font download): Segoe UI on Windows, Noto on Android, Geeza/SF on Apple. */
const ARABIC_STACK = '"Noto Sans Arabic", "Segoe UI", Tahoma, "Geeza Pro", Arial, sans-serif';

function components(print: boolean): Components {
  const tone = (light: string, dark: string) => (print ? light : `${light} ${dark}`);
  return {
    h1: ({ children }) => <h1 className={tone("mb-4 text-2xl font-extrabold leading-snug text-slate-900 sm:text-3xl", "dark:text-white")}>{children}</h1>,
    h2: ({ children }) => (
      <h2 className={tone("mb-3 mt-9 border-b border-violet-200 pb-2 text-xl font-extrabold leading-snug text-violet-800 sm:text-2xl", "dark:border-violet-400/20 dark:text-violet-200")}>{children}</h2>
    ),
    h3: ({ children }) => <h3 className={tone("mb-2 mt-6 text-base font-bold text-slate-900 sm:text-lg", "dark:text-slate-100")}>{children}</h3>,
    h4: ({ children }) => <h4 className={tone("mb-1.5 mt-4 font-bold text-slate-800", "dark:text-slate-200")}>{children}</h4>,
    p: ({ children }) => <p className={tone("my-2.5 leading-8 text-slate-700", "dark:text-slate-300")}>{children}</p>,
    ul: ({ children }) => <ul className="my-2 list-disc space-y-1.5 ps-6 marker:text-violet-500">{children}</ul>,
    ol: ({ children }) => <ol className="my-2 list-decimal space-y-1.5 ps-6 marker:font-bold marker:text-violet-500">{children}</ol>,
    li: ({ children }) => <li className={tone("leading-8 text-slate-700", "dark:text-slate-300")}>{children}</li>,
    strong: ({ children }) => <strong className={tone("font-bold text-slate-900", "dark:text-white")}>{children}</strong>,
    em: ({ children }) => <em className={tone("font-semibold not-italic text-sky-700 [unicode-bidi:isolate]", "dark:text-sky-300")}>{children}</em>,
    blockquote: ({ children }) => (
      <blockquote className={tone("my-4 rounded-2xl border-s-4 border-violet-400 bg-violet-50/80 px-4 py-1", "dark:bg-violet-500/10")}>{children}</blockquote>
    ),
    table: ({ children }) => (
      <div className={tone("my-4 max-w-full overflow-x-auto rounded-xl border border-slate-200", "dark:border-white/10")}>
        <table className="w-full border-collapse text-sm [overflow-wrap:normal]">{children}</table>
      </div>
    ),
    th: ({ children }) => <th dir="auto" className={tone("border border-slate-200 bg-slate-100 px-3 py-2 text-start font-bold text-slate-900", "dark:border-white/10 dark:bg-white/5 dark:text-white")}>{children}</th>,
    td: ({ children }) => <td dir="auto" className={tone("border border-slate-200 px-3 py-2 align-top leading-7 text-slate-700", "dark:border-white/10 dark:text-slate-300")}>{children}</td>,
    code: ({ children }) => <code dir="ltr" className={tone("rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800", "dark:bg-white/10 dark:text-slate-100")}>{children}</code>,
    hr: () => <hr className={tone("my-8 border-slate-200", "dark:border-white/10")} />,
    a: ({ children, href }) => (
      <a href={href} target="_blank" rel="noreferrer noopener" className="font-semibold text-violet-700 underline">
        {children}
      </a>
    ),
  };
}

const SCREEN = components(false);
const PRINT = components(true);

/** The vocal explanation: Darija (RTL) with French medical terms isolated so punctuation never jumps sides. */
export function VocalMarkdown({ markdown, print = false }: { markdown: string; print?: boolean }) {
  return (
    <div dir="rtl" lang="ar" className="vocal-md min-w-0 max-w-full break-words text-[15px] [overflow-wrap:anywhere] sm:text-base" style={{ fontFamily: ARABIC_STACK }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={print ? PRINT : SCREEN}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
