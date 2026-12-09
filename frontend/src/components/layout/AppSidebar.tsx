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
  { title: "Reference Data", to: "/reference-data", icon: Database },
  { title: "Planning", to: "/planning", icon: FileText },
  { title: "Schedule", to: "/schedule", icon: CalendarDays },
];

export function AppSidebar() {
  const { t } = useI18n();
  const { state, setOpenMobile } = useSidebar();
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
                    className="relative h-9 text-sidebar-foreground/80 before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-brand before:opacity-0 aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:before:opacity-100"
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
              <SidebarMenuButton tooltip={t("New Planning Cycle")} className="h-10 bg-sidebar-foreground text-sidebar hover:bg-sidebar-foreground/90 hover:text-sidebar"
                onClick={() => { setOpenMobile(false); setCreating(true); }}>
                <Plus /><span>{t("New Planning Cycle")}</span>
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
