import { Button } from "@/components/atoms/Button";
import { openExternalLink } from "@/lib/app-links";

export function BookButton({ label, url }: { label: string; url: string }) {
  return <Button look="primary" size="card" opensOutside onClick={() => void openExternalLink(url)}>{label}</Button>;
}
