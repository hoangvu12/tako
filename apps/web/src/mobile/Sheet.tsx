import { useContext } from "react";
import { useChrome } from "./chrome";
import { ModalSheet } from "./sheet/ModalSheet";
import { type SheetProps, SheetStack } from "./sheet/sheet-props";
import { StackPage } from "./sheet/StackPage";
import { SystemSheet } from "./sheet/SystemSheet";

export function Sheet(props: SheetProps) {
  const stack = useContext(SheetStack);
  const chrome = useChrome();
  if (stack) return <StackPage {...props} back={props.back ?? stack.back} />;
  return chrome ? <SystemSheet chrome={chrome} {...props} /> : <ModalSheet {...props} />;
}
