// Every other language's server lines, from the app's packs (server-lines.ts reads English). The server loads this when
// it starts (apps/server/index.ts), and so does a test that checks a line in another language; before that, a line reads in
// English. Only tests that load this read a translation, so only they run with the locale tests (scripts/ci-scope.mjs).
import de from "../web/src/locales/de.json" with { type: "json" };
import es from "../web/src/locales/es.json" with { type: "json" };
import fr from "../web/src/locales/fr.json" with { type: "json" };
import hi from "../web/src/locales/hi.json" with { type: "json" };
import it from "../web/src/locales/it.json" with { type: "json" };
import ja from "../web/src/locales/ja.json" with { type: "json" };
import ko from "../web/src/locales/ko.json" with { type: "json" };
import pl from "../web/src/locales/pl.json" with { type: "json" };
import ptBr from "../web/src/locales/pt-br.json" with { type: "json" };
import ru from "../web/src/locales/ru.json" with { type: "json" };
import tr from "../web/src/locales/tr.json" with { type: "json" };
import uk from "../web/src/locales/uk.json" with { type: "json" };
import vi from "../web/src/locales/vi.json" with { type: "json" };
import zhTw from "../web/src/locales/zh-tw.json" with { type: "json" };
import zh from "../web/src/locales/zh.json" with { type: "json" };
import { addServerLinePacks } from "./server-lines.ts";

addServerLinePacks({ de, es, fr, hi, it, ja, ko, pl, "pt-br": ptBr, ru, tr, uk, vi, zh, "zh-tw": zhTw });
