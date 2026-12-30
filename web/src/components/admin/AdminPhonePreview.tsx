import type { ReactNode } from 'react';
import type { PublicParticipant, Snapshot } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import { PhotoFill } from '../ui/GalaUI';

function Title({ children }: { children: ReactNode }) {
  return <div className="font-display px-2.5 pb-1.5 pt-3 text-xl leading-[1.1]">{children}</div>;
}

function Band({ children, tone }: { children: ReactNode; tone: string }) {
  return <div className={`px-2.5 py-1 text-[11px] font-extrabold ${tone}`}>{children}</div>;
}

function Waiting({ children }: { children: ReactNode }) {
  return (
    <div className="burst flex h-64 items-center justify-center px-3">
      <div className="font-display bg-black px-3 py-6 text-center text-xl leading-[1.15] shadow-[6px_6px_0_#ffe600]">
        {children}
      </div>
    </div>
  );
}

function Rows({ people, pending = 0 }: { people: PublicParticipant[]; pending?: number }) {
  return (
    <div className="space-y-0.5 pt-0.5">
      {people.map((person) => (
        <div key={person.id} className="flex h-12 items-center gap-2.5 bg-white text-black">
          <span className="relative h-full w-12 shrink-0">
            <PhotoFill src={person.thumb || person.photo} name={person.name} className="inset-0 h-full w-full !text-base" />
          </span>
          <span className="font-display min-w-0 truncate text-base">{person.name}</span>
        </div>
      ))}
      {Array.from({ length: pending }, (_, i) => (
        <div
          key={`pending-${i}`}
          className="font-display flex h-12 items-center justify-center border border-dashed border-gold/40 text-gold"
        >
          ?
        </div>
      ))}
    </div>
  );
}

function Winners({ people }: { people: PublicParticipant[] }) {
  return (
    <>
      <div className="burst flex items-center justify-center gap-3 px-3 py-5">
        {people.map((person) => (
          <span key={person.id} className={`-rotate-2 bg-white p-1.5 ${people.length > 1 ? 'w-[44%]' : 'w-[68%]'}`}>
            <span className="relative block aspect-square">
              <PhotoFill src={person.photo || person.thumb} name={person.name} />
            </span>
          </span>
        ))}
      </div>
      <div className="font-display bg-gold px-2 py-1.5 text-center text-2xl leading-[1.1] text-black">
        {people.map((p) => p.name).join(' y ')}
      </div>
    </>
  );
}

function screenFor(snapshot: Snapshot): ReactNode {
  const { phase, current } = snapshot;
  const title = current ? <CategoryName name={current.name} animated={false} /> : null;

  switch (phase) {
    case 'LOBBY': {
      const people = snapshot.admin?.participants.filter((p) => p.active) ?? [];
      return (
        <>
          <Title>La premiación está por comenzar</Title>
          <Band tone="bg-cyan text-black">{people.length} listos</Band>
          <div className="grid grid-cols-4 gap-0.5 pt-0.5">
            {people.slice(0, 16).map((p) => (
              <span key={p.id} className="relative aspect-[3/4]">
                <PhotoFill src={p.thumb || p.photo} name={p.name} className="inset-0 h-full w-full !text-sm" />
              </span>
            ))}
          </div>
        </>
      );
    }
    case 'ENCUESTA':
      return (
        <>
          <Title>Encuesta abierta</Title>
          <Band tone="bg-pink text-white">Cada quien toca tres, en orden</Band>
          <div className="grid grid-cols-3 gap-0.5 pt-0.5 text-center text-black">
            {['1º', '2º', '3º'].map((place, i) => (
              <div key={place} className={`font-display py-8 text-3xl ${['bg-gold', 'bg-cyan', 'bg-pink'][i]}`}>
                {place}
              </div>
            ))}
          </div>
        </>
      );
    case 'REVISION':
      return <Waiting>El jurado está revisando los votos</Waiting>;
    case 'FINAL.PRESENTACION':
      return (
        <>
          <Title>{title}</Title>
          <Band tone="bg-gold text-black">Finalistas</Band>
          <Rows
            people={current?.finalists ?? []}
            pending={Math.max(0, (current?.finalistsTotal ?? 0) - (current?.finalists.length ?? 0))}
          />
        </>
      );
    case 'FINAL.VOTANDO':
      return (
        <>
          <Title>{title}</Title>
          <Band tone="bg-cyan text-black">Vota por una sola persona</Band>
          <Rows people={current?.finalists ?? []} />
        </>
      );
    case 'FINAL.CERRADA':
      return <Waiting>Los votos están sellados</Waiting>;
    case 'FINAL.DESEMPATE':
      return (
        <>
          <Title>{title}</Title>
          <Band tone="bg-pink text-white">¡Empate! Batalla de toques</Band>
          <Rows people={snapshot.admin?.tiebreak?.contenders ?? []} />
        </>
      );
    case 'FINAL.REVELADO':
      return (
        <>
          <Title>{title}</Title>
          <Band tone="bg-cyan text-black">Ganador oficial</Band>
          <Winners people={snapshot.revealed?.winners ?? []} />
        </>
      );
    case 'FIN':
      return (
        <>
          <Title>Galería de ganadores</Title>
          <Band tone="bg-pink text-white">{snapshot.gallery?.length ?? 0} premios</Band>
          <div className="grid grid-cols-3 gap-0.5 pt-0.5">
            {(snapshot.gallery ?? []).slice(0, 12).map((item) => (
              <span key={item.categoryId} className="relative aspect-square">
                <PhotoFill
                  src={item.winners[0]?.thumb || item.winners[0]?.photo}
                  name={item.winners[0]?.name ?? '?'}
                  className="inset-0 h-full w-full !text-base"
                />
              </span>
            ))}
          </div>
        </>
      );
  }
}

/**
 * Espejo en miniatura de lo que ven los invitados. Se encoge cuando hay gente
 * pendiente, para que los nombres queden a la vista debajo sin desplazarse.
 */
export function AdminPhonePreview({ snapshot, compact }: { snapshot: Snapshot; compact: boolean }) {
  const size = compact
    ? '[zoom:0.82] [@media(max-height:860px)]:[zoom:0.54]'
    : '[@media(max-height:760px)]:[zoom:0.82]';
  return (
    <div
      aria-hidden="true"
      data-testid="vista-celular"
      className={`mx-auto w-[250px] shrink-0 overflow-hidden rounded-[26px] border-8 border-[#333] bg-black pb-2 ${size}`}
    >
      <div className="max-h-[360px] overflow-hidden">{screenFor(snapshot)}</div>
    </div>
  );
}
