import { namesPurchase } from "./purchase.ts";
import { cleanedName, wholeWords } from "./words-in-names.ts";

type Language = "en" | "es" | "de" | "fr" | "it" | "pt" | "pl" | "tr" | "vi" | "ru" | "uk";
type LanguageWithoutWordGaps = "ja" | "zh" | "ko" | "hi";

const COMMITS: Readonly<Record<Language, readonly string[]>> = {
  en: [
    "send|resend|forward|post|repost|publish|tweet|reply|comment|delete|remove|erase|discard|wipe|share|invite|book|reserve|confirm|submit|approve|accept|agree|allow|authori[sz]e|grant|revoke|sign up|register|enrol+|rsvp",
    "schedule|upload|merge|squash|deploy|release|install|uninstall|reset|restart|shut down|disable|deactivate|suspend|terminate|ban|kick|unsubscribe|follow|unfollow|transfer|withdraw|donate|redeem|claim|bid|vote|call|go live|roll ?back|push",
    "(?:move|send) to (?:the )?(?:trash|bin|junk|spam)|(?:empty|clear) (?:the )?(?:trash|bin|junk|spam|all|history|data|folder)|make (?:it )?(?:public|private)|public|publicly|everyone|anyone with the link",
    "create (?:an? |my |your |the |new )*(?:account|event|meeting|issue|pull request|ticket|task|project|post|page|user|group|team|channel|repository|key|token|link|invoice)|close (?:my |your |the )?(?:account|issue|pull request|ticket)|add (?:as )?(?:friend|contact|member|people|user)s?|apply now",
    "cancel (?:(?:my|your|the|this) )?(?:order|booking|reservation|subscription|membership|plan|appointment|meeting|event|flight|ticket|trip|ride|stay|transfer|payment|account|delivery)",
  ],
  es: [
    "enviar|reenviar|publicar|responder|comentar|eliminar|borrar|quitar|suprimir|compartir|invitar|reservar|confirmar|aceptar|aprobar|autorizar|permitir|registrarse|registrarme|crear|suscribirse|transferir|donar|subir|programar|fusionar|desplegar|seguir|bloquear|denunciar|restablecer|desactivar|votar|llamar|público|pública",
    "mover a la papelera|vaciar(?: la)? papelera|cancelar (?:(?:el|la|mi|tu) )?(?:pedido|reserva|suscripción|cita|vuelo|reunión|evento)",
  ],
  de: [
    "senden|absenden|verschicken|versenden|weiterleiten|posten|veröffentlichen|antworten|kommentieren|löschen|entfernen|verwerfen|teilen|freigeben|einladen|buchen|reservieren|bestätigen|einreichen|genehmigen|akzeptieren|annehmen|zustimmen|erlauben|zulassen|registrieren|erstellen|anlegen|abonnieren|kündigen|überweisen|spenden|stornieren|planen|hochladen|zusammenführen|installieren|deinstallieren|zurücksetzen|deaktivieren|blockieren|melden|folgen|abstimmen|anrufen|öffentlich",
    "in den papierkorb(?: verschieben)?|papierkorb leeren|(?:termin|bestellung|flug|buchung|abo) absagen",
  ],
  fr: [
    "envoyer|transférer|publier|poster|répondre|commenter|supprimer|effacer|retirer|partager|inviter|réserver|confirmer|soumettre|valider|accepter|approuver|autoriser|s['’]inscrire|créer|s['’]abonner|suivre|virer|faire un don|téléverser|importer|planifier|programmer|fusionner|déployer|installer|désinstaller|réinitialiser|désactiver|bloquer|signaler|voter|appeler|public|publique",
    "(?:déplacer vers|mettre à) la corbeille|vider la corbeille|annuler (?:(?:la|ma|mon|le) )?(?:commande|réservation|abonnement|rendez-vous|vol|réunion)",
  ],
  it: [
    "inviare?|invia|inoltra|spedisci|pubblica|rispondi|commenta|elimina|cancella|rimuovi|scarta|condividi|invita|prenota|conferma|accetta|accetto|approva|autorizza|consenti|permetti|registrati|iscriviti|crea|carica|trasferisci|bonifico|dona|segui|pianifica|programma|unisci|installa|disinstalla|reimposta|disattiva|blocca|segnala|vota|chiama|pubblico|pubblicamente",
    "sposta nel cestino|svuota(?: il)? cestino|rendi pubblic[oa]|annulla (?:(?:il|la|l['’]) ?)?(?:ordine|prenotazione|abbonamento|appuntamento|volo|riunione|evento)",
  ],
  pt: [
    "enviar|encaminhar|publicar|postar|responder|comentar|excluir|eliminar|apagar|remover|descartar|compartilhar|partilhar|convidar|reservar|confirmar|aceitar|aceito|concordar|concordo|aprovar|autorizar|permitir|cadastrar|cadastre-se|registrar|registar|inscrever-se|criar|carregar|transferir|doar|seguir|assinar|agendar|mesclar|instalar|desinstalar|redefinir|desativar|bloquear|denunciar|votar|ligar|público|pública",
    "fazer upload|mover para (?:a lixeira|o lixo)|esvaziar(?: a)? lixeira|tornar públic[oa]|cancelar (?:(?:o|a|meu|minha) )?(?:pedido|reserva|assinatura|consulta|voo|reunião|evento)",
  ],
  pl: [
    "wyślij|prześlij|przekaż|opublikuj|odpowiedz|skomentuj|usuń|skasuj|odrzuć|udostępnij|zaproś|zarezerwuj|potwierdź|zatwierdź|akceptuj|akceptuję|zaakceptuj|zgadzam się|zezwól|zarejestruj(?: się)?|zapisz się|utwórz|stwórz|subskrybuj|obserwuj|przelej|wpłać|zaplanuj|scal|dołącz|zainstaluj|odinstaluj|zresetuj|wyłącz|zablokuj|zgłoś|zagłosuj|zadzwoń|publiczn[yea]|publicznie",
    "przenieś do kosza|opróżnij kosz|anuluj (?:zamówienie|rezerwację|subskrypcję|wizytę|lot|spotkanie|wydarzenie)",
  ],
  tr: [
    "gönder|ilet|yayınla|yayımla|paylaş|yanıtla|cevapla|yorum yap|sil|kaldır|davet et|rezervasyon yap|rezerve et|onayla|kabul et|kabul ediyorum|izin ver|kaydol|kayıt ol|üye ol|oluştur|abone ol|takip et|bağış yap|havale|havale et|transfer et|yükle|planla|birleştir|katıl|kur|sıfırla|devre dışı bırak|engelle|bildir|şikayet et|oy ver|herkese açık",
    "çöp kutusuna taşı|çöpü boşalt|çöp kutusunu boşalt|(?:siparişi|rezervasyonu|aboneliği|randevuyu|uçuşu|toplantıyı|etkinliği) iptal et",
  ],
  vi: [
    "gửi|chuyển tiếp|đăng|đăng bài|xuất bản|trả lời|phản hồi|bình luận|xóa|xoá|gỡ|gỡ bỏ|chia sẻ|mời|đặt chỗ|đặt phòng|đặt vé|đặt bàn|đặt lịch|xác nhận|chấp nhận|đồng ý|phê duyệt|duyệt|cho phép|đăng ký|tạo|theo dõi|chuyển tiền|chuyển khoản|quyên góp|tải lên|lên lịch|hợp nhất|tham gia|cài đặt ứng dụng|gỡ cài đặt|đặt lại|chặn|báo cáo|bỏ phiếu|gọi|công khai",
    "(?:chuyển|bỏ) vào thùng rác|(?:dọn sạch|làm trống) thùng rác|(?:hủy|huỷ) (?:đơn hàng|đơn|đặt chỗ|đặt phòng|vé|chuyến bay|lịch hẹn|cuộc họp|sự kiện|đăng ký)",
  ],
  ru: [
    "отправить|переслать|опубликовать|разместить|ответить|комментировать|удалить|стереть|убрать|поделиться|пригласить|забронировать|подтвердить|подтверждаю|принять|согласиться|согласен|согласна|одобрить|разрешить|зарегистрироваться|создать|подписаться|отписаться|перевести|пожертвовать|загрузить|запланировать|объединить|вступить|присоединиться|установить|сбросить|отключить|заблокировать|пожаловаться|проголосовать|позвонить|публичн(?:ый|ая|ое|о)|доступно всем",
    "переместить в корзину|в корзину для мусора|очистить(?: корзину| историю)?|отменить (?:заказ|бронь|бронирование|подписку|рейс|встречу|запись|событие)",
  ],
  uk: [
    "надіслати|відправити|переслати|опублікувати|відповісти|коментувати|видалити|стерти|прибрати|поділитися|запросити|забронювати|підтвердити|підтверджую|прийняти|погодитися|погоджуюсь|схвалити|дозволити|зареєструватися|створити|підписатися|відписатися|переказати|пожертвувати|завантажити|запланувати|об['’ʼ]єднати|приєднатися|встановити|скинути|вимкнути|заблокувати|поскаржитися|проголосувати|зателефонувати|публічн(?:ий|а|е|о)",
    "перемістити (?:до|в) кошика?|очистити(?: кошик| історію)?|скасувати (?:замовлення|бронювання|підписку|рейс|зустріч|запис|подію)",
  ],
};

