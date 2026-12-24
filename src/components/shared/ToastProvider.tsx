"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from "react";
import { LANG_UPDATED_EVENT, readStoredLang, type Lang } from "@/lib/store-client-state";
import {
  addToastToQueue,
  applyToastHoldTransition,
  DEFAULT_MAX_TOASTS,
  getToastDurationMs,
  removeToastFromQueue,
  toastCopy,
  type ToastAction,
  type ToastItem,
  type ToastKind,
  type ToastTimerHoldState,
} from "@/lib/toast-copy";
import styles from "./ToastProvider.module.css";

export type ShowToastOptions = {
  kind: ToastKind;
  message: string;
  action?: ToastAction;
};

export type ToastContextValue = {
  showToast: (options: ShowToastOptions) => void;
  success: (message: string, options?: { action?: ToastAction }) => void;
  error: (message: string, options?: { action?: ToastAction }) => void;
  info: (message: string, options?: { action?: ToastAction }) => void;
  dismiss: (id: string) => void;
  dismissAll: () => void;
};

const noop = () => {};

const fallbackToastContext: ToastContextValue = {
  showToast: noop,
  success: noop,
  error: noop,
  info: noop,
  dismiss: noop,
  dismissAll: noop,
};

const ToastContext = createContext<ToastContextValue>(fallbackToastContext);

type TimerEntry = ToastTimerHoldState & {
  timeoutId: ReturnType<typeof setTimeout> | null;
};

