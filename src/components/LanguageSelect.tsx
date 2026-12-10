import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import type { Locale } from "../lib/i18n";

export function LanguageSelect({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  const option = (code: Locale, label: string) => {
    const active = locale === code;
    return (
      <button
        type="button"
        aria-pressed={active}
        className={cn(
          "btn-press relative inline-flex h-8 min-w-10 items-center justify-center rounded-pill px-2.5 text-[12px] font-semibold tracking-[0.05em] transition-[background-color,color,transform] duration-150 ease-std",
          "before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0",
          active ? "bg-white/16 text-white shadow-[0_1px_2px_rgb(0_0_0_/_0.3)]" : "text-white/55 hover:text-white/90",
        )}
        onClick={() => setLocale(code)}
      >
        {label}
      </button>
    );
  };

  return (
    <div
      role="group"
      aria-label={t("language")}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-pill bg-white/[0.06] p-1 shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.3),0_0_0_1px_rgb(255_255_255_/_0.07)]",
        className,
      )}
    >
      {option("es", "ES")}
      {option("en", "EN")}
    </div>
  );
}