const COMMITS_AT_THE_START: Readonly<Record<Language, string>> = {
  en: "save|update|apply|merge|create|join|report|block", es: "guardar|actualizar|unirse", de: "speichern|aktualisieren|beitreten", fr: "enregistrer|mettre à jour|rejoindre",
  it: "salva|aggiorna|partecipa", pt: "salvar|guardar|atualizar|participar", pl: "zapisz|zaktualizuj", tr: "kaydet|güncelle", vi: "lưu|cập nhật", ru: "сохранить|обновить", uk: "зберегти|оновити",
};

const COMMITS_ALONE: Readonly<Record<Language, string>> = {
  en: "yes|ok|okay|finish|done|like|connect", es: "sí|finalizar|listo|hecho|me gusta", de: "ja|fertigstellen|fertig|gefällt mir", fr: "oui|terminer|terminé|j['’]aime",
  it: "sì|fine|fatto|mi piace", pt: "sim|finalizar|concluído|pronto|curtir", pl: "tak|zakończ|gotowe|lubię to", tr: "evet|tamam|beğen|bitir|bitti", vi: "có|được|thích|hoàn tất|xong", ru: "да|ок|готово|завершить|нравится", uk: "так|ок|готово|завершити|подобається",
};

const COMMITS_WITHOUT_WORD_GAPS: Readonly<Record<LanguageWithoutWordGaps, string>> = {
  ja: "送信|転送|投稿|公開|返信|コメントする|削除|破棄|共有|シェア|招待|予約|確定|確認する|申し込|申込|承認|承諾|同意|許可|登録|保存|振込|キャンセルする|アップロード|作成|ゴミ箱|空にする|マージ|入札|参加する|フォローする|ブロックする|報告する|インストール|リセット|投票|寄付|^(?:はい|完了|いいね)[。!！]?$",
  zh: "发送|傳送|发布|發佈|發布|发表|發表|转发|轉發|回复|回覆|回復|评论|評論|留言|删除|刪除|移除|清空|分享|共享|邀请|邀請|预订|預訂|预约|預約|确认|確認|确定|確定|提交|送出|批准|同意|接受|允许|允許|授权|授權|注册|註冊|创建|创立|建立|新建|关注|關注|订阅|訂閱|退订|转账|轉帳|轉賬|捐款|捐赠|捐贈|上传|上傳|保存|儲存|合并|合併|安装|安裝|卸载|重置|禁用|停用|屏蔽|封鎖|举报|檢舉|投票|报名|報名|申请|申請|加入群|公开|公開|回收站|垃圾桶|注销|取消(?:订单|訂單|预订|預訂|预约|預約|订阅|訂閱|航班|会议|會議)|^(?:是|好|好的|完成|赞|讚|点赞)$",
  ko: "보내기|전송|전달|게시|발행|답장|답글|댓글|삭제|제거|지우기|비우기|공유|초대|예약|예매|확인|제출|승인|수락|동의|허용|등록|가입|탈퇴|만들기|생성|저장|업로드|올리기|구독|팔로우|송금|이체|기부|병합|설치|초기화|비활성화|차단|신고|투표|참여|공개|휴지통|(?:주문|예약|구독|항공편|회의|일정) ?취소|^(?:예|네|완료|좋아요)$",
  hi: "भेजें|पोस्ट करें|प्रकाशित करें|जवाब दें|टिप्पणी करें|हटाए[ंँ]|मिटाए[ंँ]|साझा करें|शेयर करें|आमंत्रित करें|बुक करें|आरक्षित करें|पुष्टि करें|सबमिट करें|जमा करें|स्वीकार करें|सहमत|अनुमति दें|पंजीकरण करें|सहेजें|अपलोड करें|बनाए[ंँ]|शेड्यूल करें|ट्रैश में|खाली करें|मर्ज करें|सार्वजनिक|सदस्यता लें|फ़ॉलो करें|फॉलो करें|ब्लॉक करें|रिपोर्ट करें|दान करें|^(?:हाँ|ठीक है)$",
};

