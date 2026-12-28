import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { OFFER_GROUPS, OFFERS } from "./tab-kinds";

const HEADING = { chat: "side.new.chat", bots: "side.new.bots", devices: "side.new.devices", new: "side.new.new" } as const;

export function NewPage({ bot }: { bot: Bot }) {
  return (
    <div data-side-new className="min-w-0 flex-1 overflow-y-auto px-3 pb-8 pt-10">
      <div className="mx-auto flex max-w-[660px] flex-col gap-9">
        {OFFER_GROUPS.map((group) => (
          <section key={group} aria-label={t(HEADING[group])} className="not-has-[[data-side-offer]]:hidden">
            <h2 className="m-0 mb-2 px-3 text-[13px] font-medium leading-[18px] text-ink-secondary">{t(HEADING[group])}</h2>
            {OFFERS.filter(({ under }) => under === group).map(({ Rows }, index) => <Rows key={index} bot={bot} />)}
          </section>
        ))}
      </div>
    </div>
  );
}
