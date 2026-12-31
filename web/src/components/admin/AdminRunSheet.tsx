import type { Phase } from '../../../../shared/constants';
import type { AdminSnapshot } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import { CheckIcon } from '../ui/Icons';

const STAGE_OF_PHASE: Record<Phase, number> = {
  LOBBY: 0,
  ENCUESTA: 1,
  REVISION: 2,
  'FINAL.PRESENTACION': 3,
  'FINAL.VOTANDO': 3,
  'FINAL.CERRADA': 3,
  'FINAL.DESEMPATE': 3,
  'FINAL.REVELADO': 3,
  FIN: 4,
};

/** La noche en orden: en qué etapa va y qué premios ya se entregaron. */
export function AdminRunSheet({ phase, admin }: { phase: Phase; admin: AdminSnapshot }) {
  const stage = STAGE_OF_PHASE[phase];
  const active = admin.participants.filter((p) => p.active);
  const connected = active.filter((p) => p.connected).length;
  const noPhone = active.filter((p) => p.noPhone).length;
  const names = new Map(admin.participants.map((p) => [p.id, p.name]));
  const awarded = admin.categories
    .filter((c) => c.status === 'completed' || c.activeWinnerIds.length > 0)
    .sort((a, b) => b.position - a.position);
  const total = admin.categories.filter((c) => c.enabled).length;

  const stages = [
    {
      title: 'Llegada',
      detail: `${active.length} registrados, ${connected} conectados${noPhone ? `, ${noPhone} sin celular` : ''}`,
    },
    {
      title: 'Encuesta',
      detail:
        stage >= 1
          ? `${admin.surveyStats.completed} de ${admin.surveyStats.totalActive} la terminaron`
          : `${total} categorías`,
    },
    { title: 'Revisar finalistas', detail: 'Antes de premiar' },
    { title: 'Premiación', detail: `${awarded.length} de ${total} premios entregados` },
    { title: 'Cierre', detail: 'Galería y resultados' },
  ];

  return (
    <div className="space-y-1">
      <p className="font-display pb-1 text-xl">La noche</p>
      <ol className="space-y-1">
        {stages.map((item, index) => {
          const done = index < stage;
          const now = index === stage;
          return (
            <li key={item.title} aria-current={now ? 'step' : undefined}>
              <div className="flex items-center gap-3 py-1.5">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-extrabold ${
                    done
                      ? 'border-emerald-soft bg-emerald-soft text-black'
                      : now
                        ? 'border-gold bg-gold text-black'
                        : 'border-white/25 text-sand'
                  }`}
                >
                  {done ? <CheckIcon className="h-4 w-4" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-extrabold leading-tight">{item.title}</span>
                  <span className="block text-xs text-sand">{item.detail}</span>
                </span>
              </div>
              {index === 3 && awarded.length > 0 && (
                <ul className="ml-4 space-y-1.5 border-l-2 border-gold py-1 pl-4">
                  {awarded.map((cat) => (
                    <li key={cat.id} className="text-[13px] leading-snug">
                      <span className="block text-sand">
                        <CategoryName name={cat.name} animated={false} />
                      </span>
                      <span className="font-extrabold text-emerald-soft">
                        {cat.activeWinnerIds.map((id) => names.get(id) ?? '').join(', ')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
