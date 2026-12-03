import { useEffect, useState } from "react";
import { synchronisePendingChanges } from "../offline.js";

export default function OfflineStatus() {
  const [online, setOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    function updateStatus() {
      setOnline(navigator.onLine);
      if (navigator.onLine) {
        setSyncing(true);
        synchronisePendingChanges()
          .then((payload) => {
            setMessage(payload.changes === 0 ? "No pending changes." : "Offline changes synchronised.");
          })
          .catch((error) => setMessage(error.message))
          .finally(() => setSyncing(false));
      } else {
        setMessage("Offline mode. Changes will stay on this device.");
      }
    }
    updateStatus();
    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
    };
  }, []);

  return (
    <aside
      role="status"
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
      {syncing ? "Synchronising..." : !online ? "Offline" : message || "Online"}
    </aside>
  );
}
