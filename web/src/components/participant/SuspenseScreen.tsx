import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { LiveEllipsis, Twinkles } from '../ui/Vanity';
import { LockIcon, SparklesIcon } from '../ui/Icons';

export function SuspenseScreen({
  eyebrow,
  title,
  message,
  icon = 'sparkles',
  children,
}: {
  eyebrow: ReactNode;
  title: string;
  message: string;
  icon?: 'sparkles' | 'lock';
  children?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35 }}
      className="burst flex flex-1 flex-col items-center justify-center px-4 py-8"
    >
      <Twinkles />
      <div className="relative w-full max-w-md space-y-4 bg-black px-5 py-10 text-center shadow-[12px_12px_0_#ffe600]">
        <motion.div
          animate={{ scale: [0.94, 1.08, 0.94] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="mx-auto flex h-20 w-20 items-center justify-center text-gold"
        >
          {icon === 'lock' ? (
            <LockIcon className="rattle h-16 w-16" />
          ) : (
            <SparklesIcon className="h-16 w-16" />
          )}
        </motion.div>
        <p className="text-base font-bold text-sand">{eyebrow}</p>
        <h1 aria-label={title} className="font-display text-4xl leading-[1.08]">
          <LiveEllipsis text={title} />
        </h1>
        <p className="mx-auto max-w-xs text-base leading-relaxed text-sand">{message}</p>
        {children}
      </div>
    </motion.div>
  );
}
