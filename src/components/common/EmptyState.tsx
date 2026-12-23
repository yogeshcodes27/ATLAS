import type { ReactNode } from 'react';
import { motion } from 'framer-motion';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="bg-surface/80 border border-dashed border-outline-strong rounded-md p-8 sm:p-10 flex flex-col items-center text-center gap-3"
    >
      <motion.div
        whileHover={{ rotate: [-4, 4, 0], scale: 1.06 }}
        transition={{ duration: 0.28 }}
        className="w-12 h-12 rounded-full bg-mustard-container border border-outline flex items-center justify-center text-on-mustard-container ink-shadow-sm"
      >
        {icon}
      </motion.div>
      <h3 className="font-headline text-headline-md text-on-surface">{title}</h3>
      <p className="font-body text-body-sm text-on-surface-muted max-w-md">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </motion.div>
  );
}
