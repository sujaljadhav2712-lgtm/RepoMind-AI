import { createBrowserRouter } from 'react-router-dom';
import { ProtectedRoute } from '../components/auth/ProtectedRoute.jsx';
import { AppShell } from '../components/layout/AppShell.jsx';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage.jsx';
import { GitHubSettingsPage } from '../pages/GitHubSettingsPage.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';
import { OverviewPage } from '../pages/OverviewPage.jsx';
import { ProfileSettingsPage } from '../pages/ProfileSettingsPage.jsx';
import { RegisterPage } from '../pages/RegisterPage.jsx';
import { RepositoryExplorerPage } from '../pages/RepositoryExplorerPage.jsx';
import { ResetPasswordPage } from '../pages/ResetPasswordPage.jsx';
import { SystemStatusPage } from '../pages/SystemStatusPage.jsx';
import { WorkspaceDashboardPage } from '../pages/WorkspaceDashboardPage.jsx';
import { WorkspacesPage } from '../pages/WorkspacesPage.jsx';
import { WorkspaceSettingsPage } from '../pages/WorkspaceSettingsPage.jsx';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'status', element: <SystemStatusPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password', element: <ResetPasswordPage /> },
      {
        element: <ProtectedRoute />,
        children: [
          { path: 'workspaces', element: <WorkspacesPage /> },
          { path: 'workspaces/:workspaceId', element: <WorkspaceDashboardPage /> },
          { path: 'workspaces/:workspaceId/settings', element: <WorkspaceSettingsPage /> },
          {
            path: 'workspaces/:workspaceId/repositories/:repoId',
            element: <RepositoryExplorerPage />,
          },
          { path: 'settings/profile', element: <ProfileSettingsPage /> },
          { path: 'settings/github', element: <GitHubSettingsPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
