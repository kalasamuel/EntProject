import { useCallback, useEffect, useRef, useState } from "react";
import AppRouter from "./router.jsx";
import OfflineStatus from "./components/OfflineStatus.jsx";
import { apiRequest } from "./lib/api.js";
import { clearOfflineData } from "./offline.js";

const PENDING_LOGOUT_KEY = "edtech-local-logout-pending";

function isLogoutPending() {
  try {
    return localStorage.getItem(PENDING_LOGOUT_KEY) === "true";
  } catch {
    return true;
  }
}

function OfflineLogoutGate() {
  const [message, setMessage] = useState("Removing this device's downloaded learner data.");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const finishLogout = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await clearOfflineData();
      if (!navigator.onLine) {
        setMessage("Downloaded data was removed. Reconnect to finish signing out securely.");
        return;
      }
      await apiRequest("/api/v1/auth/sessions/current", { method: "DELETE" });
      localStorage.removeItem(PENDING_LOGOUT_KEY);
      window.location.assign("/pages/auth/login.html");
    } catch (error) {
      setMessage(error.message || "Sign out could not be completed. Retry before another learner uses this device.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    finishLogout();
    window.addEventListener("online", finishLogout);
    return () => window.removeEventListener("online", finishLogout);
  }, [finishLogout]);

  return (
    <main className="page-main" role="alert">
      <h1>Secure sign out</h1>
      <p>{message}</p>
      <button className="btn btn-primary" type="button" disabled={busy} onClick={finishLogout}>
        {busy ? "Signing out..." : "Retry sign out"}
      </button>
    </main>
  );
}

export default function App() {
  const [logoutPending, setLogoutPending] = useState(isLogoutPending);

  useEffect(() => {
    const showGate = () => setLogoutPending(true);
    window.addEventListener("edtech-logout-pending", showGate);
    return () => window.removeEventListener("edtech-logout-pending", showGate);
  }, []);

  if (logoutPending) return <OfflineLogoutGate />;

  return (
    <>
      <AppRouter />
      <OfflineStatus />
    </>
  );
}
