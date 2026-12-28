export const DRAWER_ACTIONS = "drawer:flex drawer:flex-col-reverse drawer:items-stretch drawer:gap-2 drawer:px-4 drawer:pb-(--window-end) drawer:pt-(--over-actions,12px) drawer:[&_[data-button-look]]:m-0 drawer:[&_[data-button-look]]:flex-none";
export const DRAWER_STUCK_ACTIONS = `${DRAWER_ACTIONS} drawer:sticky drawer:-bottom-(--window-end) drawer:z-1 drawer:-mx-4 drawer:-mb-(--window-end) drawer:bg-(--window-page)`;
export const DRAWER_CARD = "flex flex-col gap-0.5 overflow-hidden rounded-[16px] *:rounded-none";
export const RUNNING_WORDS = "px-2.5 text-label text-ink-secondary drawer:px-1 drawer:text-lead";
export const DRAWER_CLOSE = "drawer:size-11 drawer:bg-menu drawer:text-ink drawer:[&_.ui-icon]:size-4.5";
