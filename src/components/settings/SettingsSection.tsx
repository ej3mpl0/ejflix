import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "../../lib/format";

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-white/92">{title}</h3>
          {description ? <p className="mt-0.5 max-w-[64ch] text-[13px] leading-[1.45] text-white/55">{description}</p> : null}
        </div>
        {action}
      </div>
      <div
        data-settings-card
        className="overflow-hidden rounded-2xl bg-surface/80 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.06),0_1px_2px_rgb(0_0_0_/_0.35),0_0_0_1px_rgb(255_255_255_/_0.055)] divide-y divide-white/[0.06]"
      >
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  label,
  hint,
  hintTone,
  children,
  stacked = false,
  className,
}: {
  label: string;
  hint?: string;
  hintTone?: string;
  children: ReactNode;
  /** Put the control under the label (wide controls such as the age rating selector). */
  stacked?: boolean;
  className?: string;
}) {
  return (
    <div
      data-settings-row
      className={cn(
        stacked
          ? "px-5 py-4"
          : "flex min-h-[64px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4",
        className,
      )}
    >
      <div className="min-w-[min(220px,100%)] flex-1">
        <p className="text-[14.5px] font-medium tracking-[-0.01em] text-white/92">{label}</p>
        {hint ? (
          <p className={cn("mt-0.5 max-w-[56ch] text-[12.5px] leading-[1.45] text-white/55", hintTone)}>{hint}</p>
        ) : null}
      </div>
      <div className={stacked ? "mt-3" : "max-w-full shrink-0"}>{children}</div>
    </div>
  );
}

/** Contextual Copy -> Check icon swap (scale 0.25->1, opacity 0->1, blur 4px->0). */
export function CopySwapIcon({ copied, size = 16 }: { copied: boolean; size?: number }) {
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <Copy
        size={size}
        strokeWidth={1.75}
        className={cn("icon-swap", copied ? "icon-swap-off" : "icon-swap-on")}
      />
      <Check
        size={size}
        strokeWidth={2}
        className={cn("icon-swap absolute text-success", copied ? "icon-swap-on" : "icon-swap-off")}
      />
    </span>
  );
}
