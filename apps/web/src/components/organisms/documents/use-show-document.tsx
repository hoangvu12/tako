import { phoneBridge } from "@/lib/phone-bridge";
import { useStoreRef } from "@/state/store-ref";
import { DocumentPage } from "./DocumentPage";

export function useShowDocument(): (document: { botId: string; id: string; title: string }) => void {
  const { state, dispatch } = useStoreRef();
  return ({ botId, id, title: name }) => {
    const phone = phoneBridge();
    const bot = phone && state().bots.find((entry) => entry.id === botId);
    if (!phone || !bot) return dispatch({ type: "openTab", tab: { kind: "document", botId, documentId: id, name } });
    phone.haptic("light");
    const onClose = () => {};
    const show = (title: string) => phone.view({ kind: "page", title, body: <div className="px-3 pb-6"><DocumentPage titleIsAbove bot={bot} id={id} name={name} onTitle={(now) => { if (now !== title) show(now); }} /></div> }, onClose);
    show(name);
  };
}
