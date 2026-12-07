import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../lib/api.js";
import {
  getConflictedChanges,
  getPendingChanges,
  synchronisePendingChanges,
} from "../offline.js";

export default function OfflineStatus() {
  const [online, setOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const [conflictCount, setConflictCount] = useState(0);
  const [pwaError, setPwaError] = useState("");

  const refreshCounts = useCallback(async () => {
    const [pending, conflicts] = await Promise.all([
      getPendingChanges(),
      getConflictedChanges(),
    ]);
    setPendingCount(pending.length);
    setConflictCount(conflicts.length);
    return pending.length;
  }, []);

  const synchronise = useCallback(async () => {
    setOnline(navigator.onLine);
    if (!navigator.onLine) {
      setMessage("Offline. Activity is saved on this device.");
      return;
    }
    setSyncing(true);
    setMessage("");
    try {
      const count = await refreshCounts();
      if (count === 0) {
        const conflicts = await getConflictedChanges();
        setMessage(conflicts.length
          ? `${conflicts.length} offline change(s) need attention: ${conflicts.map((item) => item.syncError).join(", ")}.`
          : "");
        return;
      }
      await apiRequest("/api/v1/auth/session");
      const result = await synchronisePendingChanges();
      const conflicts = await getConflictedChanges();
      setPendingCount((await getPendingChanges()).length);
      setConflictCount(conflicts.length);
      setMessage(conflicts.length
        ? `${conflicts.length} offline change(s) need attention: ${conflicts.map((item) => item.syncError).join(", ")}.`
        : result.changes === 0 ? "No pending changes." : "Offline changes synchronised.");
    } catch (error) {
      setMessage(error.status === 401
        ? "Sign in to synchronise saved offline activity."
        : error.message || "Offline synchronisation failed.");
    } finally {
      setSyncing(false);
    }
  }, [refreshCounts]);

  useEffect(() => {
    let active = true;
    const onlineHandler = () => { if (active) synchronise(); };
    const offlineHandler = () => {
      if (!active) return;
      setOnline(false);
      setMessage("Offline. Activity is saved on this device.");
    };
    const pwaFailureHandler = (event) => {
      setPwaError(event.detail?.message || "Offline support could not be registered.");
    };
    refreshCounts().catch((error) => {
      setMessage(error.message || "Offline storage could not be read.");
    });
    synchronise();
    window.addEventListener("online", onlineHandler);
    window.addEventListener("offline", offlineHandler);
    window.addEventListener("edtech-pwa-error", pwaFailureHandler);
    return () => {
      active = false;
      window.removeEventListener("online", onlineHandler);
      window.removeEventListener("offline", offlineHandler);
      window.removeEventListener("edtech-pwa-error", pwaFailureHandler);
    };
  }, [refreshCounts, synchronise]);

  // Stay out of the way while online with nothing to report.
  if (online && !message && !pwaError && pendingCount === 0 && conflictCount === 0) {
    return null;
  }

  return (
    <aside
      role={message || pwaError ? "alert" : "status"}
      aria-live="polite"
      style={{
        position: "fixed",
        right: "1rem",
        bottom: "1rem",
        zIndex: 1000,
        borderRadius: "0.75rem",
        padding: "0.65rem 0.9rem",
        background: online ? "#14532d" : "#7c2d12",
        color: "#fff",
        boxShadow: "0 4px 20px rgba(0,0,0,.16)",
      }}
    >
      <div>
        {syncing ? "Synchronising..." : !online ? "Offline" : message || "Online"}
        {(pendingCount > 0 || conflictCount > 0) && (
          <span>{` (${pendingCount} pending, ${conflictCount} needs attention)`}</span>
        )}
        {pwaError && <p>{pwaError}</p>}
      </div>
      {online && pendingCount > 0 && (
        <button type="button" disabled={syncing} onClick={synchronise}>
          Retry sync
        </button>
      )}
    </aside>
  );
}
