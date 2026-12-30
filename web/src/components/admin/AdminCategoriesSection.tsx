import { useState, type FormEvent } from 'react';
import {
  DEFAULT_FINALISTS_COUNT,
  MAX_FINALISTS,
  MIN_FINALISTS_COUNT,
  NOMINEE_RULES,
  NOMINEE_RULE_LABELS,
  VOTER_GROUPS,
  VOTER_GROUP_LABELS,
  VOTER_GROUP_SHORT_LABELS,
  type NomineesRule,
  type Phase,
  type VoterGroup,
} from '../../../../shared/constants';
import type { AdminCategory, AdminCategoryStatus } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import {
  ConfirmModal,
  DangerButton,
  GalaCard,
  GoldButton,
  InlineAlert,
  Modal,
  SecondaryButton,
} from '../ui/GalaUI';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EditIcon,
  PlusIcon,
  TrashIcon,
} from '../ui/Icons';
import type { AdminCommandDraft } from './AdminControlSection';

const STATUS_LABELS: Record<AdminCategoryStatus, string> = {
  completed: 'Premiada',
  current: 'Activa',
  pending: 'Pendiente',
  no_finalists: 'Sin finalistas',
  disabled: 'Desactivada',
};

interface AdminCategoriesSectionProps {
  phase: Phase;
  categories: AdminCategory[];
  busy: boolean;
  onCommand: (cmd: AdminCommandDraft) => Promise<boolean>;
}

interface FormState {
  categoryId: string | null;
  name: string;
  description: string;
  voters: VoterGroup;
  nominees: NomineesRule;
  finalistsCount: number;
  enabled: boolean;
}

const EMPTY_FORM: FormState = {
  categoryId: null,
  name: '',
  description: '',
  voters: 'todos',
  nominees: 'todos',
  finalistsCount: DEFAULT_FINALISTS_COUNT,
  enabled: true,
};

