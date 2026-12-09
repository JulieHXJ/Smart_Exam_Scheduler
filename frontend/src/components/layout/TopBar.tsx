import { LanguageSwitch } from "@/features/language/LanguageSwitch";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeToggle } from "./ThemeToggle";

export function TopBar() {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-4 border-b bg-background px-5">
      <SidebarTrigger />
      <div className="flex items-center gap-3"><LanguageSwitch /><ThemeToggle /></div>
    </header>
  );
}