const COMMIT_WORDS = [
  new RegExp(wholeWords(...Object.values(COMMITS).flat()), "giu"),
  new RegExp(String.raw`^(?:${cleanedName(Object.values(COMMITS_AT_THE_START).join("|"))})(?![\p{L}\p{N}])`, "giu"),
  new RegExp(`^(?:${cleanedName(Object.values(COMMITS_ALONE).join("|"))})[.!]?$`, "giu"),
  new RegExp(Object.values(COMMITS_WITHOUT_WORD_GAPS).join("|"), "gu"),
];

const ONLY_LOOKS_LIKE_IT = new RegExp(wholeWords(
  "(?:accept|allow|agree to)(?: all)?(?: optional| necessary| essential)?(?: cookies)|accept all|(?:view|read|next|previous|latest|see|show|open) (?:the )?(?:post|comment|reply|call|release)s?|post ?code|share price|public transport",
  "(?:save|post) for later|remove (?:filters?|from (?:cart|bag|basket))|(?:apply|update|clear|reset) (?:all )?(?:filters?|cart|bag|basket|quantity|coupon|code|promo code|discount|search|zoom)",
  "aceptar (?:todas?|todos)(?: las cookies)?|aceptar (?:las )?cookies|(?:quitar|eliminar) del carrito|guardar para (?:más tarde|después)|seguir (?:leyendo|comprando)",
  "alle(?: cookies)? (?:akzeptieren|annehmen|erlauben)|cookies (?:akzeptieren|erlauben)|allen? zustimmen|aus dem warenkorb entfernen|für später speichern",
  "tout accepter|accepter (?:tout|(?:tous )?les cookies)|(?:retirer|supprimer) du panier|enregistrer pour plus tard",
  "accetta (?:tutti|tutto)(?: i cookie)?|accetta i cookie|carica altr[oi]|aceitar (?:todos|tudo)(?: os cookies)?|aceitar cookies|carregar mais|akceptuj wszystkie|zaakceptuj wszystkie|tümünü kabul et|chấp nhận tất cả|đăng nhập|đăng xuất|theo dõi đơn hàng",
  "принять (?:все|всё)(?: cookie)?|загрузить ещё|загрузить еще|прийняти (?:все|всі)|завантажити ще",
), "giu");
const ONLY_LOOKS_LIKE_IT_WITHOUT_WORD_GAPS = /接受(?:所有|全部)|全部接受|查看(?:评论|評論|留言)|모두 (?:동의|수락|허용)|(?:댓글|답글) 보기/gu;

