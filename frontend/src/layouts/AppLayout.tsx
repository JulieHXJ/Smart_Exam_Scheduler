import { useI18n } from "@/features/language/language";
import type { CSSProperties } from "react";
import { Outlet } from "react-router-dom";
import { isDemo } from "@/lib/demo";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { TopBar } from "@/components/layout/TopBar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

export function AppLayout() {
  const { t } = useI18n();
  return (
    <TooltipProvider delayDuration={200}>
      <SidebarProvider style={{ "--sidebar-width": "15rem" } as CSSProperties}>
        <AppSidebar />
        <SidebarInset className="bg-muted/40">
          <TopBar />
          <p className="border-b bg-muted px-6 py-2 text-sm text-muted-foreground">
            {isDemo ? t("Interactive demo · Use sample files only · Changes saved in this browser") : t("Local preview · Changes saved in this browser")}
          </p>
          <main className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 p-4 md:p-8">
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
