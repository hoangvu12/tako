/** Days of the week as a card stores them, in the order it draws them. */
export const WEEKDAYS: readonly string[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const NAMES: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export function weekdaysInWords(days: readonly unknown[]): string {
  const picked = WEEKDAYS.filter((day) => days.includes(day));
  if (picked.length === 7) return "Every day";
  if (picked.join() === "mon,tue,wed,thu,fri") return "Weekdays";
  if (picked.join() === "sat,sun") return "Weekends";
  return picked.map((day) => NAMES[day]).join(", ");
}
