import { createBrowserRouter, createHashRouter, Navigate } from "react-router-dom";
import { isDemo } from "@/lib/demo";
import { AuthLayout } from "@/layouts/AuthLayout";
import { AppLayout } from "@/layouts/AppLayout";
import { LoginPage } from "@/pages/LoginPage";
import { CodePage } from "@/pages/CodePage";
import { HomePage } from "@/pages/HomePage";
import { SchedulePage } from "@/pages/SchedulePage";
import { ReferenceDataPage } from "@/pages/ReferenceDataPage";
import { PlanningPage } from "@/pages/PlanningPage";
import { GuestOnly, RequireAuth } from "@/features/auth/components/RouteGuards";

const createRouter = isDemo ? createHashRouter : createBrowserRouter;

export const router = createRouter([
  {
    element: <AuthLayout />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: "/login", element: <LoginPage /> },
          { path: "/login/code", element: <CodePage /> },
        ],
      },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/reference-data", element: <ReferenceDataPage /> },
          { path: "/planning", element: <PlanningPage /> },
          { path: "/planning/:cycleId", element: <PlanningPage /> },
          { path: "/planning/exams", element: <Navigate to="/reference-data" replace /> },
          { path: "/planning/rooms", element: <Navigate to="/reference-data?view=rooms" replace /> },
          { path: "/planning/archive", element: <Navigate to="/reference-data?view=history" replace /> },
          { path: "/planning/examiners", element: <Navigate to="/reference-data" replace /> },
          { path: "/conflicts", element: <Navigate to="/planning" replace /> },
          { path: "/schedule/:cycleId?/:proposalId?", element: <SchedulePage /> },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);
