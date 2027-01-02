"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useAnimationControls } from "framer-motion";
import { Eye, EyeOff, GraduationCap, Lock, Mail, MailCheck, User } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { AuthField } from "./AuthField";
import { AuthSubmitButton } from "./AuthSubmitButton";
import { SocialAuthButtons } from "./SocialAuthButtons";
import { TermsCheckbox } from "@/components/legal/TermsConsent";
import { LEGAL_VERSION } from "@/lib/legal";
import { useRetryWhenOnline } from "@/hooks/useRetryWhenOnline";
import { ALGERIAN_FACULTIES } from "@/lib/constants";
import { fetchAcademicYears, fetchSpecialties } from "@/lib/curriculum-lists";
import { createClient } from "@/lib/supabase/client";
import { AUTH_FORM_POST, translateAuthError } from "@/lib/auth";
import { AUTH_SLOW, AuthTimeoutError, COOKIES_BLOCKED, formText, resendConfirmationEmail, sessionWasStored, withAuthTimeout } from "@/lib/auth-client";
import { sanitizeRedirectPath } from "@/lib/safe-redirect";
import { isLockedInternYear, INTERN_YEAR_LOCKED_MESSAGE } from "@/lib/academic-year-locks";
import type { AcademicYear, Specialty } from "@/types/academic";
import { useLanguage } from "@/providers/LanguageProvider";
import { tAuth } from "@/lib/translations/auth";

const FACULTY_OPTIONS = ALGERIAN_FACULTIES.map((name) => ({ value: name, label: name }));

/** Matches AuthField: dark glass, 56px tall, cyan focus. */
const SELECT_CLASSES = "h-14 rounded-2xl border-white/10 bg-slate-900/80 text-[15px] text-white shadow-none hover:border-white/20 focus:border-cyan-400 focus:ring-cyan-400/30";

/**
 * Maps a curriculum_specialties.name (the real, DB-backed row picked below)
 * to the narrow enum StudentProfile.specialty still expects in
 * auth.user_metadata (see lib/auth.ts) — kept in sync with the exact 3 rows
 * seeded in supabase/schema.sql. Only used for that legacy metadata field;
 * the real linkage that drives the Dashboard's "Mon Programme" is
 * specialtyId/academicYearId, PATCHed straight to `profiles` below.
 */
const SPECIALTY_NAME_TO_ENUM: Record<string, "medicine" | "dentistry" | "pharmacy"> = {
  Médecine: "medicine",
  Pharmacie: "pharmacy",
  Dentaire: "dentistry",
};

interface FormState {
  fullName: string;
  email: string;
  password: string;
  university: string;
}

const INITIAL_STATE: FormState = {
  fullName: "",
  email: "",
  password: "",
  university: "",
};

/**
 * Spécialité + Année are sourced live from Supabase (curriculum_specialties /
 * curriculum_academic_years), exactly like the Settings page's own picker —
 * and PATCHed to profiles.specialty_id/academic_year_id the moment sign-up
 * succeeds, not left for the student to set later. Before this, registration
 * only ever wrote a specialty/année STRING into auth.user_metadata, which
 * `/api/profile` (and therefore the Dashboard's "Mon Programme" section)
 * never reads — a brand-new student always landed on "Choisis ta spécialité
 * dans les Paramètres" with no indication anything was actually missing,
 * since they'd just filled in a specialty/année field one screen earlier.
 */
