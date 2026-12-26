export const ITEM_ROW = { height: 120, photo: 120, narrowPhoto: 80, narrowUnder: 400 };

export const itemRowPhoto = (width: number): number => width < ITEM_ROW.narrowUnder ? ITEM_ROW.narrowPhoto : ITEM_ROW.photo;

export const BOOK_ROW = 58;
