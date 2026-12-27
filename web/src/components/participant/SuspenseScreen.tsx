import { motion } from 'motion/react';
import { GalaCard } from '../ui/GalaUI';
import { LockIcon, SparklesIcon } from '../ui/Icons';

export function SuspenseScreen({
  eyebrow,
  title,
  message,
  icon = 'sparkles',
}: {
  eyebrow: string;
  title: string;
  message: string;
  icon?: 'sparkles' | 'lock';
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-md py-6"
    >
      <GalaCard highlight className="relative overflow-hidden py-10 px-6 text-center space-y-5">
        <motion.div
          animate={{ opacity: [0.72, 1, 0.72], scale: [0.97, 1.03, 0.97] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-gold/55 bg-gradient-to-br from-gold/25 via-velvet to-wine/60 text-gold-bright shadow-[0_0_40px_rgba(232,195,106,0.3)]"
        >
          {icon === 'lock' ? (
            <LockIcon className="h-9 w-9" />
          ) : (
            <SparklesIcon className="h-9 w-9" />
          )}
        </motion.div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-gold-bright/90">
            {eyebrow}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-gold-gradient">
            {title}
          </h1>
          <p className="mx-auto max-w-xs text-[15px] leading-relaxed text-sand">
            {message}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2 pt-1" aria-hidden="true">
          {[0, 1, 2].map((idx) => (
            <motion.span
              key={idx}
              animate={{ opacity: [0.25, 1, 0.25], y: [0, -3, 0] }}
              transition={{
                duration: 1.4,
                repeat: Infinity,
                delay: idx * 0.22,
                ease: 'easeInOut',
              }}
              className="h-2 w-2 rounded-full bg-gold-bright"
            />
          ))}
        </div>
      </GalaCard>
    </motion.div>
  );
}