export function RegisterForm() {
  const router = useRouter();
  const { toast } = useToast();
  const { language } = useLanguage();
  const shake = useAnimationControls();
  const [isLoading, setIsLoading] = useState(false);
  const [form, setForm] = useState<FormState>(INITIAL_STATE);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [resend, setResend] = useState<{ state: "idle" | "sending" | "sent" | "error"; message?: string; until: number }>({ state: "idle", until: 0 });
  const [, setTick] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [specialtyId, setSpecialtyId] = useState<number | null>(null);
  const [academicYearId, setAcademicYearId] = useState<number | null>(null);
  const [yearsLoading, setYearsLoading] = useState(false);
  // A list that could not be loaded is said, with a way to ask again: never an empty choice.
  const [specialtiesFailed, setSpecialtiesFailed] = useState(false);
  const [yearsFailed, setYearsFailed] = useState(false);
  const [specialtiesAttempt, setSpecialtiesAttempt] = useState(0);
  const [yearsAttempt, setYearsAttempt] = useState(0);
  const listsFailed = specialtiesFailed || yearsFailed;
  const retryLists = useCallback(() => {
    if (specialtiesFailed) setSpecialtiesAttempt((n) => n + 1);
    if (yearsFailed) setYearsAttempt((n) => n + 1);
  }, [specialtiesFailed, yearsFailed]);
  useRetryWhenOnline(listsFailed, retryLists);
  const [loginHref, setLoginHref] = useState("/login");
  const formRef = useRef<HTMLFormElement>(null);

  // The moment React takes the server-rendered form over (keep this effect
  // first). On a slow phone the student may have typed for seconds already,
  // into fields React's state never saw — and its next render (the specialty
  // list arriving) used to wipe them. Adopt them first. An invite link's
  // `next` also follows the student to /login (it used to be dropped there).
  useEffect(() => {
    const formEl = formRef.current;
    if (formEl) {
      const typed = { fullName: formText(formEl, "fullName"), email: formText(formEl, "email"), password: formText(formEl, "password") };
      if (typed.fullName || typed.email || typed.password) {
        setForm((prev) => ({
          ...prev,
          fullName: typed.fullName || prev.fullName,
          email: typed.email || prev.email,
          password: typed.password || prev.password,
        }));
      }
    }
    const next = new URLSearchParams(window.location.search).get("next");
    if (next) setLoginHref(`/login?next=${encodeURIComponent(sanitizeRedirectPath(next))}`);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setSpecialtiesFailed(false);
    fetchSpecialties()
      .then((list) => {
        if (!cancelled) setSpecialties(list);
      })
      .catch(() => {
        if (!cancelled) setSpecialtiesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [specialtiesAttempt]);

  useEffect(() => {
    setYearsFailed(false);
    if (specialtyId == null) {
      setYears([]);
      return;
    }
    let cancelled = false;
    setYearsLoading(true);
    setAcademicYearId(null);

    fetchAcademicYears(specialtyId)
      .then((list) => {
        if (!cancelled) setYears(list);
      })
      .catch(() => {
        if (cancelled) return;
        setYears([]);
        setYearsFailed(true);
      })
      .finally(() => {
        if (!cancelled) setYearsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [specialtyId, yearsAttempt]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleSpecialtyChange(value: string) {
    setSpecialtyId(Number(value));
  }

  function handleYearChange(value: string) {
    setAcademicYearId(Number(value));
  }

  /** The card's error shake — skipped when a late answer (the 20 s ceiling) comes after the student left the page (framer throws then). */
  function shakeCard() {
    try {
      void shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.4 } });
    } catch {
      // Unmounted: nothing to shake.
    }
  }

  /** Errors slide in as a toast and the card gives a short shake — no inline alert block. */
  function showError(message: string) {
    toast({ variant: "error", title: language === "fr" ? "Inscription impossible" : "Couldn't sign up", description: message });
    shakeCard();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // From the fields themselves (autofill, typing React's state missed); the state is the fallback.
    const formEl = e.currentTarget;
    const fullName = (formText(formEl, "fullName") || form.fullName).trim();
    const email = (formText(formEl, "email") || form.email).trim();
    const password = formText(formEl, "password") || form.password;
    if (!form.university) {
      showError("Choisis ta faculté.");
      return;
    }
    if (specialtyId == null || academicYearId == null) {
      showError("Choisis ta spécialité et ton année.");
      return;
    }
    const terms = formEl.elements.namedItem("terms");
    if (terms instanceof HTMLInputElement && !terms.checked) {
      showError(tAuth("termsRequired", language));
      terms.focus();
      return;
    }
    if (fullName !== form.fullName || email !== form.email || password !== form.password) {
      setForm((prev) => ({ ...prev, fullName, email, password }));
    }

    setIsLoading(true);

    const specialtyName = specialties.find((s) => s.id === specialtyId)?.name ?? "";
    const yearName = years.find((y) => y.id === academicYearId)?.name ?? "";

    // Where to land after signing up (e.g. a Promo / Groupe invite link:
    // /register?next=/dashboard/billing/pool/<code>). Sanitized: never an open redirect.
    const next = sanitizeRedirectPath(new URLSearchParams(window.location.search).get("next"));

    const supabase = createClient();
    let outcome: Awaited<ReturnType<typeof supabase.auth.signUp>>;
    try {
      outcome = await withAuthTimeout(
        supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
            data: {
              full_name: fullName,
              university: form.university,
              specialty: SPECIALTY_NAME_TO_ENUM[specialtyName] ?? "medicine",
              academic_year: yearName,
              terms_accepted_at: new Date().toISOString(),
              terms_version: LEGAL_VERSION,
            },
          },
        })
      );
    } catch (error) {
      // No answer within AUTH_TIMEOUT_MS, or the client itself threw: the button comes back either way.
      setIsLoading(false);
      if (error instanceof AuthTimeoutError) {
        const text = AUTH_SLOW[language === "fr" ? "fr" : "en"];
        toast({ variant: "warning", title: text.title, description: text.description });
        shakeCard();
      } else {
        showError(translateAuthError(error instanceof Error ? error.message : "Failed to fetch"));
      }
      return;
    }
    const { data, error: signUpError } = outcome;

    if (signUpError) {
      setIsLoading(false);
      showError(translateAuthError(signUpError.message));
      return;
    }

    // An address that already has an account: Supabase answers "success" (it never reveals which
    // addresses exist) but sends NO e-mail, and the student waited forever for a link. The tell is
    // a user without identities.
    if (!data.session && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      setIsLoading(false);
      showError(translateAuthError("User already registered"));
      return;
    }

    if (data.session) {
      // Cookies blocked: the account exists, but this browser can't keep the session.
      if (!(await sessionWasStored())) {
        setIsLoading(false);
        const text = COOKIES_BLOCKED[language === "fr" ? "fr" : "en"];
        toast({ variant: "error", title: text.title, description: text.description });
        return;
      }
      // Real curriculum linkage — this is what makes "Mon Programme" render
      // on the very first Dashboard load, with zero extra trip to Settings.
      // Awaited before navigating (not fire-and-forget, not refreshed via
      // AuthProvider — this page renders outside its tree, under
      // app/(auth)/, so there's no useAuth() to call here): the fresh
      // AuthProvider instance that mounts under app/dashboard/layout.tsx
      // right after navigation runs its own bootstrap fetch of
      // GET /api/profile, which only sees this row if the PATCH below has
      // already landed by then.
      // Bounded, and a network error no longer leaves the button spinning: the
      // dashboard asks for the cursus itself when this didn't land.
      await withAuthTimeout(
        fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ specialtyId, academicYearId }),
        })
      ).catch(() => undefined);
      // Welcome email: fire-and-forget (keepalive survives the navigation
      // below), never blocks the sign-up. Confirmation-link sign-ups are
      // welcomed by /auth/callback instead; either way, once per account.
      void fetch("/api/emails/welcome", { method: "POST", keepalive: true }).catch(() => {});
      setIsLoading(false);
      router.push(next);
      router.refresh();
    } else {
      // Confirmation email sent — no session until they click the link, so
      // there's no authenticated PATCH /api/profile to make yet. They'll
      // land on the same "Choisis ta spécialité" prompt once, on Settings,
      // after confirming — a real gap, but a rare one (this project's own
      // signUp call currently disables email confirmation in practice).
      setIsLoading(false);
      setAwaitingConfirmation(true);
    }
  }

  if (awaitingConfirmation) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-2xl border border-cyan-400/20 bg-cyan-400/[0.04] p-6 text-center sm:p-8"
      >
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.1, duration: 0.24, ease: "easeOut" }}
          className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 text-white shadow-[0_0_30px_rgba(34,211,238,0.45)]"
        >
          <MailCheck className="h-6 w-6" />
        </motion.div>
        <h2 className="text-lg font-bold text-white">{tAuth("verifyEmailTitle", language)}</h2>
        <p className="mt-2 text-sm text-slate-400">
          On a envoyé un lien de confirmation à <strong className="text-white">{form.email}</strong>. Clique
          dessus pour activer ton compte, puis connecte-toi.
        </p>
        <p className="mt-3 text-xs text-slate-500">Rien reçu d&apos;ici quelques minutes ? Regarde dans les spams et l&apos;onglet « Promotions ».</p>
        <button
          type="button"
          disabled={resend.state === "sending" || Date.now() < resend.until}
          onClick={async () => {
            setResend({ state: "sending", until: 0 });
            const next = sanitizeRedirectPath(new URLSearchParams(window.location.search).get("next"));
            const error = await resendConfirmationEmail(form.email, next);
            // One resend a minute (Supabase refuses faster anyway): the button says when it's back.
            const until = Date.now() + 60_000;
            setResend(error ? { state: "error", message: error, until } : { state: "sent", until });
            const timer = window.setInterval(() => {
              setTick((t) => t + 1);
              if (Date.now() >= until) window.clearInterval(timer);
            }, 1000);
          }}
          className="mt-3 rounded-xl border border-cyan-400/30 px-4 py-2 text-sm font-semibold text-cyan-200 transition-colors hover:bg-cyan-400/10 disabled:cursor-default disabled:opacity-60"
        >
          {resend.state === "sending"
            ? "Envoi…"
            : Date.now() < resend.until
              ? `E-mail ${resend.state === "sent" ? "renvoyé" : "non envoyé"} — nouvel essai dans ${Math.ceil((resend.until - Date.now()) / 1000)} s`
              : "Renvoyer l'e-mail de confirmation"}
        </button>
        {resend.state === "error" && resend.message ? <p className="mt-2 text-xs text-red-300">{resend.message}</p> : null}
        <Link
          href={loginHref}
          className="mt-6 inline-block text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200 hover:underline"
        >
          Retour à la connexion
        </Link>
      </motion.div>
    );
  }

  const specialtyOptions = specialties.map((s) => ({ value: String(s.id), label: s.name }));
  const selectedSpecialtyName = specialties.find((s) => s.id === specialtyId)?.name;
  const yearOptions = years.map((y) => ({
    value: String(y.id),
    label: y.name,
    disabled: isLockedInternYear(selectedSpecialtyName, y),
  }));

  function handleDisabledYearClick() {
    toast({ variant: "info", title: INTERN_YEAR_LOCKED_MESSAGE });
  }

  // Derived from form.password — always in sync, no duplicate state.
  const hasPassword = form.password.length > 0;

  // Purely cosmetic grouping/stagger — no step logic, every field still
  // submits together in one handleSubmit call above. Splits the previously
  // flat 6-field list into two labeled sections ("Tes informations" / "Ton
  // cursus") so the form reads as structured progress rather than one long
  // undifferentiated stack.
  const sectionVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0 },
  };

  return (
    <motion.form ref={formRef} method="post" action={AUTH_FORM_POST} onSubmit={handleSubmit} animate={shake} className="space-y-6">
      <motion.div
        className="space-y-6"
        initial={false}
        animate="visible"
        variants={{ visible: { transition: { staggerChildren: 0.08 } } }}
      >
      {/* One tap with Google/Apple (shown only once enabled in Supabase): the cursus is then picked on the dashboard. */}
      <SocialAuthButtons mode="register" />

      <motion.div variants={sectionVariants} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} className="space-y-4">
        <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-300/80">
          <User className="h-3.5 w-3.5" />
          {language === "fr" ? "Tes informations" : "Your information"}
        </p>

        <AuthField
          icon={<User className="h-4 w-4" />}
          label={tAuth("fullNameLabel", language)}
          name="fullName"
          autoComplete="name"
          required
          value={form.fullName}
          onChange={(e) => update("fullName", e.target.value)}
        />

        <AuthField
          icon={<Mail className="h-4 w-4" />}
          label="Adresse e-mail"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={form.email}
          onChange={(e) => update("email", e.target.value)}
        />

        <AuthField
          icon={<Lock className="h-4 w-4" />}
          label={tAuth("passwordLabel", language)}
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          hint="8 caractères minimum"
          required
          minLength={8}
          value={form.password}
          onChange={(e) => update("password", e.target.value)}
          trailing={
            hasPassword ? (
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            ) : null
          }
        />
      </motion.div>

      <motion.div variants={sectionVariants} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} className="space-y-4">
        <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-300/80">
          <GraduationCap className="h-3.5 w-3.5" />
          {language === "fr" ? "Ton cursus" : "Your program"}
        </p>

        <Select
          label="Faculté (Algérie)"
          name="university"
          placeholder={tAuth("facultyPlaceholder", language)}
          options={FACULTY_OPTIONS}
          required
          value={form.university}
          onValueChange={(value) => update("university", value)}
          className={SELECT_CLASSES}
        />

        <div className="grid grid-cols-2 gap-4">
          <Select
            label={tAuth("specialtyLabel", language)}
            name="specialty"
            placeholder="Choisis"
            options={specialtyOptions}
            required
            value={specialtyId != null ? String(specialtyId) : ""}
            onValueChange={handleSpecialtyChange}
            className={SELECT_CLASSES}
          />

          <Select
            label={tAuth("yearLabel", language)}
            name="academicYear"
            placeholder="Choisis"
            options={yearOptions}
            required
            disabled={specialtyId == null || yearsLoading}
            value={academicYearId != null ? String(academicYearId) : ""}
            onValueChange={handleYearChange}
            onDisabledOptionClick={handleDisabledYearClick}
            className={SELECT_CLASSES}
          />
        </div>
        {listsFailed && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            <p className="min-w-0 flex-1">{tAuth("listsLoadFailed", language)}</p>
            <button type="button" onClick={retryLists} className="shrink-0 rounded-xl border border-amber-300/40 px-3 py-2 text-sm font-semibold transition-colors hover:bg-amber-400/15">
              {tAuth("retry", language)}
            </button>
          </div>
        )}
      </motion.div>

      <motion.div variants={sectionVariants} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} className="space-y-5">
        <TermsCheckbox />
        <AuthSubmitButton isLoading={isLoading} loadingLabel={language === "fr" ? "Création du compte…" : "Creating your account…"}>
          Créer mon compte
        </AuthSubmitButton>

        <p className="text-center text-sm text-slate-400">
          Déjà inscrit ?{" "}
          <Link href={loginHref} className="font-semibold text-cyan-300 hover:underline">
            Connecte-toi
          </Link>
        </p>
      </motion.div>
      </motion.div>
    </motion.form>
  );
}
