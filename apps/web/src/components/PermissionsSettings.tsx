import { AdminOnly } from "./AdminOnly";
import { RuleLists } from "./PermissionRuleLists";

export function PermissionsPane() {
  return (
    <AdminOnly>
      <RuleLists />
    </AdminOnly>
  );
}
