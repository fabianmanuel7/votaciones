import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { SURVEY_POINTS } from '../../../../shared/constants';
import type {
  Ack,
  Me,
  PublicCategory,
  PublicParticipant,
  PublicSurvey,
  SurveyPicks,
} from '../../../../shared/types';
import {
  clearSurveyDraft,
  getSurveyDraft,
  setSurveyDraft,
  type PartialSurveyDraft,
} from '../../lib/storage';
import {
  Avatar,
  GalaCard,
  GoldButton,
  InlineAlert,
  SecondaryButton,
} from '../ui/GalaUI';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CrownIcon,
  EditIcon,
  SearchIcon,
  SparklesIcon,
} from '../ui/Icons';

interface SurveyScreenProps {
  me: Me;
  categories: PublicCategory[];
  participants: PublicParticipant[];
  survey?: PublicSurvey;
  onSubmitSurvey: (categoryId: string, picks: SurveyPicks) => Promise<Ack<{ version: number }>>;
}

function resolveInitialCategoryId(
  categories: PublicCategory[],
  submittedIds: string[],
): string | null {
  if (categories.length === 0) return null;
  const submitted = new Set(submittedIds);
  const firstPending = categories.find((cat) => !submitted.has(cat.id));
  return firstPending ? firstPending.id : null;
}

function getSlotLabel(slotIndex: 0 | 1 | 2): string {
  if (slotIndex === 0) return 'Top 1';
  if (slotIndex === 1) return 'Top 2';
  return 'Top 3';
}

