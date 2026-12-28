/** What the main bot keeps track of for the person: its to-do list for them. */

export const TO_DO_STATES = ["to-do", "in-progress", "done", "dropped"] as const;
export type ToDoState = (typeof TO_DO_STATES)[number];
export const TO_DO_WAITS_FOR = ["person", "bot", "other"] as const;
export type ToDoWaitsFor = (typeof TO_DO_WAITS_FOR)[number];

export const TO_DO_CHARS = { name: 120, line: 240, nextStep: 240, notes: 8_000, source: 200, lookInto: 300 } as const;
/** A done or dropped item leaves the list this long after its last change. */
export const TO_DO_CLOSED_SHOWN_MS = 7 * 24 * 60 * 60_000;

/** Their own message, word for word. `about` is the item's name at that time. */
export interface ToDoWish {
  about: string;
  text: string;
  threadId: string;
  messageId: string;
}

export interface ToDoItem {
  id: string;
  name: string;
  /** One line for the person under the name. May be empty. */
  line: string;
  /** The next useful step. May be empty. */
  nextStep: string;
  /** What the bot wrote down for itself to go on with. */
  notes: string;
  /** Who has to move next. null when nothing is pending, and always once it is done or dropped. */
  waitsFor: ToDoWaitsFor | null;
  state: ToDoState;
  /** Whether anything useful can be done before something changes. Always false while another item holds it up. */
  canActNow: boolean;
  /** The ids of the open items that have to be done first. */
  heldUpBy: string[];
  /** A local day, "2027-01-05". Past it, the item is still open until somebody closes it. */
  due?: string;
  /** When to look at it again, in local time: "2027-01-05", or "2027-01-05T10:00". */
  checkAgain?: string;
  /** Where it was found, in a few words. Missing when the person said it. */
  source?: string;
  /** What the person said when they allowed the bot to do this by itself. A check-in acts only on this or on a Never ask
   * rule. Gone once the item is done or dropped. */
  theirWish?: ToDoWish;
  addedAt: number;
  changedAt: number;
}

/** The body of `POST /api/to-do`. */
export interface ToDoInput {
  name: string;
  line?: string;
  nextStep?: string;
  notes?: string;
  waitsFor?: ToDoWaitsFor | null;
  state?: ToDoState;
  canActNow?: boolean;
  heldUpBy?: string[];
  due?: string | null;
  checkAgain?: string | null;
  source?: string;
}
/** The body of `PATCH /api/to-do/:id`: at least one field. A null day takes it away. */
export interface ToDoChange extends Partial<ToDoInput> {
  /** The id of the item this one is a double of. This one is dropped and leaves the list at once. */
  sameAs?: string;
}

/** `GET /api/to-do`: open items by date, the ones without a date after them, then the closed ones, newest first. */
export interface ToDoList {
  items: ToDoItem[];
}

/** What left the list: closed more than TO_DO_CLOSED_SHOWN_MS ago, a double, or removed by the person. */
export interface ArchivedToDo extends ToDoItem {
  sameAs?: string;
  removedAt?: number;
}
/** `GET /api/to-do/archive`, newest first. */
export interface ToDoArchive {
  items: ArchivedToDo[];
}

export const TO_DO_GROUPS = ["needs-you", "on-it", "waiting", "closed"] as const;
export type ToDoGroup = (typeof TO_DO_GROUPS)[number];

export const isOpenToDo = ({ state }: Pick<ToDoItem, "state">): boolean => state === "to-do" || state === "in-progress";

export function toDoGroup(item: Pick<ToDoItem, "state" | "waitsFor">): ToDoGroup {
  if (!isOpenToDo(item)) return "closed";
  if (item.waitsFor === "person") return "needs-you";
  return item.waitsFor === "other" ? "waiting" : "on-it";
}
