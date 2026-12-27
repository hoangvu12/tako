import { describe, expect, it } from "vite-plus/test";

import { buttonCommits, commitsByName, linkCommits, readableName } from "./commit-words.ts";

describe("what a button's name says a press on it does", () => {
  it.each([
    ["en", ["Send", "Send (Ctrl-Enter)", "Post", "Delete forever", "Share", "Book a table", "Confirm", "Reply", "Create account", "Cancel order", "Yes", "Save changes", "Pay", "Schedule Event", "Move to trash", "Move to Bin", "Empty bin", "Make public", "Create event", "Create issue", "Squash and merge", "Place bid", "Cancel flight", "Upload", "Upgrade to Pro", "Start free trial", "Go live", "Done"]],
    ["es", ["Enviar", "Publicar", "Eliminar", "Compartir", "Reservar mesa", "Confirmar", "Sí", "Cancelar pedido", "Pagar", "Mover a la papelera"]],
    ["de", ["Senden", "Veröffentlichen", "Löschen", "Teilen", "Tisch reservieren", "Bestätigen", "Überweisen", "Kaufen", "Papierkorb leeren"]],
    ["fr", ["Envoyer", "Publier", "Supprimer", "Partager", "Réserver", "Confirmer", "S’inscrire", "Payer", "Mettre à la corbeille"]],
    ["it", ["Invia", "Elimina", "Pubblica", "Condividi", "Prenota", "Annulla ordine", "Sposta nel cestino", "Acquista ora", "Salva"]],
    ["pt", ["Excluir", "Enviar", "Compartilhar", "Agendar", "Mover para a lixeira", "Finalizar compra", "Salvar alterações"]],
    ["pl", ["Wyślij", "Usuń", "Udostępnij", "Opublikuj", "Zarezerwuj", "Przenieś do kosza", "Zamawiam i płacę", "Zapisz zmiany"]],
    ["tr", ["Gönder", "Sil", "SİL", "Paylaş", "Yayınla", "YAYINLA", "Kaldır", "Siparişi onayla", "Satın al", "Kaydet"]],
    ["vi", ["Gửi", "Xóa", "Xoá", "Đăng", "Chia sẻ", "Đặt hàng", "Thanh toán", "Xác nhận", "Hủy đơn hàng", "Chuyển vào thùng rác", "Lưu"]],
    ["ru", ["Отправить", "Удалить", "Опубликовать", "Поделиться", "Забронировать", "Оформить заказ", "Оплатить", "Переместить в корзину", "Сохранить", "Да"]],
    ["uk", ["Надіслати", "Видалити", "Опублікувати", "Поділитися", "Забронювати", "Оформити замовлення", "Перемістити до кошика", "Зберегти", "Об’єднати"]],
    ["ja", ["送信", "投稿する", "削除", "共有", "予約する", "確認する", "はい", "購入する", "ゴミ箱に移動", "作成"]],
    ["zh", ["发送", "刪除", "删除", "发布", "分享", "预订", "提交订单", "立即购买", "付款", "移至垃圾桶", "儲存", "确定"]],
    ["ko", ["보내기", "삭제", "게시", "공유", "예약하기", "결제하기", "주문 취소", "휴지통으로 이동", "저장", "예"]],
    ["hi", ["भेजें", "पोस्ट करें", "हटाएं", "शेयर करें", "बुक करें", "पुष्टि करें", "हाँ", "भुगतान करें", "अपलोड करें"]],
  ])("commits (%s)", (_language, names) => {
    expect(names.filter((name) => !commitsByName(name))).toEqual([]);
  });

  it("moves on for a name that only opens, sorts, goes on or puts something in a cart", () => {
    const names = ["Menu", "Next", "Go", "Search", "Sent", "Posts", "Inbox", "Cancel", "Close", "Add to cart", "Remove from cart", "Proceed to checkout", "Purchase history", "View post", "Accept all cookies", "Show more", "Sort by", "Order history", "2",
      "Alle akzeptieren", "Tout accepter", "Aceptar todas", "Apply filters", "Clear all filters", "Save for later", "Facebook", "Passwort vergessen", "カートに入れる", "मेनू", "Đăng nhập", "Đóng", "Меню", "Далее", "Ещё", "Меню користувача", "Cerca", "Annulla", "Szukaj", "Ara", "搜索", "下一頁", "검색", "취소", "Próximo"];
    expect(names.filter((name) => buttonCommits(name, ""))).toEqual([]);
  });

  it("commits for a name in a script or language the words don't cover", () => {
    expect(["إرسال", "שלח", "ส่ง", "Αποστολή", "Slett på nytt", "Odeslat zprávu ž", "Trimiteți"].filter((name) => !buttonCommits(name))).toEqual([]);
    expect([buttonCommits("Verzenden", "nl-NL"), buttonCommits("Menu", "en-US"), buttonCommits("Menu", "")]).toEqual([true, false, false]);
  });

  it("goes by a link's whole name", () => {
    expect(["Delete", "Unsubscribe", "Delete post", "Удалить"].filter((name) => !linkCommits(name))).toEqual([]);
    expect(["The Book Thief", "How to send money abroad", "Post office opening hours", "إرسال", "Menu"].filter(linkCommits)).toEqual([]);
  });

  it("reads no name from symbols", () => {
    expect(["\uf1f8", "🗑", "➤", "×", " Send "].map(readableName)).toEqual(["", "", "", "", "Send"]);
  });
});
