import type { CSSProperties } from 'react';

/** Destellos repartidos por las orillas del contenedor (debe tener `relative`). */
const SPOTS = [
  { top: '7%', left: '9%', size: 30, delay: 0, tone: '#ffffff' },
  { top: '13%', left: '82%', size: 22, delay: 0.7, tone: '#ffe600' },
  { top: '46%', left: '3%', size: 18, delay: 1.5, tone: '#ffe600' },
  { top: '55%', left: '91%', size: 26, delay: 0.3, tone: '#ffffff' },
  { top: '84%', left: '14%', size: 24, delay: 1.1, tone: '#ffe600' },
  { top: '88%', left: '76%', size: 32, delay: 1.9, tone: '#ffffff' },
];

export function Twinkles() {
  return (
    <>
      {SPOTS.map((spot) => (
        <span
          key={`${spot.top}-${spot.left}`}
          aria-hidden="true"
          className="twinkle"
          style={
            {
              top: spot.top,
              left: spot.left,
              '--size': `${spot.size}px`,
              '--delay': `${spot.delay}s`,
              '--tone': spot.tone,
            } as CSSProperties
          }
        />
      ))}
    </>
  );
}

/**
 * Convierte el «…» final en tres puntos que saltan. El contenedor debe llevar
 * `aria-label` con el texto original para que se lea igual.
 */
export function LiveEllipsis({ text }: { text: string }) {
  if (!text.endsWith('…')) return <>{text}</>;
  // La última palabra va junto a los puntos para que no queden solos en otra línea.
  const words = text.slice(0, -1).split(' ');
  const last = words.pop();
  return (
    <>
      {words.length > 0 && `${words.join(' ')} `}
      <span className="whitespace-nowrap">
        {last}
        <span aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="bounce-dot" style={{ animationDelay: `${i * 0.16}s` }}>
              .
            </span>
          ))}
        </span>
      </span>
    </>
  );
}
