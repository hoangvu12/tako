import { cn } from "@/lib/cn";
import { Icon } from "@/components/atoms/icons/Icon";

export const PICKER_PILL = cn(
  "group inline-flex h-7 min-w-0 max-w-[240px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 pl-3 pr-2 text-[13px] leading-[18px] tracking-[-0.08px] text-ink",
  "[transition:color_100ms_ease,background-color_100ms_ease] hover:bg-ink/[0.09] aria-expanded:bg-ink/[0.09]",
  "outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
);

export function PickerPillChevron() {
  return <Icon name="chevron-down" size={10} className="shrink-0 text-ink/[0.66] transition-[rotate] duration-150 ease-out group-aria-expanded:rotate-180 group-aria-expanded:text-ink motion-reduce:transition-none" />;
}
