import type { CSSProperties } from "react";
import { Outlet } from "react-router-dom";
import { WorkspaceBoundary } from "@/features/workspace/WorkspaceBoundary";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { TopBar } from "@/components/layout/TopBar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

export function AppLayout() {
  return (
    <TooltipProvider delayDuration={200}>
      <SidebarProvider style={{ "--sidebar-width": "16rem" } as CSSProperties}>
        <AppSidebar />
        <SidebarInset className="bg-muted/40">
          <TopBar />
          <main className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 p-4 md:p-8">
            <WorkspaceBoundary><Outlet /></WorkspaceBoundary>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
