import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  CalendarDays,
  FileText,
  House,
  Database,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { useWorkspace } from "@/features/workspace/store";
import { useAuth } from "@/features/auth/store";
import { CreateCycleDialog } from "@/features/workspace/CycleDialogs";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { UserMenu } from "./UserMenu";

type NavItem = { title: string; to: string; icon: LucideIcon };

const NAV: NavItem[] = [
  { title: "Home", to: "/", icon: House },
  { title: "Reference data", to: "/reference-data", icon: Database },
  { title: "Planning", to: "/planning", icon: FileText },
  { title: "Schedule", to: "/schedule", icon: CalendarDays },
];

export function AppSidebar() {
  const { t } = useI18n();
  const { state, setOpenMobile } = useSidebar();
  const ready = useWorkspace(s => s.status === "ready" && !s.busy && !s.needsReload);
  const canEdit = useAuth(s => s.user?.role === "admin");
  const [creating, setCreating] = useState(false);

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader className="h-16 justify-center border-b border-sidebar-border px-4 group-data-[collapsible=icon]:px-2">
          <Logo compact={state === "collapsed"} />
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel className="text-sidebar-muted">{t("Workspace")}</SidebarGroupLabel>
            <SidebarMenu>
              {NAV.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    asChild
                    tooltip={t(item.title)}
                    className="h-9 text-sidebar-foreground/75 transition-[background-color,color,transform] hover:bg-sidebar-hover hover:text-sidebar-foreground active:scale-[0.98] active:bg-sidebar-pressed active:text-sidebar-foreground [&_svg]:text-sidebar-muted hover:[&_svg]:text-sidebar-foreground aria-[current=page]:bg-sidebar-selected aria-[current=page]:font-medium aria-[current=page]:text-sidebar-selected-foreground aria-[current=page]:hover:bg-sidebar-selected-hover aria-[current=page]:[&_svg]:text-sidebar-selected-icon"
                  >
                    <NavLink to={item.to} end={item.to === "/"}>
                      <item.icon />
                      <span>{t(item.title)}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="gap-3">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton disabled={!ready || !canEdit} tooltip={t("New planning cycle")} className="h-10 bg-sidebar-foreground text-sidebar hover:bg-sidebar-foreground/90 hover:text-sidebar"
                onClick={() => { setOpenMobile(false); setCreating(true); }}>
                <Plus /><span>{t("New planning cycle")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <UserMenu />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <CreateCycleDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
