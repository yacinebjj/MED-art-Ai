export interface CourseViewerProps {
  /** Course title; also the fallback for detecting the file type when the URL has no extension. */
  title: string;
  /**
   * Address of the original uploaded file (studio_courses.source_file_url), or
   * null → extracted text only. index.tsx asks for the link that opens it; the
   * viewer's own files receive that link here.
   */
  fileUrl: string | null;
  /** Set by index.tsx while the file has no link: still asked for, or refused. */
  fileState?: "asked" | "failed";
  /** Server-extracted text: shown for pasted-text courses and whenever the file can't be rendered. */
  rawText: string;
  onClose: () => void;
  /** Set by the entry point (index.tsx) while the viewer plays its exit, just before it is unmounted. */
  closing?: boolean;
}
