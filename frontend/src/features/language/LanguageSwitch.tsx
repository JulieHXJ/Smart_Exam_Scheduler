import { ChevronDown, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n, useLanguage } from "./language";

const languages = { en: "English", de: "Deutsch" } as const;

export function LanguageSwitch() {
  const { language, t } = useI18n();
  const setLanguage = useLanguage((state) => state.setLanguage);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" aria-label={`${t("Language")} · ${languages[language]}`}>
          <Globe aria-hidden="true" className="text-muted-foreground" />
          <span lang={language}>{languages[language]}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={t("Language")}>
        <DropdownMenuRadioGroup value={language} onValueChange={(value) => {
          if (value === "en" || value === "de") setLanguage(value);
        }}>
          <DropdownMenuRadioItem value="en" lang="en">{languages.en}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="de" lang="de">{languages.de}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
