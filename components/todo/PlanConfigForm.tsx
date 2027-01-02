"use client";

import { DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { CalendarDays, FileText, ImageIcon, Loader2, Sparkles, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/providers/LanguageProvider";
import { tTodo } from "@/lib/translations/todo";
import type { Language } from "@/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { shownError } from "@/lib/browser-error";
import { onceWritten } from "@/lib/study-planner/open-plan";
import { uploadFileToSignedStorage, type UploadProgress } from "@/lib/upload-client";
import { MAX_UPLOAD_FILE_BYTES, MAX_UPLOAD_FILE_MB } from "@/lib/upload-limits";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import type { StudyPlan } from "@/types/study-planner";

function buildRestDaysOptions(language: Language) {
  return Array.from({ length: 7 }, (_, i) => ({
    value: String(i),
    label: i === 0 ? tTodo("restDaysNone", language) : `${i} ${tTodo("dayWord", language)}${i > 1 ? "s" : ""}`,
  }));
}

interface UploadedSource {
  fileName: string;
  fileUrl: string | null;
  text: string;
  imageOnly: boolean;
}

interface PlanConfigFormProps {
  selectedModuleIds: Set<number>;
  /** A plan the server is already writing (the page was reloaded meanwhile): followed until it is there. */
  writing?: StudyPlan;
  onBack: () => void;
  /** `kept`: the server has it in its draft. */
  onGenerated: (plan: StudyPlan, kept: boolean) => void;
}

/** What to say about a file on its way. */
function uploadLine({ phase, sent, total }: UploadProgress, language: Language): string {
  if (phase === "waiting") return tTodo("uploadWaiting", language);
  if (phase === "reading") return tTodo("uploadReading", language);
  return tTodo("uploadSending", language).replace("{n}", String(Math.min(99, Math.round((sent / Math.max(total, 1)) * 100))));
}

/** Étape 2 — durée/jour, repos, date d'examen, upload du programme (optionnel), liste manuelle. */
export function PlanConfigForm({ selectedModuleIds, writing, onBack, onGenerated }: PlanConfigFormProps) {
  const { toast } = useToast();
  const { language } = useLanguage();
  const restDaysOptions = useMemo(() => buildRestDaysOptions(language), [language]);
  const [hoursPerDay, setHoursPerDay] = useState(String(writing?.hoursPerDay ?? 3));
  const [restDays, setRestDays] = useState(String(writing?.restDays ?? 1));
  const [examDate, setExamDate] = useState(writing?.examDate ?? "");
  const [manualCourses, setManualCourses] = useState("");
  const [source, setSource] = useState<UploadedSource | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [isGenerating, setIsGenerating] = useState(writing !== undefined);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<AbortController | null>(null);
  const left = useRef(false);
  useTourBlocker(isGenerating || upload !== null);

  useEffect(() => {
    left.current = false;
    if (writing) {
      follow(writing.id)
        .catch((err) => setError(shownError(err, tTodo("planNotWritten", language))))
        .finally(() => setIsGenerating(false));
    }
    return () => {
      left.current = true;
      uploadRef.current?.abort();
    };
    // The plan this step was opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The server is writing this plan, and its answer will not come here: the draft is looked for instead. */
  async function follow(planId: number) {
    const plan = await onceWritten(planId, () => left.current);
    if (left.current) return;
    if (!plan?.generatedPlan) throw new Error(tTodo("planNotWritten", language));
    onGenerated(plan, true);
  }

  const minExamDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // A live preview of what "Générer avec l'IA" is about to produce — the
  // brief calls for the student always knowing what the next step holds, and
  // right now the only way to find out was to submit and wait. Purely
  // informational (rough week-based rest estimate), never blocks generation.
  const previewStats = useMemo(() => {
    const hours = Number(hoursPerDay);
    const rest = Number(restDays);
    if (!examDate || !Number.isFinite(hours) || hours <= 0) return null;

    const examDateMs = new Date(`${examDate}T12:00:00`).getTime();
    const diffMs = examDateMs - Date.now();
    if (!Number.isFinite(examDateMs) || diffMs <= 0) return null;

    const totalDays = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    const restDaysTotal = Math.round((totalDays / 7) * rest);
    const studyDays = Math.max(0, totalDays - restDaysTotal);
    const totalHours = Math.round(studyDays * hours);

    return { totalDays, studyDays, totalHours };
  }, [hoursPerDay, restDays, examDate]);

  async function uploadFile(file: File) {
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      setError(`Fichier trop volumineux (max ${MAX_UPLOAD_FILE_MB} Mo).`);
      return;
    }
    const stop = new AbortController();
    uploadRef.current = stop;
    const progress = (now: UploadProgress | null) => uploadRef.current === stop && setUpload(now);
    progress({ phase: "sending", sent: 0, total: file.size });
    setError(null);
    try {
      // Straight to storage, as a course: through a route, a file over ~4.5 MB never arrives.
      const { path } = await uploadFileToSignedStorage("/api/study-planner/upload/sign", {}, file, { signal: stop.signal, onProgress: progress });
      progress({ phase: "reading", sent: file.size, total: file.size });
      const res = await fetch("/api/study-planner/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, fileName: file.name }),
      });
      const data = await res.json();
      if (stop.signal.aborted) return;
      if (!res.ok || !data.success) throw new Error(data.error ?? "");
      setSource({ fileName: data.fileName, fileUrl: data.fileUrl, text: data.text ?? "", imageOnly: Boolean(data.imageOnly) });
      if (data.imageOnly) {
        toast({ variant: "info", title: "Image enregistrée — l'extraction automatique du texte n'est pas encore disponible pour les images. Utilise la liste manuelle ci-dessous si besoin." });
      }
    } catch (err) {
      if (!stop.signal.aborted) setError(shownError(err, tTodo("uploadFailed", language)));
    } finally {
      progress(null);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !upload) uploadFile(file);
  }

  async function handleGenerate() {
    setError(null);

    const hours = Number(hoursPerDay);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 16) {
      setError("Renseigne un nombre d'heures par jour valide (entre 0 et 16).");
      return;
    }
    if (!examDate) {
      setError("Choisis une date d'examen.");
      return;
    }

    setIsGenerating(true);
    try {
      const createRes = await fetch("/api/study-planner/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleIds: Array.from(selectedModuleIds),
          hoursPerDay: hours,
          restDays: Number(restDays),
          examDate,
          sourceFileUrl: source?.fileUrl ?? null,
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok || !createData.success) throw new Error(createData.error ?? "La création du plan a échoué.");

      const manualCourseTitles = manualCourses
        .split("\n")
        .map((t) => t.trim())
        .filter(Boolean);

      const plan = createData.plan as StudyPlan;
      const answer = await fetch("/api/study-planner/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.id,
          manualCourseTitles,
          programText: source?.imageOnly ? undefined : source?.text || undefined,
        }),
      })
        .then((res) => res.json())
        .catch(() => null);
      // The connection dropped on the way: the plan is written all the same.
      if (answer === null) return await follow(plan.id);
      if (!answer.success) throw new Error(typeof answer.error === "string" ? answer.error : "");

      onGenerated({ ...plan, generatedPlan: answer.days, refinementChat: [{ role: "assistant", content: answer.coachMessage }] }, answer.saved === true);
    } catch (err) {
      setError(shownError(err, tTodo("planNotWritten", language)));
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-foreground">{tTodo("configTitle", language)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{tTodo("configSubtitle", language)}</p>
      </div>

      {error && <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={tTodo("hoursPerDayLabel", language)}
          name="hoursPerDay"
          type="number"
          min={0.5}
          max={16}
          step={0.5}
          value={hoursPerDay}
          onChange={(e) => setHoursPerDay(e.target.value)}
        />
        <Select label={tTodo("restDaysLabel", language)} name="restDays" options={restDaysOptions} value={restDays} onValueChange={setRestDays} />
      </div>

      <Input
        label={tTodo("examDateLabel", language)}
        name="examDate"
        type="date"
        min={minExamDate}
        value={examDate}
        onChange={(e) => setExamDate(e.target.value)}
      />

      {previewStats && (
        <div className="flex animate-in fade-in slide-in-from-top-1 items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground duration-200">
          <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            {tTodo("previewIntro", language)}{" "}
            <span className="font-semibold text-primary">
              {previewStats.totalDays} {tTodo("dayWord", language)}{previewStats.totalDays > 1 ? "s" : ""}
            </span>{" "}
            {tTodo("previewBeforeExam", language)}{" "}
            <span className="font-semibold text-primary">
              {previewStats.studyDays} {tTodo("dayWord", language)}{previewStats.studyDays > 1 ? "s" : ""} {tTodo("previewOfRevision", language)}
            </span>{" "}
            (~{previewStats.totalHours} h {tTodo("previewInTotal", language)}) {tTodo("previewOnceRestSubtracted", language)}
          </p>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-sm font-medium text-foreground">{tTodo("programOptionalLabel", language)}</p>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !upload && inputRef.current?.click()}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-all duration-300 sm:py-8",
            !upload && "cursor-pointer",
            isDragging
              ? "scale-[1.01] border-primary bg-primary/5 shadow-glow"
              : "border-input hover:border-primary/40 hover:bg-primary/5 hover:shadow-soft"
          )}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadFile(file);
              e.target.value = "";
            }}
          />
          {upload ? (
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          ) : (
            <motion.div animate={{ transform: ["translateY(0px)", "translateY(-5px)", "translateY(0px)"] }} transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}>
              <UploadCloud className="h-6 w-6 text-muted-foreground" />
            </motion.div>
          )}
          <p role={upload ? "status" : undefined} className="text-sm text-muted-foreground">
            {upload ? uploadLine(upload, language) : tTodo("dropzoneText", language)}
          </p>
          {upload && upload.phase !== "reading" && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                uploadRef.current?.abort();
              }}
              className="touch-target rounded-lg px-3 py-1.5 text-xs font-semibold text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
            >
              {tTodo("uploadCancel", language)}
            </button>
          )}
        </div>

        {source && (
          <div className="mt-2 flex animate-in fade-in zoom-in-95 items-center gap-2 rounded-xl border border-input bg-card px-3 py-2 text-sm duration-200">
            {source.imageOnly ? <ImageIcon className="h-4 w-4 shrink-0 text-muted-foreground" /> : <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />}
            <span className="flex-1 truncate">{source.fileName}</span>
            <button type="button" onClick={() => setSource(null)} aria-label={`${tTodo("deleteAriaLabel", language)} — ${source.fileName}`} className="shrink-0 rounded-md p-2.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium text-foreground">{tTodo("manualCoursesLabel", language)}</p>
        <textarea
          value={manualCourses}
          onChange={(e) => setManualCourses(e.target.value)}
          placeholder={tTodo("manualCoursesPlaceholder", language)}
          rows={4}
          className="w-full rounded-xl border border-input bg-card px-3.5 py-2.5 text-base text-foreground placeholder:text-muted-foreground shadow-soft transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary sm:text-sm"
        />
      </div>

      <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" size="lg" onClick={onBack} disabled={isGenerating} className="w-full sm:w-auto">
          {tTodo("back", language)}
        </Button>
        <Button
          type="button"
          size="lg"
          onClick={handleGenerate}
          isLoading={isGenerating}
          className="w-full bg-gradient-to-r from-primary to-violet-500 shadow-[0_0_30px_rgba(14,165,233,0.35)] sm:w-auto"
        >
          {!isGenerating && <Sparkles className="h-4 w-4" />}
          {tTodo("generateWithAI", language)}
        </Button>
      </div>
      {isGenerating && (
        <p role="status" className="text-center text-xs text-muted-foreground sm:text-right">
          {tTodo("planWriting", language)}
        </p>
      )}
    </div>
  );
}
