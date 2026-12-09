"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const DRAFT_KEY_PREFIX = "yali.draft.";

export interface StoredDraft<T> {
  data: T;
  savedAt: number;
}

export function readStoredDraft<T>(key: string | null | undefined): StoredDraft<T> | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraft<T>>;
    if (!parsed || typeof parsed !== "object" || !("data" in parsed)) return null;
    return {
      data: parsed.data as T,
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function removeStoredDraft(key: string | null | undefined): void {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors (private browsing / restricted storage)
  }
}

export function clearAllFormDrafts(): void {
  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(DRAFT_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

export interface UseFormAutoSaveOptions<T> {
  storageKey: string | null;
  values: T;
  baseline?: T;
  enabled?: boolean;
  intervalMs?: number;
  debounceMs?: number;
  hasContent?: (values: T) => boolean;
}

export interface UseFormAutoSaveResult {
  lastSavedAt: number | null;
  hasDraft: boolean;
  restoredFromDraft: boolean;
  markRestored: (restored: boolean) => void;
  clearDraft: () => void;
  saveNow: () => void;
}

export function useFormAutoSave<T>({
  storageKey,
  values,
  baseline,
  enabled = true,
  intervalMs = 5000,
  debounceMs = 1200,
  hasContent,
}: UseFormAutoSaveOptions<T>): UseFormAutoSaveResult {
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [hasDraft, setHasDraft] = useState(false);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);

  const serializedValues = useMemo(() => JSON.stringify(values), [values]);
  const serializedBaseline = useMemo(
    () => (baseline !== undefined ? JSON.stringify(baseline) : null),
    [baseline]
  );

  const storageKeyRef = useRef(storageKey);
  const enabledRef = useRef(enabled);
  const valuesRef = useRef(values);
  const serializedValuesRef = useRef(serializedValues);
  const serializedBaselineRef = useRef(serializedBaseline);
  const hasContentRef = useRef(hasContent);
  const lastSavedPayloadRef = useRef<string | null>(null);
  const clearedPayloadRef = useRef<string | null>(null);

  useEffect(() => {
    storageKeyRef.current = storageKey;
    enabledRef.current = enabled;
    valuesRef.current = values;
    serializedValuesRef.current = serializedValues;
    serializedBaselineRef.current = serializedBaseline;
    hasContentRef.current = hasContent;

    if (
      clearedPayloadRef.current !== null &&
      serializedValues !== clearedPayloadRef.current
    ) {
      clearedPayloadRef.current = null;
    }
  }, [storageKey, enabled, values, serializedValues, serializedBaseline, hasContent]);

  // Sync status when storageKey changes
  useEffect(() => {
    clearedPayloadRef.current = null;
    if (!storageKey) {
      lastSavedPayloadRef.current = null;
      setHasDraft(false);
      setLastSavedAt(null);
      setRestoredFromDraft(false);
      return;
    }
    const existing = readStoredDraft<T>(storageKey);
    if (existing) {
      lastSavedPayloadRef.current = JSON.stringify(existing.data);
      setHasDraft(true);
      setLastSavedAt(existing.savedAt);
    } else {
      lastSavedPayloadRef.current = null;
      setHasDraft(false);
      setLastSavedAt(null);
    }
  }, [storageKey]);

  const flushDraft = useCallback((updateReactState = true) => {
    const key = storageKeyRef.current;
    if (!enabledRef.current || !key || typeof window === "undefined") return;

    const currentValues = valuesRef.current;
    const currentSerialized = serializedValuesRef.current;
    const baselineSerialized = serializedBaselineRef.current;

    if (
      clearedPayloadRef.current !== null &&
      currentSerialized === clearedPayloadRef.current
    ) {
      return;
    }

    const contentPresent = hasContentRef.current ? hasContentRef.current(currentValues) : true;
    const matchesBaseline =
      baselineSerialized !== null && currentSerialized === baselineSerialized;

    if (!contentPresent || matchesBaseline) {
      if (lastSavedPayloadRef.current !== null) {
        removeStoredDraft(key);
        lastSavedPayloadRef.current = null;
        if (updateReactState) {
          setHasDraft(false);
          setLastSavedAt(null);
          setRestoredFromDraft(false);
        }
      }
      return;
    }

    if (currentSerialized === lastSavedPayloadRef.current) {
      return;
    }

    const now = Date.now();
    try {
      const payload: StoredDraft<T> = { data: currentValues, savedAt: now };
      window.localStorage.setItem(key, JSON.stringify(payload));
      lastSavedPayloadRef.current = currentSerialized;
      if (updateReactState) {
        setHasDraft(true);
        setLastSavedAt(now);
      }
    } catch {
      // Ignore quota or private-mode errors gracefully
    }
  }, []);

  // Debounced auto-save after typing stops
  useEffect(() => {
    if (!enabled || !storageKey) return;
    const timer = window.setTimeout(() => {
      flushDraft(true);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [enabled, storageKey, serializedValues, serializedBaseline, debounceMs, flushDraft]);

  // Periodic background auto-save interval (e.g. every 5 seconds)
  useEffect(() => {
    if (!enabled || !storageKey) return;
    const timer = window.setInterval(() => {
      flushDraft(true);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, storageKey, intervalMs, flushDraft]);

  // Flush unsaved edits immediately when leaving or hiding the page
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushDraft(false);
      }
    };
    const handlePageHide = () => {
      flushDraft(false);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      flushDraft(false);
    };
  }, [flushDraft]);

  const clearDraft = useCallback(() => {
    clearedPayloadRef.current = serializedValuesRef.current;
    lastSavedPayloadRef.current = null;
    removeStoredDraft(storageKeyRef.current);
    setHasDraft(false);
    setLastSavedAt(null);
    setRestoredFromDraft(false);
  }, []);

  const markRestored = useCallback((restored: boolean) => {
    setRestoredFromDraft(restored);
  }, []);

  const saveNow = useCallback(() => {
    flushDraft(true);
  }, [flushDraft]);

  return {
    lastSavedAt,
    hasDraft,
    restoredFromDraft,
    markRestored,
    clearDraft,
    saveNow,
  };
}
