/**
 * Shared class strings for form controls, so every text field in the app looks the same.
 * `field-own-focus` drops the app-wide outline: the inset white ring is the focus state.
 */
export const fieldClass =
  "field-own-focus h-10 w-full rounded-[11px] bg-white/[0.05] px-3.5 text-[14px] text-text outline-none shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.09),inset_0_1px_2px_rgb(0_0_0_/_0.25)] placeholder:text-white/35 transition-[background-color,box-shadow] duration-150 ease-std hover:bg-white/[0.075] hover:shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.15),inset_0_1px_2px_rgb(0_0_0_/_0.25)] focus:bg-panel focus:shadow-[inset_0_0_0_1.5px_var(--color-text)]";

/** Taller variant for the onboarding screens (sign-in, profiles), where the form is the page. */
export const fieldLgClass =
  "field-own-focus h-[50px] w-full rounded-[12px] bg-white/[0.05] px-4 text-[16px] text-text outline-none shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.09),inset_0_1px_2px_rgb(0_0_0_/_0.25)] placeholder:text-white/35 transition-[background-color,box-shadow] duration-150 ease-std hover:bg-white/[0.075] hover:shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.15),inset_0_1px_2px_rgb(0_0_0_/_0.25)] focus:bg-panel focus:shadow-[inset_0_0_0_1.5px_var(--color-text)]";

/** Label above a field. */
export const labelClass = "mb-1.5 block text-[13px] font-medium text-white/80";
