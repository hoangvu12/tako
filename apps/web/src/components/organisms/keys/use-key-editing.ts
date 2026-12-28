import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { keyEntry, keyForInstance, looksLikeOtherKey, savedState, type KeyId } from "./key-catalog";
import { checkKey, cleanKey, looksLikeKey, saveKey } from "./key-save";
import { keyCheckView, keyWorks, type KeyCheckAnswer } from "./key-check-view";
import type { KeyStatus } from "./parts";

const SERVER_WITHOUT_ADDRESS = "https://openrouter.ai/api/v1";

function serverName(url: string | undefined): string {
  try {
    return new URL(url || SERVER_WITHOUT_ADDRESS).hostname;
  } catch {
    return "OpenRouter";
  }
}

export type KeyEditing = ReturnType<typeof useKeyEditing>;

export function useKeyEditing({ id, row: rowId = id, rejected: rejectedHere, onSaved }: { id: KeyId; row?: KeyId; rejected?: boolean; onSaved?: () => void }) {
  const { state, dispatch } = useStore();
  const api = useDeviceApi();
  const askConfirm = useAskOnBotDevice();
  const [draft, setDraft] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState<"checking before saving" | "saving" | "checking" | "removing" | null>(null);
  const isSaving = busy === "checking before saving" || busy === "saving";
  const isChecking = busy === "checking before saving" || busy === "checking";
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const [works, setWorks] = useState(false);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"input" | "replace" | null>(null);
  const [checkAnswer, setCheck] = useState<KeyCheckAnswer | null>(null);
  const [unsure, setUnsure] = useState<string | null>(null);

  useEffect(() => {
    const goal = focusAfter.current;
    if (!goal) return;
    focusAfter.current = null;
    (goal === "input" ? inputRef.current : replaceRef.current)?.focus();
  });

  const entry = keyEntry(id);
  const row = keyEntry(rowId);
  const target = entry.target;
  if (!target) throw new Error(`${id} is not saved by a key row`);
  const label = t(entry.labelKey);
  const saved = savedState(entry, state.config);
  const checkName = entry.id === "openaiCompat" && state.config ? serverName(state.config.openaiCompat?.url) : entry.name;
  const check = checkAnswer ? keyCheckView(checkAnswer, checkName) : null;
  const engineRejected = (state.instances ?? []).some((instance) => instance.access === "api" && keyForInstance(instance.instanceId) === entry.id
    && instance.snapshot.state === "available" && instance.snapshot.authenticated === false);
  const rejected = !works && (rejectedHere ?? (saved.configured && engineRejected));
  const failure = problem ?? (rejected && !busy && !check ? t("keys.testRejected") : null);
  const checkedBad = check?.tone === "bad";
  const other = draft ? looksLikeOtherKey(row, draft) : null;

  const status: KeyStatus = busy === "saving" ? { tone: "busy", text: t("keys.row.saving") }
    : busy === "removing" ? { tone: "busy", text: t("keys.row.removing") }
      : isChecking ? { tone: "busy", text: t("common.checking") }
        : (failure || checkedBad) && saved.configured ? { tone: "bad", text: t("keys.row.didntWork") }
          : saved.configured ? { tone: "ok", text: target.test || target.verifiedOnSave || works ? t("keys.connected") : t("common.saved") }
            : null;

  const providerTest = target.test && target.test !== "treg" ? target.test : undefined;
  const showCheck = (answer: KeyCheckAnswer) => {
    setCheck(answer);
    setWorks(keyWorks(keyCheckView(answer, checkName)));
    setVerdict(null);
    setProblem(null);
  };

  const start = () => {
    busyRef.current = true;
    return ++generation.current;
  };
  const finish = (mine: number) => {
    if (mine !== generation.current) return;
    busyRef.current = false;
    setBusy(null);
  };

  const runCheck = async (mine: number) => {
    if (!target.test) return;
    setBusy("checking");
    try {
      const answer = await checkKey(target.test, undefined, api);
      if (mine === generation.current) {
        if (providerTest) showCheck(answer.answer);
        else {
          setWorks(answer.ok);
          setVerdict(answer.ok ? answer.text : null);
          setProblem(answer.ok ? null : answer.text);
        }
      }
    } catch (cause) {
      if (mine === generation.current) setProblem(friendlyError(cause));
    }
  };

  const save = async (raw: string, anyway = false) => {
    const value = cleanKey(raw);
    if (busyRef.current || !value) return;
    if (!looksLikeKey(value)) {
      setNotice(t("keys.notAKey"));
      return;
    }
    const mine = start();
    const hadFocus = document.activeElement === inputRef.current;
    setProblem(null);
    setNotice(null);
    setVerdict(null);
    setWorks(false);
    setUnsure(null);
    const confirmed = anyway && check?.confirm ? checkAnswer : null;
    setCheck(confirmed);
    let checked: KeyCheckAnswer | null = null;
    try {
      if (providerTest && !confirmed) {
        setBusy("checking before saving");
        const answer = await checkKey(providerTest, { key: value }, api);
        if (mine !== generation.current) return;
        checked = answer.answer;
        const view = keyCheckView(answer.answer, checkName);
        if (view.blocks || view.confirm) {
          setCheck(answer.answer);
          if (view.confirm) setUnsure(value);
          return;
        }
      }
      setBusy("saving");
      const status = await saveKey(target, value, !saved.configured, api);
      dispatch({ type: "configStatus", config: status });
      const now = target.saved(status);
      setDraft("");
      setReplacing(false);
      if (hadFocus) focusAfter.current = now.configured ? "replace" : "input";
      if (!now.configured) setProblem(t("keys.row.notKept"));
      if (now.configured) onSaved?.();
      if (checked && now.configured) showCheck(checked);
      else if (!checked && !confirmed && now.configured && target.test) await runCheck(mine);
    } catch (cause) {
      if (mine === generation.current) setProblem(friendlyError(cause));
    } finally {
      finish(mine);
    }
  };

  const recheck = async () => {
    if (busyRef.current) return;
    const mine = start();
    setVerdict(null);
    setProblem(null);
    try {
      await runCheck(mine);
    } finally {
      finish(mine);
    }
  };

  const remove = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (!(await askConfirm({ title: t("keys.row.removeTitle", { label }), body: t("keys.row.removeBody"), confirmLabel: t("keys.row.remove") }))) {
      busyRef.current = false;
      return;
    }
    generation.current += 1;
    setBusy("removing");
    setProblem(null);
    setVerdict(null);
    setCheck(null);
    setUnsure(null);
    setWorks(false);
    try {
      const status = await saveKey(target, "", false, api);
      dispatch({ type: "configStatus", config: status });
      setReplacing(false);
      setDraft("");
    } catch (cause) {
      setProblem(friendlyError(cause));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const startEditing = () => {
    setReplacing(saved.configured);
    setDraft("");
    setNotice(null);
    setProblem(null);
    setVerdict(null);
    setCheck(null);
    setUnsure(null);
  };

  const changeDraft = (value: string) => {
    if (draft) finish(++generation.current);
    setDraft(value);
    setNotice(null);
    setProblem(null);
    setCheck(null);
    setUnsure(null);
  };

  const dropDraft = () => {
    if (draft) changeDraft("");
    setReplacing(false);
    setNotice(null);
    setProblem(null);
  };

  const cancelReplace = () => {
    if (busy === "saving") return;
    dropDraft();
    focusAfter.current = "replace";
  };

  return {
    entry, row, target, label, saved, isPointer: row.id !== entry.id,
    draft, changeDraft, dropDraft, replacing, startEditing, cancelReplace, inputRef, replaceRef,
    busy, isSaving, isChecking, status, failure, checkedBad, notice, verdict, check, other,
    save, recheck, remove,
    saveAnyway: unsure && check?.confirm ? () => void save(unsure, true) : undefined,
  };
}
