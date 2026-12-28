import type { HomeVault } from "../home/vault.ts";
import type { ToDoListStore } from "./to-do-list.ts";

export const toDoOnHome = (list: ToDoListStore, runOnHome: HomeVault["runOnHome"]) =>
  runOnHome({ toDosShown: list.shown, toDoArchive: list.archive, findToDo: list.find, addToDo: list.add, changeToDo: list.change, allowToDo: list.allow, removeToDo: list.remove });

export type ToDoOnHome = ReturnType<typeof toDoOnHome>;
