import { useLanguage } from "./features/language/language";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { RouterProvider } from "react-router-dom";
import { router } from "@/app/router";
import "@fontsource-variable/inter";
import "./index.css";
import { useAuth } from "./features/auth/store";

import { isDemo } from "@/lib/demo";

document.documentElement.lang = useLanguage.getState().language;
useLanguage.subscribe(({ language }) => {
  document.documentElement.lang = language;
});

if (!isDemo) void useAuth.getState().load();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <RouterProvider router={router} />
    </ThemeProvider>
  </StrictMode>,
);
