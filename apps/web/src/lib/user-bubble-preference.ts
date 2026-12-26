import { savedChoice } from "./saved-choice";

export const USER_BUBBLE_COLOR_KEY = "tako-color-user-bubbles";

const colored = savedChoice(USER_BUBBLE_COLOR_KEY, (saved) => saved !== "0", (enabled) => (enabled ? "1" : "0"));

export const readColorUserBubbles = colored.read;
export const setColorUserBubbles = colored.save;
export const useColorUserBubbles = (): boolean => colored.useChoice();
