import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, AlertCircle, Info, Undo2, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  duration: number;
  action?: ToastAction;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let toastSeq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'success', action?: ToastAction) => {
      const id = ++toastSeq;
      const duration = action ? 5500 : 3400;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone, duration, action }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-24 lg:bottom-6 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 pointer-events-none sm:w-auto sm:max-w-md"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className={`pointer-events-auto relative overflow-hidden flex items-center gap-2.5 px-4 py-3 rounded-sm border border-outline-strong/40 ink-shadow font-body text-body-sm ${
                toast.tone === 'success'
                  ? 'bg-primary text-on-primary'
                  : toast.tone === 'error'
                    ? 'bg-tomato text-on-tomato'
                    : 'bg-mustard-container text-on-mustard-container'
              }`}
            >
              <motion.span
                initial={{ scale: 0.5, rotate: -15 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ duration: 0.2 }}
                className="shrink-0"
              >
                {toast.tone === 'success' ? (
                  <Check className="w-4 h-4" aria-hidden="true" />
                ) : toast.tone === 'error' ? (
                  <AlertCircle className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Info className="w-4 h-4" aria-hidden="true" />
                )}
              </motion.span>
              <span className="flex-1 min-w-0 font-medium">{toast.message}</span>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action?.onClick();
                    dismiss(toast.id);
                  }}
                  className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface text-on-surface border border-outline font-mono text-mono-xs font-semibold hover:bg-mustard-container shrink-0"
                >
                  <Undo2 className="w-3 h-3" aria-hidden="true" />
                  <span>{toast.action.label}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss notification"
                className="p-0.5 opacity-80 hover:opacity-100 shrink-0 rounded-full"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <motion.span
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: toast.duration / 1000, ease: 'linear' }}
                style={{ transformOrigin: 'left center' }}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-current opacity-35"
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
