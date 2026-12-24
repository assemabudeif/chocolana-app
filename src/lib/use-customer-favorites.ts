"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  AccountApiError,
  deleteAccountFavorite,
  fetchAccountFavorites,
  mergeAccountFavorites,
  putAccountFavorite,
  type FavoriteRecord,
} from "@/lib/account-client";
import {
  clearGuestFavorites,
  MAX_FAVORITES_LIMIT,
  observeCustomerAuth,
  readGuestFavorites,
  writeGuestFavorites,
} from "@/lib/store-client-state";

export interface MergeNotice {
  added: number;
  skipped: number;
}

const mergeNoticeKey = (uid: string) => "chocolana-favorites-merge:" + encodeURIComponent(uid);
function readMergeNotice(uid: string): MergeNotice | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(mergeNoticeKey(uid)) ?? "null");
    return parsed && Number.isInteger(parsed.skipped) && parsed.skipped > 0 ? parsed : null;
  } catch { return null; }
}
function saveMergeNotice(uid: string, notice: MergeNotice | null) {
  try {
    if (notice) sessionStorage.setItem(mergeNoticeKey(uid), JSON.stringify(notice));
    else sessionStorage.removeItem(mergeNoticeKey(uid));
  } catch {}
}

export interface UseCustomerFavoritesResult {
  user: User | null;
  authReady: boolean;
  loading: boolean;
  error: "limit" | "failed" | null;
  mergeNotice: MergeNotice | null;
  favorites: FavoriteRecord[];
  favoriteIds: Set<string>;
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (productId: string) => Promise<"added" | "removed" | "limit" | "failed" | null>;
  removeFavorite: (productId: string) => Promise<"removed" | "failed" | null>;
  refreshFavorites: () => Promise<void>;
  clearMergeNotice: () => void;
}

/**
 * Auth-aware favorites hook preserving strict #417/#418 guest vs account isolation:
 * - Guest state lives exclusively in `chocolana-favorites-guest`.
 * - Sign-in merges any non-empty guest list once via POST /api/account/favorites/merge then clears guest storage.
 * - Logout/user-switch immediately clears in-memory account favorites.
 */
export function useCustomerFavorites(): UseCustomerFavoritesResult {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"limit" | "failed" | null>(null);
  const [mergeNotice, setMergeNotice] = useState<MergeNotice | null>(null);
  const [records, setRecords] = useState<FavoriteRecord[]>([]);
  const epochRef = useRef(0);

  const loadForUser = useCallback(async (nextUser: User | null, epoch: number) => {
    setError(null);
    if (!nextUser) {
      setMergeNotice(null);
      const guestIds = readGuestFavorites();
      setRecords(guestIds.map((productId) => ({ productId, addedAt: "", available: true })));
      setLoading(false);
      return;
    }

    setLoading(true);
    // Immediately clear prior account items before async load to prevent cross-user flashes.
    setRecords([]);
    setMergeNotice(readMergeNotice(nextUser.uid));
    try {
      const guestIds = readGuestFavorites();
      if (guestIds.length > 0) {
        const merged = await mergeAccountFavorites(nextUser, guestIds);
        if (epoch !== epochRef.current) return;
        clearGuestFavorites();
        setRecords(merged.favorites ?? []);
        if (merged.skipped > 0) {
          const notice = { added: merged.added, skipped: merged.skipped };
          saveMergeNotice(nextUser.uid, notice);
          setMergeNotice(notice);
        }
      } else {
        const list = await fetchAccountFavorites(nextUser);
        if (epoch !== epochRef.current) return;
        setRecords(list.favorites ?? []);
      }
    } catch {
      if (epoch !== epochRef.current) return;
      setError("failed");
    } finally {
      if (epoch === epochRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const epochTracker = epochRef;
    const unsubscribe = observeCustomerAuth((nextUser) => {
      const epoch = ++epochTracker.current;
      setUser(nextUser);
      setAuthReady(true);
      void loadForUser(nextUser, epoch);
    });
    return () => {
      ++epochTracker.current;
      unsubscribe();
    };
  }, [loadForUser]);

  const favoriteIds = useMemo(() => new Set(records.map((r) => r.productId)), [records]);
  const isFavorite = useCallback((productId: string) => favoriteIds.has(productId), [favoriteIds]);

  const refreshFavorites = useCallback(async () => {
    const epoch = ++epochRef.current;
    await loadForUser(user, epoch);
  }, [loadForUser, user]);

  const toggleFavorite = useCallback(
    async (productId: string): Promise<"added" | "removed" | "limit" | "failed" | null> => {
      if (!authReady || loading) return null;
      setError(null);
      const currentlySaved = favoriteIds.has(productId);
      if (!user) {
        const current = readGuestFavorites();
        if (currentlySaved) {
          const updated = writeGuestFavorites(current.filter((id) => id !== productId));
          setRecords(updated.map((id) => ({ productId: id, addedAt: "", available: true })));
          return "removed";
        }
        if (current.length >= MAX_FAVORITES_LIMIT) {
          setError("limit");
          return "limit";
        }
        const updated = writeGuestFavorites([productId, ...current]);
        setRecords(updated.map((id) => ({ productId: id, addedAt: "", available: true })));
        return "added";
      }

      const epoch = epochRef.current;
      try {
        if (currentlySaved) {
          await deleteAccountFavorite(user, productId);
          if (epoch !== epochRef.current) return null;
          setRecords((prev) => prev.filter((item) => item.productId !== productId));
          return "removed";
        }
        const res = await putAccountFavorite(user, productId);
        if (epoch !== epochRef.current) return null;
        setRecords((prev) => {
          const without = prev.filter((item) => item.productId !== productId);
          return [res.favorite, ...without];
        });
        return "added";
      } catch (err) {
        if (epoch !== epochRef.current) return null;
        if (err instanceof AccountApiError && (err.status === 409 || err.code === "FAVORITES_LIMIT")) {
          setError("limit");
          return "limit";
        }
        setError("failed");
        return "failed";
      }
    },
    [authReady, favoriteIds, loading, user],
  );

  const removeFavorite = useCallback(
    async (productId: string): Promise<"removed" | "failed" | null> => {
      if (!authReady || loading) return null;
      setError(null);
      if (!user) {
        const updated = writeGuestFavorites(readGuestFavorites().filter((id) => id !== productId));
        setRecords(updated.map((id) => ({ productId: id, addedAt: "", available: true })));
        return "removed";
      }
      const epoch = epochRef.current;
      try {
        await deleteAccountFavorite(user, productId);
        if (epoch !== epochRef.current) return null;
        setRecords((prev) => prev.filter((item) => item.productId !== productId));
        return "removed";
      } catch {
        if (epoch === epochRef.current) {
          setError("failed");
          return "failed";
        }
        return null;
      }
    },
    [authReady, loading, user],
  );

  return {
    user,
    authReady,
    loading,
    error,
    mergeNotice,
    favorites: records,
    favoriteIds,
    isFavorite,
    toggleFavorite,
    removeFavorite,
    refreshFavorites,
    clearMergeNotice: () => { if (user) saveMergeNotice(user.uid, null); setMergeNotice(null); },
  };
}
