import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export interface ToastContextValue {
  toastMessage: string | null;
  showToast: (msg: string) => void;
  clearToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_DURATION_MS = 2600;
const DUPLICATE_SUPPRESS_MS = 500;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastShownRef = useRef<{ msg: string; at: number } | null>(null);

  const clearToast = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToastMessage(null);
  }, []);

  // BUG-23 FIX: Suppress rapid duplicate identical toasts and always clean up timer on unmount
  const showToast = useCallback((msg: string) => {
    const trimmed = msg.trim();
    if (!trimmed) return;
    const now = Date.now();
    if (
      lastShownRef.current &&
      lastShownRef.current.msg === trimmed &&
      now - lastShownRef.current.at < DUPLICATE_SUPPRESS_MS
    ) {
      return;
    }
    lastShownRef.current = { msg: trimmed, at: now };
    setToastMessage(trimmed);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setToastMessage(null);
    }, TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({ toastMessage, showToast, clearToast }),
    [toastMessage, showToast, clearToast],
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
