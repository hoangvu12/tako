export const NOT_INTO_A_NEIGHBOUR = "touch:[:is(button,a,input,select)+&]:before:start-0 touch:[&:has(+:is(button,a,input,select))]:before:end-0";
export const HALFWAY_TO_A_NEIGHBOUR = "touch:[:is(button,a,input,select)+&]:before:-start-1 touch:[&:has(+:is(button,a,input,select))]:before:-end-1";
export const AROUND_A_BOX_ALONE = "touch:[&:not(label_*)]:before:absolute touch:[&:not(label_*)]:before:-inset-3.5 touch:[&:not(label_*)]:before:content-['']";