function ToastIcon({ kind }: { kind: ToastKind }) {
  if (kind === "success") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m20 6-11 11-5-5" />
      </svg>
    );
  }
  if (kind === "error") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5" />
        <path d="M12 16.5h.01" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 7.5h.01" />
    </svg>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lang, setLang] = useState<Lang>("ar");
  const counterRef = useRef(0);
  const queueRef = useRef<ToastItem[]>([]);
  const timersRef = useRef<Map<string, TimerEntry>>(new Map());

  useEffect(() => {
    const resolveDocLang = (): Lang => {
      if (typeof document !== "undefined" && document.documentElement.lang === "en") return "en";
      if (typeof document !== "undefined" && document.documentElement.lang === "ar") return "ar";
      if (typeof window !== "undefined" && window.location?.pathname?.startsWith("/admin")) {
        try {
          return localStorage.getItem("chocolana-admin-language") === "en" ? "en" : "ar";
        } catch {
          return "ar";
        }
      }
      return readStoredLang();
    };

    const syncLang = () => setLang(resolveDocLang());
    syncLang();

    window.addEventListener("storage", syncLang);
    window.addEventListener(LANG_UPDATED_EVENT, syncLang);

    const observer =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(syncLang)
        : null;
    if (observer && typeof document !== "undefined") {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["lang", "dir"],
      });
    }

    return () => {
      window.removeEventListener("storage", syncLang);
      window.removeEventListener(LANG_UPDATED_EVENT, syncLang);
      observer?.disconnect();
    };
  }, []);

  const clearTimer = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (entry?.timeoutId !== null && entry?.timeoutId !== undefined) {
      clearTimeout(entry.timeoutId);
    }
    timersRef.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      clearTimer(id);
      const next = removeToastFromQueue(queueRef.current, id);
      queueRef.current = next;
      setToasts(next);
    },
    [clearTimer],
  );

  const dismissAll = useCallback(() => {
    timersRef.current.forEach((entry) => {
      if (entry.timeoutId !== null) clearTimeout(entry.timeoutId);
    });
    timersRef.current.clear();
    queueRef.current = [];
    setToasts([]);
  }, []);

  const scheduleTimer = useCallback(
    (id: string, durationMs: number) => {
      const existing = timersRef.current.get(id);
      const hovered = existing?.hovered ?? false;
      const focused = existing?.focused ?? false;
      clearTimer(id);

      const startedAt = Date.now();
      const held = hovered || focused;
      const timeoutId = held
        ? null
        : setTimeout(() => {
            dismiss(id);
          }, durationMs);

      timersRef.current.set(id, {
        timeoutId,
        startedAt,
        remainingMs: durationMs,
        paused: held,
        hovered,
        focused,
      });
    },
    [clearTimer, dismiss],
  );

  const updateHold = useCallback(
    (id: string, patch: Partial<Pick<ToastTimerHoldState, "hovered" | "focused">>) => {
      const entry = timersRef.current.get(id);
      if (!entry) return;
      const { nextState, action } = applyToastHoldTransition(entry, patch, Date.now());
      if (action === "pause" && entry.timeoutId !== null) {
        clearTimeout(entry.timeoutId);
      }
      let nextTimeoutId = action === "pause" ? null : entry.timeoutId;
      if (action === "resume") {
        nextTimeoutId = setTimeout(() => {
          dismiss(id);
        }, nextState.remainingMs);
      }
      timersRef.current.set(id, {
        ...nextState,
        timeoutId: nextTimeoutId,
      });
    },
    [dismiss],
  );

  const showToast = useCallback(
    ({ kind, message, action }: ShowToastOptions) => {
      const cleanMessage = message.trim();
      if (!cleanMessage) return;
      const nextId = `toast-${++counterRef.current}`;
      const durationMs = getToastDurationMs(kind);
      const res = addToastToQueue(
        queueRef.current,
        { id: nextId, kind, message: cleanMessage, action },
        DEFAULT_MAX_TOASTS,
      );
      queueRef.current = res.nextQueue;
      setToasts(res.nextQueue);

      res.evictedIds.forEach((id) => clearTimer(id));
      scheduleTimer(res.activeId, durationMs);
    },
    [clearTimer, scheduleTimer],
  );

  useEffect(() => {
    if (!toasts.length) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const newest = toasts[toasts.length - 1];
        if (newest) dismiss(newest.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toasts, dismiss]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((entry) => {
        if (entry.timeoutId !== null) clearTimeout(entry.timeoutId);
      });
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      success: (message, options) => showToast({ kind: "success", message, action: options?.action }),
      error: (message, options) => showToast({ kind: "error", message, action: options?.action }),
      info: (message, options) => showToast({ kind: "info", message, action: options?.action }),
      dismiss,
      dismissAll,
    }),
    [dismiss, dismissAll, showToast],
  );

  const politeToasts = toasts.filter((t) => t.kind !== "error");
  const alertToasts = toasts.filter((t) => t.kind === "error");
  const dir = lang === "ar" ? "rtl" : "ltr";

  const renderToast = (item: ToastItem, semanticRole?: "alert") => {
    const kindClass =
      item.kind === "success"
        ? styles.toastSuccess
        : item.kind === "error"
          ? styles.toastError
          : styles.toastInfo;

    const handleBlur = (e: FocusEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        updateHold(item.id, { focused: false });
      }
    };

    return (
      <div
        key={item.id}
        {...(semanticRole ? { role: semanticRole } : {})}
        className={`${styles.toast} ${kindClass}`}
        onMouseEnter={() => updateHold(item.id, { hovered: true })}
        onMouseLeave={() => updateHold(item.id, { hovered: false })}
        onFocusCapture={() => updateHold(item.id, { focused: true })}
        onBlurCapture={handleBlur}
      >
        <span className={styles.iconBadge}>
          <ToastIcon kind={item.kind} />
        </span>
        <span className={styles.message}>{item.message}</span>
        {item.action && (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => {
              item.action?.onClick();
              dismiss(item.id);
            }}
          >
            {item.action.label}
          </button>
        )}
        <button
          type="button"
          className={styles.closeBtn}
          aria-label={toastCopy.close[lang]}
          onClick={() => dismiss(item.id)}
        >
          ×
        </button>
      </div>
    );
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={styles.viewport} dir={dir}>
        <div className={styles.region} aria-live="polite" aria-relevant="additions text">
          {politeToasts.map((item) => renderToast(item))}
        </div>
        <div className={styles.region}>
          {alertToasts.map((item) => renderToast(item, "alert"))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
