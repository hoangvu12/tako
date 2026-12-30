import { useContext } from "react";
import { ModalSheet } from "./sheet/ModalSheet";
import { type SheetProps, SheetStack } from "./sheet/sheet-props";
import { StackPage } from "./sheet/StackPage";

export function Sheet(props: SheetProps) {
  const stack = useContext(SheetStack);
  return stack ? <StackPage {...props} back={props.back ?? stack.back} /> : <ModalSheet {...props} />;
}