export function SurveyScreen({
  me,
  categories,
  participants,
  survey,
  onSubmitSurvey,
}: SurveyScreenProps) {
  const submittedIds = survey?.submittedCategoryIds ?? me.surveySubmittedCategoryIds ?? [];
  const submittedSet = useMemo(() => new Set(submittedIds), [submittedIds]);
  const participantMap = useMemo(
    () => new Map(participants.map((p) => [p.id, p])),
    [participants],
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(() =>
    resolveInitialCategoryId(categories, submittedIds),
  );
  const [showOverview, setShowOverview] = useState(false);
  const [draft, setDraft] = useState<PartialSurveyDraft>([null, null, null]);
  const [activeSlot, setActiveSlot] = useState<0 | 1 | 2>(0);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSavedMsg, setJustSavedMsg] = useState<string | null>(null);

  const allCompleted =
    categories.length > 0 && categories.every((cat) => submittedSet.has(cat.id));

  // If current category disappeared, move to next pending
  useEffect(() => {
    if (selectedCategoryId && !categories.some((c) => c.id === selectedCategoryId)) {
      setSelectedCategoryId(resolveInitialCategoryId(categories, submittedIds));
    }
  }, [categories, selectedCategoryId, submittedIds]);

  // Load draft or saved server picks whenever category changes
  useEffect(() => {
    if (!selectedCategoryId) return;
    setError(null);
    setSearch('');

    const localDraft = getSurveyDraft(me.id, selectedCategoryId);
    const serverPicks = survey?.picks?.[selectedCategoryId];

    let initial: PartialSurveyDraft = [null, null, null];
    if (localDraft && localDraft.some((id) => id !== null)) {
      initial = [
        localDraft[0] && participantMap.has(localDraft[0]) ? localDraft[0] : null,
        localDraft[1] && participantMap.has(localDraft[1]) ? localDraft[1] : null,
        localDraft[2] && participantMap.has(localDraft[2]) ? localDraft[2] : null,
      ];
    } else if (serverPicks) {
      initial = [
        participantMap.has(serverPicks[0]) ? serverPicks[0] : null,
        participantMap.has(serverPicks[1]) ? serverPicks[1] : null,
        participantMap.has(serverPicks[2]) ? serverPicks[2] : null,
      ];
    }

    setDraft(initial);
    const firstEmpty = initial.findIndex((item) => item === null);
    setActiveSlot((firstEmpty >= 0 ? firstEmpty : 0) as 0 | 1 | 2);
  }, [me.id, selectedCategoryId]);

  const currentIndex = categories.findIndex((c) => c.id === selectedCategoryId);
  const currentCategory = currentIndex >= 0 ? categories[currentIndex] : null;

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...participants].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (!q) return sorted;
    return sorted.filter((p) => p.name.toLowerCase().includes(q));
  }, [participants, search]);

  const updateDraft = (next: PartialSurveyDraft) => {
    setDraft(next);
    if (selectedCategoryId) {
      setSurveyDraft(me.id, selectedCategoryId, next);
    }
  };

  const handleToggleCandidate = (candidateId: string) => {
    setError(null);
    const existingIdx = draft.indexOf(candidateId);
    const next: PartialSurveyDraft = [...draft];

    if (existingIdx === activeSlot) {
      next[activeSlot] = null;
      updateDraft(next);
      return;
    }

    if (existingIdx !== -1) {
      // Intercambia o mueve al puesto activo
      const prevInActive = next[activeSlot];
      next[activeSlot] = candidateId;
      next[existingIdx] = prevInActive;
    } else {
      next[activeSlot] = candidateId;
    }

    updateDraft(next);

    const nextEmpty = next.findIndex((item) => item === null);
    if (nextEmpty !== -1) {
      setActiveSlot(nextEmpty as 0 | 1 | 2);
    }
  };

  const handleClearSlot = (slot: 0 | 1 | 2) => {
    const next: PartialSurveyDraft = [...draft];
    next[slot] = null;
    updateDraft(next);
    setActiveSlot(slot);
  };

  const isDraftComplete =
    draft[0] !== null &&
    draft[1] !== null &&
    draft[2] !== null &&
    new Set(draft).size === 3;

  const handleConfirm = async () => {
    if (!currentCategory) return;
    if (!isDraftComplete) {
      setError('Elige 3 personas distintas para Top 1, Top 2 y Top 3.');
      return;
    }
    const picks: SurveyPicks = [draft[0]!, draft[1]!, draft[2]!];
    setError(null);
    setBusy(true);
    try {
      const ack = await onSubmitSurvey(currentCategory.id, picks);
      if (!ack.ok) {
        setError(ack.message || 'No se pudo guardar tu nominación. Inténtalo de nuevo.');
        return;
      }

      clearSurveyDraft(me.id, currentCategory.id);
      setJustSavedMsg(`Guardado: ${currentCategory.name}`);

      // Avanza a la siguiente categoría pendiente
      const nextSubmitted = new Set([...submittedIds, currentCategory.id]);
      const nextAfterCurrent = categories
        .slice(currentIndex + 1)
        .find((c) => !nextSubmitted.has(c.id));
      const anyPending = categories.find((c) => !nextSubmitted.has(c.id));

      if (nextAfterCurrent) {
        setSelectedCategoryId(nextAfterCurrent.id);
      } else if (anyPending) {
        setSelectedCategoryId(anyPending.id);
      } else {
        setSelectedCategoryId(null);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!justSavedMsg) return;
    const t = window.setTimeout(() => setJustSavedMsg(null), 2600);
    return () => window.clearTimeout(t);
  }, [justSavedMsg]);

  const totalCategories = survey?.totalCategories ?? categories.length;
  const completedCount = survey?.submittedCount ?? submittedIds.length;
  const progressPct =
    totalCategories > 0 ? Math.min(100, Math.round((completedCount / totalCategories) * 100)) : 0;

  if (categories.length === 0) {
    return (
      <div className="mx-auto w-full max-w-md">
        <GalaCard highlight className="text-center py-8 space-y-2">
          <h1 className="font-display text-2xl font-bold text-gold-bright">Encuesta</h1>
          <p className="text-sm text-sand">Todavía no hay categorías habilitadas.</p>
        </GalaCard>
      </div>
    );
  }

  // Waiting screen when all categories are done and user isn't editing one
  if (allCompleted && selectedCategoryId === null && !showOverview) {
    const groupDone = survey?.completedCount ?? 0;
    const groupTotal = survey?.totalActive ?? participants.length;
    const groupPct = groupTotal > 0 ? Math.round((groupDone / groupTotal) * 100) : 0;

    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto w-full max-w-md space-y-5"
      >
        <GalaCard highlight className="py-8 text-center space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-emerald-soft/50 bg-emerald-soft/15 text-emerald-soft">
            <CrownIcon className="h-8 w-8" />
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-gold/35 bg-gold/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
            <SparklesIcon className="h-3.5 w-3.5" />
            ¡Encuesta completada!
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
            Ya enviaste todas tus nominaciones
          </h1>

          <p className="text-sm sm:text-[15px] leading-relaxed text-sand">
            Mientras terminan los demás, puedes revisar o cambiar cualquiera de tus respuestas.
          </p>

          <div className="rounded-2xl border border-gold/25 bg-obsidian/65 p-4 space-y-2.5 text-left">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-sand">Avance del grupo</span>
              <span className="font-bold text-gold-bright tabular-nums">
                {groupDone} / {groupTotal}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: groupPct / 100 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="h-full origin-left rounded-full bg-gradient-to-r from-gold-deep via-gold to-gold-bright"
              />
            </div>
            <p className="text-xs text-sand/75">
              Esperando a que el administrador cierre la encuesta.
            </p>
          </div>

          <SecondaryButton
            fullWidth
            onClick={() => setShowOverview(true)}
          >
            <EditIcon className="h-4 w-4" />
            Editar respuestas
          </SecondaryButton>
        </GalaCard>
      </motion.div>
    );
  }

  // Category overview list
  if (showOverview || !currentCategory) {
    return (
      <div className="mx-auto w-full max-w-lg space-y-4">
        <GalaCard highlight className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-bold text-gold-bright">
                Tus categorías
              </h1>
              <p className="text-sm text-sand tabular-nums">
                {completedCount} de {totalCategories} enviadas
              </p>
            </div>
            {allCompleted && (
              <SecondaryButton
                size="sm"
                onClick={() => {
                  setShowOverview(false);
                  setSelectedCategoryId(null);
                }}
              >
                Listo
              </SecondaryButton>
            )}
          </div>

          <div className="space-y-2">
            {categories.map((cat, idx) => {
              const done = submittedSet.has(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId(cat.id);
                    setShowOverview(false);
                  }}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-gold/25 bg-obsidian/65 px-3.5 py-2.5 text-left transition-colors hover:border-gold/55 hover:bg-velvet/90"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                      done
                        ? 'bg-emerald-soft/20 text-emerald-soft border border-emerald-soft/45'
                        : 'bg-gold/12 text-gold-bright border border-gold/30'
                    }`}
                  >
                    {done ? <CheckIcon className="h-4 w-4" /> : idx + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ivory">
                    {cat.name}
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-sand">
                    {done ? 'Editar' : 'Pendiente'}
                  </span>
                  <ChevronRightIcon className="h-4 w-4 shrink-0 text-gold/70" />
                </button>
              );
            })}
          </div>
        </GalaCard>
      </div>
    );
  }

  const alreadySubmitted = submittedSet.has(currentCategory.id);

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 pb-24">
      {/* Progress bar & navigation */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.1em]">
          <span className="text-gold-bright tabular-nums">
            Categoría {currentIndex + 1} de {categories.length}
          </span>
          <button
            type="button"
            onClick={() => setShowOverview(true)}
            className="min-h-[36px] px-2 text-sand underline underline-offset-4 hover:text-gold-bright tabular-nums"
          >
            {completedCount}/{totalCategories} listas
          </button>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
          <motion.div
            animate={{ scaleX: progressPct / 100 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="h-full origin-left rounded-full bg-gradient-to-r from-gold-deep via-gold to-gold-bright"
          />
        </div>
      </div>

      {justSavedMsg && <InlineAlert tone="success">{justSavedMsg}</InlineAlert>}

      {/* Category title & podium slots */}
      <GalaCard highlight className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-sand">
                Elige 3 personas distintas
              </span>
              {alreadySubmitted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-soft/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-emerald-soft">
                  <CheckIcon className="h-3 w-3" />
                  Enviada
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-[26px] font-bold leading-snug text-gold-gradient">
              {currentCategory.name}
            </h1>
          </div>
        </div>

        {/* Podium slots */}
        <div className="grid grid-cols-3 gap-2">
          {([0, 1, 2] as const).map((slotIdx) => {
            const pickId = draft[slotIdx];
            const picked = pickId ? participantMap.get(pickId) : null;
            const isActive = activeSlot === slotIdx;
            const pts = SURVEY_POINTS[slotIdx];
            const borderTone = isActive
              ? 'border-gold-bright bg-gold/18 shadow-[0_0_0_1px_rgba(246,220,154,0.4)]'
              : picked
                ? 'border-gold/40 bg-obsidian/80'
                : 'border-dashed border-gold/30 bg-obsidian/45';

            return (
              <button
                key={slotIdx}
                type="button"
                onClick={() => {
                  if (picked && isActive) {
                    handleClearSlot(slotIdx);
                  } else {
                    setActiveSlot(slotIdx);
                  }
                }}
                aria-pressed={isActive}
                className={`flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-2 text-center transition-colors ${borderTone}`}
              >
                <div className="flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-gold-bright">
                  <span>{getSlotLabel(slotIdx)}</span>
                  <span className="text-sand font-semibold">· {pts}p</span>
                </div>

                {picked ? (
                  <>
                    <Avatar src={picked.thumb || picked.photo} name={picked.name} size="sm" />
                    <span className="w-full truncate text-xs font-semibold text-ivory">
                      {picked.name}
                    </span>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1 py-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-gold/40 text-gold/70 font-bold text-sm">
                      {slotIdx + 1}
                    </div>
                    <span className="text-[11px] font-medium text-sand/75">
                      {isActive ? 'Elige abajo' : 'Tocar'}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-sand/85 text-center">
          Tocando un candidato se asigna a{' '}
          <strong className="text-gold-bright">
            {getSlotLabel(activeSlot)} ({SURVEY_POINTS[activeSlot]} pts)
          </strong>
          . Puedes elegirse a ti mismo.
        </p>

        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </GalaCard>

      {/* Candidate search & grid */}
      <GalaCard className="space-y-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sand/65" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar candidato…"
            aria-label="Buscar candidato"
            className="min-h-[48px] w-full rounded-2xl border border-gold/30 bg-obsidian/80 pl-10 pr-4 text-sm text-ivory placeholder:text-sand/45 focus:border-gold-bright focus:outline-none"
          />
        </div>

        {filteredCandidates.length === 0 ? (
          <p className="py-6 text-center text-sm text-sand">
            No encontramos participantes con ese nombre.
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
            {filteredCandidates.map((person) => {
              const slotPos = draft.indexOf(person.id);
              const isPicked = slotPos !== -1;

              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => handleToggleCandidate(person.id)}
                  className={`relative flex min-h-[108px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-2 text-center transition-transform active:scale-[0.96] ${
                    isPicked
                      ? 'border-gold-bright bg-gold/18 shadow-[0_0_20px_-6px_rgba(232,195,106,0.45)]'
                      : 'border-white/10 bg-obsidian/65 hover:border-gold/40'
                  }`}
                >
                  {isPicked && (
                    <span className="absolute right-1.5 top-1.5 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-gold-bright px-1 text-[11px] font-black text-obsidian shadow">
                      {slotPos + 1}°
                    </span>
                  )}
                  {person.isNew && (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-wine-bright px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-ivory">
                      Nuevo
                    </span>
                  )}
                  <Avatar
                    src={person.thumb || person.photo}
                    name={person.name}
                    size="md"
                    ring={isPicked}
                  />
                  <span className="w-full truncate text-xs font-semibold text-ivory">
                    {person.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </GalaCard>

      {/* Sticky action footer */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gold/25 bg-obsidian/92 px-3 pt-2.5 backdrop-blur-md safe-bottom">
        <div className="mx-auto flex w-full max-w-lg items-center gap-2">
          <SecondaryButton
            size="md"
            disabled={currentIndex <= 0 || busy}
            aria-label="Categoría anterior"
            onClick={() => {
              if (currentIndex > 0) {
                setSelectedCategoryId(categories[currentIndex - 1].id);
              }
            }}
            className="shrink-0 px-3"
          >
            <ChevronLeftIcon className="h-5 w-5" />
          </SecondaryButton>

          <GoldButton
            size="lg"
            fullWidth
            disabled={!isDraftComplete || busy}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {busy
              ? 'Guardando…'
              : alreadySubmitted
                ? 'Actualizar nominación'
                : 'Confirmar y seguir'}
          </GoldButton>

          <SecondaryButton
            size="md"
            disabled={currentIndex >= categories.length - 1 || busy}
            aria-label="Siguiente categoría"
            onClick={() => {
              if (currentIndex < categories.length - 1) {
                setSelectedCategoryId(categories[currentIndex + 1].id);
              }
            }}
            className="shrink-0 px-3"
          >
            <ChevronRightIcon className="h-5 w-5" />
          </SecondaryButton>
        </div>
      </div>
    </div>
  );
}
