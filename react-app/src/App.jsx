import AppRouter from "./router.jsx";
import OfflineStatus from "./components/OfflineStatus.jsx";

export default function App() {
  return (
    <>
      <AppRouter />
      <OfflineStatus />
    </>
  );
}