export function AdminCategoriesSection({
  phase,
  categories,
  busy,
  onCommand,
}: AdminCategoriesSectionProps) {
  const canEdit = phase === 'LOBBY';
  const [modalForm, setModalForm] = useState<FormState | null>(null);
  const [deleting, setDeleting] = useState<AdminCategory | null>(null);

  const openAdd = () => setModalForm({ ...EMPTY_FORM });
  const openEdit = (cat: AdminCategory) =>
    setModalForm({
      categoryId: cat.id,
      name: cat.name,
      description: cat.description ?? '',
      voters: cat.voters,
      nominees: cat.nominees,
      finalistsCount: cat.finalistsCount,
      enabled: cat.enabled,
    });

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalForm) return;
    const cleanName = modalForm.name.trim();
    if (cleanName.length < 2) return;
    const cleanDescription = modalForm.description.trim().slice(0, 300);
    const clampedCount = Math.max(
      MIN_FINALISTS_COUNT,
      Math.min(MAX_FINALISTS, modalForm.finalistsCount),
    );

    const ok = modalForm.categoryId
      ? await onCommand({
          type: 'category:update',
          categoryId: modalForm.categoryId,
          name: cleanName,
          description: cleanDescription,
          voters: modalForm.voters,
          nominees: modalForm.nominees,
          finalistsCount: clampedCount,
          enabled: modalForm.enabled,
        })
      : await onCommand({
          type: 'category:add',
          name: cleanName,
          description: cleanDescription,
          voters: modalForm.voters,
          nominees: modalForm.nominees,
          finalistsCount: clampedCount,
        });

    if (ok) setModalForm(null);
  };

  return (
    <div className="space-y-4">
      <GalaCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h3 className="font-display text-lg font-bold text-gold-bright">
              Categorías ({categories.length})
            </h3>
            <p className="text-xs text-sand">
              El grupo votante solo es visible en este panel de administración.
            </p>
          </div>
          <GoldButton size="sm" disabled={!canEdit || busy} onClick={openAdd}>
            <PlusIcon className="h-4 w-4" />
            Agregar
          </GoldButton>
        </div>

        {!canEdit && (
          <InlineAlert tone="warning">
            Las categorías solo se pueden editar en el lobby antes de iniciar la encuesta.
          </InlineAlert>
        )}

        <div className="space-y-2.5">
          {categories.map((cat, idx) => (
            <div
              key={cat.id}
              className={`rounded-2xl border p-3.5 space-y-2.5 ${
                cat.enabled
                  ? 'border-gold/22 bg-obsidian/65'
                  : 'border-white/10 bg-obsidian/35 opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-gold-bright tabular-nums">
                      #{idx + 1}
                    </span>
                    <span className="font-display text-base font-bold text-ivory">
                      <CategoryName
                        name={cat.name}
                        appearance="dark"
                        delay={-((idx % 6) * 0.42)}
                      />
                    </span>
                    <span className="rounded-full border border-gold/25 bg-velvet/80 px-2 py-0.5 text-[10px] font-bold uppercase text-gold-bright">
                      {VOTER_GROUP_SHORT_LABELS[cat.voters]}
                    </span>
                    <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-sand">
                      {STATUS_LABELS[cat.status]}
                    </span>
                  </div>
                  {cat.description && (
                    <p className="text-xs leading-relaxed text-sand">{cat.description}</p>
                  )}
                  <p className="text-xs text-sand tabular-nums">
                    Finalistas: {cat.finalistsCount} · Nominables:{' '}
                    {cat.nominees === 'todos' ? 'Todos' : 'Solo el grupo'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <SecondaryButton
                  size="sm"
                  disabled={!canEdit || busy || idx === 0}
                  onClick={() =>
                    void onCommand({
                      type: 'category:move',
                      categoryId: cat.id,
                      direction: 'up',
                    })
                  }
                  aria-label={`Subir ${cat.name}`}
                >
                  <ArrowUpIcon className="h-4 w-4" />
                </SecondaryButton>
                <SecondaryButton
                  size="sm"
                  disabled={!canEdit || busy || idx === categories.length - 1}
                  onClick={() =>
                    void onCommand({
                      type: 'category:move',
                      categoryId: cat.id,
                      direction: 'down',
                    })
                  }
                  aria-label={`Bajar ${cat.name}`}
                >
                  <ArrowDownIcon className="h-4 w-4" />
                </SecondaryButton>
                <SecondaryButton
                  size="sm"
                  disabled={!canEdit || busy}
                  onClick={() => openEdit(cat)}
                >
                  <EditIcon className="h-3.5 w-3.5" />
                  Editar
                </SecondaryButton>
                <DangerButton
                  size="sm"
                  disabled={!canEdit || busy}
                  onClick={() => setDeleting(cat)}
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                  Borrar
                </DangerButton>
              </div>
            </div>
          ))}
        </div>
      </GalaCard>

      {/* Add / Edit modal */}
      <Modal
        open={modalForm !== null}
        title={modalForm?.categoryId ? 'Editar categoría' : 'Nueva categoría'}
        onClose={() => setModalForm(null)}
      >
        {modalForm && (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div>
              <label htmlFor="cat-name" className="mb-1.5 block text-sm font-semibold text-ivory">
                Nombre de la categoría
              </label>
              <input
                id="cat-name"
                type="text"
                maxLength={80}
                required
                value={modalForm.name}
                onChange={(e) => setModalForm({ ...modalForm, name: e.target.value })}
                placeholder="Ej. El / La alma de la fiesta"
                className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-base text-ivory"
              />
            </div>

            <div>
              <label htmlFor="cat-description" className="mb-1.5 block text-sm font-semibold text-ivory">
                Descripción{' '}
                <span className="font-normal text-sand">
                  (se muestra con el botón ?)
                </span>
              </label>
              <textarea
                id="cat-description"
                rows={3}
                maxLength={300}
                value={modalForm.description}
                onChange={(e) => setModalForm({ ...modalForm, description: e.target.value })}
                placeholder="Ej. Si no ha llegado, el ambiente no prende; donde entra, se arma la rumba."
                className="min-h-[88px] w-full resize-y rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 py-2.5 text-sm leading-relaxed text-ivory"
              />
              <p className="mt-1 text-right text-[11px] text-sand tabular-nums">
                {modalForm.description.length}/300
              </p>
            </div>

            <div>
              <label htmlFor="cat-voters" className="mb-1.5 block text-sm font-semibold text-ivory">
                ¿Quién vota en la final?
              </label>
              <select
                id="cat-voters"
                value={modalForm.voters}
                onChange={(e) =>
                  setModalForm({ ...modalForm, voters: e.target.value as VoterGroup })
                }
                className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-sm text-ivory"
              >
                {VOTER_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {VOTER_GROUP_LABELS[g]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cat-nominees" className="mb-1.5 block text-sm font-semibold text-ivory">
                ¿Quién puede ser nominado?
              </label>
              <select
                id="cat-nominees"
                value={modalForm.nominees}
                onChange={(e) =>
                  setModalForm({ ...modalForm, nominees: e.target.value as NomineesRule })
                }
                className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-sm text-ivory"
              >
                {NOMINEE_RULES.map((r) => (
                  <option key={r} value={r}>
                    {NOMINEE_RULE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cat-count" className="mb-1.5 block text-sm font-semibold text-ivory">
                Cantidad de finalistas (1–8)
              </label>
              <input
                id="cat-count"
                type="number"
                min={MIN_FINALISTS_COUNT}
                max={MAX_FINALISTS}
                value={modalForm.finalistsCount}
                onChange={(e) =>
                  setModalForm({
                    ...modalForm,
                    finalistsCount: Number.parseInt(e.target.value, 10) || DEFAULT_FINALISTS_COUNT,
                  })
                }
                className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-center text-lg font-bold text-ivory tabular-nums"
              />
            </div>

            {modalForm.categoryId && (
              <label className="flex min-h-[48px] items-center gap-3 rounded-xl border border-gold/25 bg-obsidian/60 px-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={modalForm.enabled}
                  onChange={(e) => setModalForm({ ...modalForm, enabled: e.target.checked })}
                  className="h-5 w-5 accent-gold"
                />
                <span className="text-sm font-semibold text-ivory">Categoría habilitada</span>
              </label>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <SecondaryButton onClick={() => setModalForm(null)} fullWidth>
                Cancelar
              </SecondaryButton>
              <GoldButton type="submit" disabled={busy || modalForm.name.trim().length < 2} fullWidth>
                Guardar
              </GoldButton>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete confirm */}
      <ConfirmModal
        open={deleting !== null}
        title={`¿Borrar "${deleting?.name ?? ''}"?`}
        description="Esta categoría se eliminará del evento antes de iniciar la encuesta."
        confirmLabel="Sí, borrar"
        danger
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          const id = deleting.id;
          setDeleting(null);
          void onCommand({ type: 'category:delete', categoryId: id });
        }}
      />
    </div>
  );
}
