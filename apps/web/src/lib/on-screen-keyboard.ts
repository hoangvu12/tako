export const typesWithoutOnScreenKeyboard = () => window.matchMedia?.("(pointer: fine)").matches ?? false;
