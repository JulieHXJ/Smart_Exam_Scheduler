import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { RouterProvider } from "react-router-dom";

//von Larissa hinzugefügt für Homescreen
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { router } from "@/app/router";
import "@fontsource-variable/inter";
import "./index.css";
import { useAuth } from "./features/auth/store";

//von Larissa hinzugefügt für Homescreen
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
});

void useAuth.getState().load();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>

      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>

    </ThemeProvider>
  </StrictMode>,
);
