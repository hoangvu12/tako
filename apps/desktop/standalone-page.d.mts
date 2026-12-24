export function standalonePage(page: {
  title: string;
  tako: "crying" | "happy" | "laptop" | "laptopCrying";
  /** trusted markup; escape every value before it goes in */
  content: string;
  dark?: boolean;
}): string;
