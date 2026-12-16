import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import Shell from "./components/Shell";
import { Loading } from "./components/ui";
import { api } from "./lib/api";
import { applyTheme, type Theme } from "./lib/panel";
import LoginPage from "./pages/Login";
import PanelPage from "./pages/Panel";

// El panel (la portada) carga al instante; el resto de secciones se descargan al abrirlas.
const CalendarPage = lazy(() => import("./pages/Calendar"));
const CoachPage = lazy(() => import("./pages/Coach"));
const DocumentPage = lazy(() => import("./pages/DocumentDetail"));
const DocumentsPage = lazy(() => import("./pages/Documents"));
const InboxPage = lazy(() => import("./pages/Inbox"));
const JournalPage = lazy(() => import("./pages/Journal"));
const NotePage = lazy(() => import("./pages/NoteDetail"));
const NotesPage = lazy(() => import("./pages/Notes"));
const PeoplePage = lazy(() => import("./pages/People"));
const PersonPage = lazy(() => import("./pages/PersonDetail"));
const ProjectPage = lazy(() => import("./pages/ProjectDetail"));
const ProjectsPage = lazy(() => import("./pages/Projects"));
const LearningPage = lazy(() => import("./pages/Learning"));
const JarvisPage = lazy(() => import("./pages/Jarvis"));
const RoutinePage = lazy(() => import("./pages/Routine"));
const SearchPage = lazy(() => import("./pages/Search"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const TasksPage = lazy(() => import("./pages/Tasks"));
const WishlistPage = lazy(() => import("./pages/Wishlist"));

export default function App() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false, staleTime: 60_000 });

  useEffect(() => {
    const onLogout = () => {
      // Se olvida todo lo cargado salvo la propia sesión, que pasa a "sin usuario".
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      queryClient.setQueryData(["me"], null);
    };
    window.addEventListener("sb:logout", onLogout);
    return () => window.removeEventListener("sb:logout", onLogout);
  }, [queryClient]);

  // Los colores que elegiste en el panel se aplican a toda la app.
  const theme = (me.data?.prefs as Record<string, unknown> | undefined)?.theme as Theme | undefined;
  useEffect(() => applyTheme(theme), [theme]);

  if (me.isPending) return null;
  if (!me.data) return <LoginPage onLogin={() => me.refetch()} />;

  return (
    <Shell>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<PanelPage />} />
          <Route path="/jarvis" element={<JarvisPage />} />
          <Route path="/hoy" element={<Navigate to="/" replace />} />
          <Route path="/memoria" element={<Navigate to="/" replace />} />
          <Route path="/bandeja" element={<InboxPage />} />
          <Route path="/biblioteca" element={<Navigate to="/" replace />} />
          <Route path="/calendario" element={<CalendarPage />} />
          <Route path="/tareas" element={<TasksPage />} />
          <Route path="/notas" element={<NotesPage />} />
          <Route path="/notas/:id" element={<NotePage />} />
          <Route path="/diario/:day?" element={<JournalPage />} />
          <Route path="/documentos" element={<DocumentsPage />} />
          <Route path="/documentos/:id" element={<DocumentPage />} />
          <Route path="/personas" element={<PeoplePage />} />
          <Route path="/personas/:id" element={<PersonPage />} />
          <Route path="/proyectos" element={<ProjectsPage />} />
          <Route path="/proyectos/:id" element={<ProjectPage />} />
          <Route path="/panel" element={<Navigate to="/" replace />} />
          <Route path="/deseos" element={<WishlistPage />} />
          <Route path="/aprender" element={<LearningPage />} />
          <Route path="/coach" element={<CoachPage />} />
          <Route path="/rutina/*" element={<RoutinePage />} />
          <Route path="/buscar" element={<SearchPage />} />
          <Route path="/asistente" element={<Navigate to="/" replace />} />
          <Route path="/ajustes" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  );
}
