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
            <SidebarGroupLabel className="text-[11px] font-semibold uppercase tracking-widest text-sidebar-foreground/50">{t("Workspace")}</SidebarGroupLabel>
            <SidebarMenu>
              {NAV.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    asChild
                    tooltip={t(item.title)}
                    className="h-10 aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:ring-1 aria-[current=page]:ring-primary/60"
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
              <SidebarMenuButton tooltip={t("New Planning Cycle")} className="h-10 bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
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
