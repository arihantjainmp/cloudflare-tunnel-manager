import { useCallback, useEffect, useState } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { api, ApiError, Capabilities } from "@/lib/api";
import { Login } from "@/pages/Login";
import { Setup } from "@/pages/Setup";
import { Layout } from "@/components/Layout";
import { Dashboard } from "@/pages/Dashboard";
import { Mappings } from "@/pages/Mappings";
import { Containers } from "@/pages/Containers";
import { Settings } from "@/pages/Settings";
import { Loader2 } from "lucide-react";

type Session = { username: string } | null;

export default function App() {
  const [loading, setLoading] = useState(true);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [session, setSession] = useState<Session>(null);

  const refresh = useCallback(async () => {
    const capabilities = await api.get<Capabilities>("/api/capabilities");
    setCaps(capabilities);
    if (capabilities.setupComplete) {
      try {
        const me = await api.get<{ username: string }>("/api/auth/me");
        setSession(me);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setSession(null);
        }
      }
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  // First-run: run the setup wizard until it's complete.
  if (!caps?.setupComplete) {
    return <Setup caps={caps} onComplete={refresh} />;
  }

  // Setup complete but not authenticated -> login.
  if (!session) {
    return <Login onLoggedIn={refresh} />;
  }

  return (
    <Layout
      username={session.username}
      mode={caps.mode}
      tunnelMode={caps.tunnelMode}
      onLogout={async () => {
        await api.post("/api/auth/logout");
        setSession(null);
      }}
    >
      <Routes>
        <Route path="/" element={<Dashboard tunnelMode={caps.tunnelMode} />} />
        <Route
          path="/mappings"
          element={<Mappings mode={caps.mode} tunnelMode={caps.tunnelMode} />}
        />
        <Route path="/containers" element={<Containers mode={caps.mode} />} />
        <Route path="/settings" element={<Settings onChanged={refresh} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
