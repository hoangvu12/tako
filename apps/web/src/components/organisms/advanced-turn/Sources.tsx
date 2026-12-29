import { ExternalLink } from "@/icons";
import type { WebSource } from "@/lib/tool-call-view";
import { faviconHost } from "@/components/organisms/chat/ChatLinks";
import { SiteIcon as SitePicture } from "@/components/organisms/found-cards/SiteIcon";
import "./advanced.css";

export function SiteIcon({ url }: { url: string }) {
  return (
    <span className="adv-site-icon" aria-hidden="true">
      <SitePicture site={faviconHost(url) ?? undefined} size={14} className="object-contain p-px" />
    </span>
  );
}

export function SiteStack({ sources }: { sources: readonly WebSource[] }) {
  return (
    <span className="adv-site-stack" aria-hidden="true">
      {sources.slice(0, 3).map((source) => <SiteIcon key={source.url} url={source.url} />)}
    </span>
  );
}

export function SourceList({ sources }: { sources: readonly WebSource[] }) {
  return (
    <ul className="adv-sources">
      {sources.map((source) => (
        <li key={source.url}>
          <a href={source.url} target="_blank" rel="noreferrer noopener" className="adv-source" title={source.url}>
            <SiteIcon url={source.url} />
            <span dir="auto" className="adv-source-title">{source.title ?? source.host}</span>
            <span className="adv-source-host">{source.host}</span>
            <ExternalLink size={12} aria-hidden="true" className="adv-source-open" />
          </a>
        </li>
      ))}
    </ul>
  );
}
