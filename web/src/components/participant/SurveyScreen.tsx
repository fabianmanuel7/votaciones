import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { SURVEY_POINTS, type ReactionEmoji } from '../../../../shared/constants';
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
import { CategoryName } from '../ui/CategoryName';
import { ReactionSelfButton } from '../ui/Reactions';
import {
  CartelHeader,
  CategoryDescriptionButton,
  GalaCard,
  GoldButton,
  InlineAlert,
  PhotoFill,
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
import { WaitingGame } from './WaitingGame';

interface SurveyScreenProps {
  me: Me;
  categories: PublicCategory[];
  participants: PublicParticipant[];
  survey?: PublicSurvey;
  onSubmitSurvey: (categoryId: string, picks: SurveyPicks) => Promise<Ack<{ version: number }>>;
  onReact: (emoji: ReactionEmoji) => void;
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

const SLOT_TONES = ['bg-gold text-black', 'bg-cyan text-black', 'bg-pink text-white'];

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
  onReact,
}: SurveyScreenProps) {
  const submittedIds = survey?.submittedCategoryIds ?? me.surveySubmittedCategoryIds ?? [];
  const submittedSet = useMemo(() => new Set(submittedIds), [submittedIds]);
  const participantMap = useMemo(
    () => new Map(participants.filter((p) => p.id !== me.id).map((p) => [p.id, p])),
    [participants, me.id],
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(() =>
    resolveInitialCategoryId(categories, submittedIds),
  );
  const [showOverview, setShowOverview] = useState(false);
  const [draft, setDraft] = useState<PartialSurveyDraft>([null, null, null]);
  const [activeSlot, setActiveSlot] = useState<0 | 1 | 2>(0);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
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
    setSearchOpen(false);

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
    // En la encuesta nadie se nomina a sí mismo.
    const sorted = participants
      .filter((p) => p.id !== me.id)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (!q) return sorted;
    return sorted.filter((p) => p.name.toLowerCase().includes(q));
  }, [participants, search, me.id]);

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

  const submitCurrentDraft = async (category: PublicCategory): Promise<boolean> => {
    if (
      draft[0] === null ||
      draft[1] === null ||
      draft[2] === null ||
      new Set(draft).size !== 3
    ) {
      setError('Elige 3 personas distintas para Top 1, Top 2 y Top 3.');
      return false;
    }
    const picks: SurveyPicks = [draft[0]!, draft[1]!, draft[2]!];
    setError(null);
    setBusy(true);
    try {
      const ack = await onSubmitSurvey(category.id, picks);
      if (!ack.ok) {
        setError(ack.message || 'No se pudo guardar tu nominación. Inténtalo de nuevo.');
        return false;
      }
      clearSurveyDraft(me.id, category.id);
      setJustSavedMsg(`Guardado: ${category.name}`);
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!currentCategory) return;
    const saved = await submitCurrentDraft(currentCategory);
    if (!saved) return;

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
  };

  // Al cambiar de categoría con las flechas, si ya hay 3 elegidas se guardan en el servidor.
  const handleNavigate = async (targetId: string | undefined) => {
    if (!currentCategory || !targetId || busy) return;
    if (isDraftComplete) {
      const picks: SurveyPicks = [draft[0]!, draft[1]!, draft[2]!];
      const saved = survey?.picks?.[currentCategory.id];
      const unchanged =
        saved !== undefined &&
        saved[0] === picks[0] &&
        saved[1] === picks[1] &&
        saved[2] === picks[2];
      if (!unchanged) {
        const savedOk = await submitCurrentDraft(currentCategory);
        if (!savedOk) return;
      }
    }
    setSelectedCategoryId(targetId);
  };

  useEffect(() => {
    if (!justSavedMsg) return;
    const t = window.setTimeout(() => setJustSavedMsg(null), 2600);
    return () => window.clearTimeout(t);
  }, [justSavedMsg]);

  const totalCategories = survey?.totalCategories ?? categories.length;
  const completedCount = survey?.submittedCount ?? submittedIds.length;

  if (categories.length === 0) {
    return (
      <div className="mx-auto w-full max-w-md p-3.5 safe-top">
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
        className="mx-auto min-h-0 w-full max-w-md flex-1 space-y-5 overflow-y-auto p-3.5 safe-top"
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
                className="h-full origin-left rounded-full bg-gold-deep"
              />
            </div>
            <p className="text-xs text-sand/75">
              Esperando a que el administrador cierre la encuesta.
            </p>
          </div>

          <ReactionSelfButton me={me} onReact={onReact} />

          <WaitingGame participants={participants} meId={me.id} />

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
      <div className="mx-auto min-h-0 w-full max-w-lg flex-1 space-y-4 overflow-y-auto p-3.5 safe-top">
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
                <div
                  key={cat.id}
                  className="flex min-h-[60px] w-full items-stretch bg-white pr-1 text-black"
                >
                  <button
                    type="button"
                    aria-label={`${done ? 'Editar' : 'Responder'} ${cat.name}`}
                    onClick={() => {
                      setSelectedCategoryId(cat.id);
                      setShowOverview(false);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 pr-2 text-left active:bg-black/5"
                  >
                    <span
                      className={`font-display flex w-12 shrink-0 items-center justify-center self-stretch text-xl tabular-nums ${
                        done ? 'bg-emerald-soft' : 'bg-gold'
                      }`}
                    >
                      {done ? <CheckIcon className="h-5 w-5" /> : idx + 1}
                    </span>
                    <span className="min-w-0 flex-1 py-2">
                      <CategoryName
                        name={cat.name}
                        appearance="white"
                        delay={-((idx % 6) * 0.42)}
                        className="font-display block text-xl leading-[1.05] break-words"
                      />
                      <span className="mt-0.5 block text-[10px] font-extrabold uppercase tracking-wide text-black/60">
                        {done ? 'Editar' : 'Pendiente'}
                      </span>
                    </span>
                    <ChevronRightIcon className="h-4 w-4 shrink-0" />
                  </button>
                  <CategoryDescriptionButton
                    name={cat.name}
                    description={cat.description}
                    compact
                    className="my-auto mr-0.5"
                  />
                </div>
              );
            })}
          </div>
        </GalaCard>
      </div>
    );
  }

  const alreadySubmitted = submittedSet.has(currentCategory.id);
  const rows = Math.min(5, Math.max(3, Math.ceil((participants.length - 1) / 4)));

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col">
      <CartelHeader
        title={<CategoryName name={currentCategory.name} />}
        description={{ name: currentCategory.name, description: currentCategory.description }}
        tone={justSavedMsg ? 'cyan' : 'pink'}
        left={justSavedMsg ?? (alreadySubmitted ? 'Ya enviada, puedes cambiarla' : 'Toca tres, en orden')}
        right={
          <>
            <button
              type="button"
              onClick={() => setShowOverview(true)}
              className="min-h-[40px] px-1 font-extrabold underline underline-offset-4 tabular-nums"
            >
              Categoría {currentIndex + 1} de {categories.length}
            </button>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSearchOpen((open) => !open);
              }}
              aria-label="Buscar por nombre"
              aria-expanded={searchOpen}
              className="flex h-10 w-10 items-center justify-center"
            >
              <SearchIcon className="h-5 w-5" />
            </button>
          </>
        }
      />

      {searchOpen && (
        <input
          type="search"
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Escribe un nombre…"
          aria-label="Buscar candidato"
          className="min-h-[48px] w-full shrink-0 bg-white px-3 text-base font-bold text-black placeholder:text-black/50"
        />
      )}

      {error && (
        <div className="shrink-0 px-1 pt-1">
          <InlineAlert tone="error">{error}</InlineAlert>
        </div>
      )}

      {/* Fotos */}
      <div className="relative min-h-0 flex-1">
        {filteredCandidates.length === 0 ? (
          <p className="py-8 text-center text-base text-sand">
            No encontramos participantes con ese nombre.
          </p>
        ) : (
          <div
            data-testid="candidatos"
            className="absolute inset-0 grid grid-cols-4 content-start gap-1 overflow-y-auto py-1"
            style={{ gridAutoRows: `max(108px, calc((100% - ${(rows + 1) * 4}px) / ${rows}))` }}
          >
            {filteredCandidates.map((person) => {
              const slotPos = draft.indexOf(person.id);
              const isPicked = slotPos !== -1;
              const tone = isPicked ? SLOT_TONES[slotPos] : 'bg-white text-black';

              return (
                <button
                  key={person.id}
                  type="button"
                  aria-pressed={isPicked}
                  onClick={() => handleToggleCandidate(person.id)}
                  className={`relative flex min-w-0 flex-col active:scale-[0.96] ${tone}`}
                >
                  <span className={`relative block min-h-0 flex-1 ${isPicked ? 'm-[5px] mb-0' : ''}`}>
                    <PhotoFill src={person.thumb || person.photo} name={person.name} />
                  </span>
                  <span className="font-display block h-6 w-full truncate px-1 text-center text-sm leading-6">
                    {person.name}
                  </span>
                  {isPicked && (
                    <span
                      className={`font-display absolute left-0 top-0 px-2 text-[23px] leading-8 ${tone}`}
                    >
                      {slotPos + 1}º
                    </span>
                  )}
                  {person.isNew && (
                    <span className="absolute right-0 top-0 bg-black px-1.5 text-[11px] font-extrabold leading-5 text-white">
                      Nuevo
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Puestos elegidos */}
      <div className="grid shrink-0 grid-cols-3 gap-1">
        {([0, 1, 2] as const).map((slotIdx) => {
          const pickId = draft[slotIdx];
          const picked = pickId ? participantMap.get(pickId) : null;
          const isActive = activeSlot === slotIdx;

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
              aria-label={`${getSlotLabel(slotIdx)}: ${picked ? picked.name : 'sin elegir'}, ${SURVEY_POINTS[slotIdx]} ${SURVEY_POINTS[slotIdx] === 1 ? 'punto' : 'puntos'}`}
              className={`font-display h-11 min-w-0 truncate px-1.5 text-lg ${
                picked ? SLOT_TONES[slotIdx] : 'bg-velvet text-sand'
              } ${isActive ? 'border-b-[6px] border-white' : ''}`}
            >
              {slotIdx + 1}º{' '}
              {picked
                ? picked.name
                : `· ${SURVEY_POINTS[slotIdx]} ${SURVEY_POINTS[slotIdx] === 1 ? 'pt' : 'pts'}`}
            </button>
          );
        })}
      </div>

      {/* Acciones */}
      <div className="flex shrink-0 items-stretch gap-1 px-1 pt-1 safe-bottom">
        <SecondaryButton
          disabled={currentIndex <= 0 || busy}
          aria-label="Categoría anterior"
          onClick={() => {
            if (currentIndex > 0) {
              void handleNavigate(categories[currentIndex - 1].id);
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
          className="min-h-[60px] !px-2 !text-2xl"
        >
          {busy
            ? 'Guardando…'
            : alreadySubmitted
              ? 'Actualizar nominación'
              : 'Confirmar y seguir'}
        </GoldButton>

        <SecondaryButton
          disabled={currentIndex >= categories.length - 1 || busy}
          aria-label="Siguiente categoría"
          onClick={() => {
            if (currentIndex < categories.length - 1) {
              void handleNavigate(categories[currentIndex + 1].id);
            }
          }}
          className="shrink-0 px-3"
        >
          <ChevronRightIcon className="h-5 w-5" />
        </SecondaryButton>
      </div>
    </div>
  );
}