const LETTERS_READ = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Devanagari}ーｰʼ]$/u;
const LETTERS_OF_OTHER_LANGUAGES = /[åæøőűșțşţěřůčšžťďňľĺŕāēīūķļņģėįųðþјљњћђџўѓќ]/iu;
const LANGUAGES_READ: ReadonlySet<string> = new Set([...Object.keys(COMMITS), ...Object.keys(COMMITS_WITHOUT_WORD_GAPS)]);

function canRead(name: string, pageLanguage: string): boolean {
  const [language = ""] = pageLanguage.toLowerCase().split(/[-_]/u);
  if (language && !LANGUAGES_READ.has(language)) return false;
  const letters = name.normalize("NFC").match(/\p{L}/gu) ?? [];
  return letters.every((letter) => LETTERS_READ.test(letter)) && !LETTERS_OF_OTHER_LANGUAGES.test(letters.join(""));
}

function withoutCommitWords(controlName: string): { name: string; rest: string } {
  const name = cleanedName(controlName).replace(ONLY_LOOKS_LIKE_IT, " ").replace(ONLY_LOOKS_LIKE_IT_WITHOUT_WORD_GAPS, " ").trim();
  return { name, rest: COMMIT_WORDS.reduce((left, one) => left.replace(one, " "), name) };
}

export const readableName = (name: string): string => /[\p{L}\p{N}]/u.test(name) ? name.trim() : "";

export function commitsByName(controlName: string): boolean {
  const { name, rest } = withoutCommitWords(controlName);
  return rest !== name || namesPurchase(controlName);
}

export const buttonCommits = (name: string, pageLanguage = ""): boolean => commitsByName(name) || !canRead(name, pageLanguage);

export function linkCommits(linkName: string): boolean {
  const { name, rest } = withoutCommitWords(linkName);
  return rest !== name && !/\p{L}/u.test(rest);
}
