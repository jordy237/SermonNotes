import { BrowserRouter, Route, Routes } from "react-router";
import { AppLayout } from "./components/layout/AppLayout";
import { LibraryPage } from "./pages/LibraryPage";
import { ProtectedRoute } from "./components/layout/ProtectedRoute";
import { AuthProvider } from "./lib/auth";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { UsersPage } from "./pages/UsersPage";
import { NewSermonPage } from "./pages/NewSermonPage";
import { NotFoundPage, SettingsPage } from "./pages/PlaceholderPages";
import { SermonPage } from "./pages/SermonPage";
import { EditorPage } from "./pages/editor/EditorPage";

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/connexion" element={<LoginPage />} />
          <Route path="/inscription" element={<RegisterPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="bibliotheque" element={<LibraryPage />} />
              <Route path="parametres" element={<SettingsPage />} />
              <Route path="enseignements/:id" element={<SermonPage />} />
              <Route element={<ProtectedRoute minRole="admin" />}>
                <Route path="utilisateurs" element={<UsersPage />} />
              </Route>
              <Route element={<ProtectedRoute minRole="editor" />}>
                <Route path="enseignements/nouveau" element={<NewSermonPage />} />
                <Route path="enseignements/:id/editer" element={<EditorPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
