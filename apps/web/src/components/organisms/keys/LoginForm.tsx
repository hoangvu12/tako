import { use, useId, useState, type FormEvent, type ReactNode } from "react";
import { LockKeyhole } from "@/icons";

import type { LoginBots } from "../../../../../../packages/shared/logins";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TextField } from "@/components/atoms/TextField";
import { Radio, RadioGroup } from "@/components/atoms/Radio";
import { PasswordField } from "@/components/atoms/PasswordField";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { Button } from "@/components/atoms/Button";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { DRAWER_STUCK_ACTIONS } from "@/components/molecules/drawer-look";
import { Rows } from "@/components/molecules/RowGroup";
import { InDrawer } from "@/components/molecules/Window";
import type { LoginFieldsInput } from "@/state/server-data/logins";
import { friendlyError } from "@/lib/plain-error";
import { WhoCanUse } from "./WhoCanUse";
import { Problem } from "@/components/molecules/Problem";

// Security: the browser is asked not to fill or remember these fields, what was typed is dropped once saved, and a
// saved password is never shown.

const LINE = "flex flex-col gap-1 drawer:gap-1.5";

export function LoginForm({
  site,
  username = true,
  replacing = false,
  submitLabel,
  onSubmit,
  onCancel,
  remove,
  children,
  autoFocus = false,
  compact = false,
}: {
  site?: { value: string; onChange: (value: string) => void };
  username?: boolean;
  replacing?: boolean;
  submitLabel: string;
  onSubmit: (fields: LoginFieldsInput) => Promise<void>;
  onCancel?: () => void;
  remove?: ReactNode;
  children?: ReactNode;
  autoFocus?: boolean;
  compact?: boolean;
}) {
  const id = useId();
  const size = compact ? "window" : "card";
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (!replacing && !password) { setError(t("logins.passwordNeeded")); return; }
    setPending(true);
    setError(null);
    try {
      await onSubmit({ username: user.trim(), password, totp: totp.trim() });
      setPassword("");
      setTotp("");
    } catch (cause) {
      setError(friendlyError(cause, t("logins.saveError")));
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className={cn("flex flex-col", compact ? "gap-3 drawer:gap-4" : "gap-2.5")} aria-busy={pending} data-login-form>
      {site && (
        <label className={LINE}>
          <span className={fieldLabelCls}>{t("logins.site")}</span>
          <TextField size={size} name="site" inputMode="url" autoComplete="off" spellCheck={false} required maxLength={2048}
            placeholder="accounts.example.com" value={site.value} onValueChange={site.onChange}
            disabled={pending} autoFocus={autoFocus} />
        </label>
      )}
      {username && (
        <label className={LINE}>
          <span className={fieldLabelCls}>{t("logins.username")}</span>
          <TextField size={size} name="username" autoComplete="off" spellCheck={false} maxLength={512} value={user}
            onValueChange={setUser} disabled={pending} autoFocus={autoFocus && !site} />
        </label>
      )}
      <div className={LINE}>
        <label htmlFor={`${id}-password`} className={fieldLabelCls}>{t(replacing ? "logins.passwordKeep" : "logins.password")}</label>
        <PasswordField id={`${id}-password`} showLabel={t("automations.address.revealSecret")} size={size} name="password" autoComplete="new-password" spellCheck={false} maxLength={512} value={password}
          required={!replacing} placeholder="••••••••" onValueChange={setPassword} disabled={pending}
          autoFocus={autoFocus && !site && !username} />
      </div>
      <div className={LINE}>
        <label htmlFor={`${id}-code`} className={fieldLabelCls}>{t(replacing ? "logins.totpKeep" : "logins.totp")}</label>
        <PasswordField id={`${id}-code`} showLabel={t("automations.address.revealSecret")} size={size} name="totp" autoComplete="off" spellCheck={false} maxLength={2048} value={totp}
          onValueChange={setTotp} disabled={pending} aria-describedby={compact ? undefined : `${id}-totp`} />
        {!compact && <span id={`${id}-totp`} className="px-2.5 text-small text-ink-tertiary">{t("logins.totpHint")}</span>}
      </div>
      {compact ? <LoginChoices>{children}</LoginChoices> : children}
      {!compact && (
        <p className="m-0 flex items-start gap-1 px-2.5 text-small text-ink-tertiary">
          <LockKeyhole size={11} aria-hidden="true" className="mt-[3px] shrink-0" /> {t("logins.private")}
        </p>
      )}
      <Problem>{error}</Problem>
      <div className={cn("flex flex-wrap justify-end gap-2", DRAWER_STUCK_ACTIONS)}>
        {remove && <div className="me-auto max-sm:order-last max-sm:basis-full drawer:contents">{remove}</div>}
        {onCancel && (
          <Button size={size} onClick={onCancel} disabled={pending} className="drawer:hidden">{t("logins.cancel")}</Button>
        )}
        <Button size={size} look="primary" busy={pending} type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}

export function LoginChoices({ children }: { children?: ReactNode }) {
  return use(InDrawer)
    ? <Rows className="rows-on-phone rows-wrap-hints">{children}</Rows>
    : <div className="flex flex-col gap-2.5 px-2.5 empty:hidden">{children}</div>;
}

interface LoginBotPickerProps {
  value: LoginBots;
  onChange: (value: LoginBots) => void;
  bots: ReadonlyArray<{ id: string; name: string }>;
  disabled?: boolean;
}

export function LoginBotPicker({ value, onChange, bots, disabled = false }: LoginBotPickerProps) {
  const chosen = value === "all" ? [] : value;
  const [savedElsewhere] = useState(() => chosen.filter((id) => !bots.some((bot) => bot.id === id)));
  const unlisted = savedElsewhere.filter((id) => !bots.some((bot) => bot.id === id));
  const choices = [...bots, ...unlisted.map((id) => ({ id, name: t("settings.logins.unlistedBot") }))];
  if (use(InDrawer)) return <WhoCanUse value={value} choices={choices} onChange={onChange} disabled={disabled} />;
  return (
    <fieldset className="flex flex-col gap-1.5 touch:gap-0" disabled={disabled}>
      <legend className="mb-1 text-label text-ink-secondary">{t("settings.logins.whoCanUse")}</legend>
      <RadioGroup label={t("settings.logins.whoCanUse")} value={value === "all" ? "all" : "chosen"} onValueChange={(next) => onChange(next === "all" ? "all" : chosen)} disabled={disabled} className="flex flex-col gap-1.5 touch:gap-0">
        <ChoiceLabel box={<Radio value="all" />}>{t("settings.logins.allBots")}</ChoiceLabel>
        <ChoiceLabel box={<Radio value="chosen" />}>{t("settings.logins.onlyThese")}</ChoiceLabel>
      </RadioGroup>
      {value !== "all" && (
        <div className={cn("ms-6 flex flex-col gap-1 touch:gap-0", choices.length > 6 && "max-h-40 overflow-y-auto")}>
          {choices.map((bot) => (
            <ChoiceLabel key={bot.id} box={<Checkbox disabled={disabled} checked={chosen.includes(bot.id)}
              onCheckedChange={(isChosen) => onChange(isChosen ? [...chosen, bot.id] : chosen.filter((id) => id !== bot.id))} />}>
              <span className="truncate">{bot.name}</span>
            </ChoiceLabel>
          ))}
        </div>
      )}
    </fieldset>
  );
}
