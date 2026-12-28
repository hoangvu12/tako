import { activeLocale } from "@/lib/i18n";
import type { Money } from "../../../../../../../packages/shared/cards/card";

export const shortMoney = ({ amount, currency }: Money): string =>
  new Intl.NumberFormat(activeLocale(), { style: "currency", currency, trailingZeroDisplay: "stripIfInteger" }).format(amount);
