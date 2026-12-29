import { useState } from "react";
import { CircleDot, ExternalLink, GitCommitHorizontal, GitPullRequest, Github, Globe, Hash, Play } from "@/icons";
import { t } from "@/lib/i18n";
import { githubRefLabel, type GithubRef, type GithubRefKind } from "../../../../../../packages/shared/github-refs";
import { siteIconUrl } from "@/lib/site-icon";
import type { LoadedPreview } from "@/state/server-data/link-previews";

export const GITHUB_REF_ICONS: Record<GithubRefKind, typeof GitPullRequest> = {
  pull: GitPullRequest,
  issue: CircleDot,
  commit: GitCommitHorizontal,
  ref: Hash,
};

function hostOf(url: URL): string {
  return url.hostname.replace(/^www\./i, "");
}

function pathOf(url: URL): string {
  const rest = `${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`;
  try {
    return decodeURI(rest);
  } catch {
    return rest;
  }
}

function SiteMark({ host, github }: { host: string; github: boolean }) {
  const icon = github ? null : siteIconUrl(host);
  const [failed, setFailed] = useState(false);
  if (github) return <Github size={14} aria-hidden="true" className="shrink-0" />;
  if (!icon || failed) return <Globe size={14} aria-hidden="true" className="shrink-0" />;
  return <img src={icon} alt="" width={14} height={14} draggable={false} className="size-3.5 shrink-0 rounded-[3px]" onError={() => setFailed(true)} />;
}

function AddressLine({ host, path, github }: { host: string; path: string; github: boolean }) {
  return (
    <div className="flex items-center gap-2 text-label leading-5">
      <span className="text-ink-tertiary"><SiteMark host={host} github={github} /></span>
      <span dir="ltr" className="relative top-[0.5px] min-w-0 flex-1 truncate [unicode-bidi:isolate]">
        <span className="text-ink-secondary">{host}</span>
        {path && <span className="text-ink-tertiary">{path}</span>}
      </span>
      <ExternalLink size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />
    </div>
  );
}

export function imageRatio(image: { width: number | null; height: number | null }, video: boolean): number {
  if (video) return 16 / 9;
  if (!image.width || !image.height) return 1.91;
  return Math.min(2.4, Math.max(4 / 3, image.width / image.height));
}

const CARD = "w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-2xl bg-composer text-ink shadow-lg ring-1 ring-transparent";

function parsed(address: string | undefined): URL | null {
  if (!address) return null;
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

export function landedHost(href: string, final: string | undefined): string | null {
  const own = parsed(href), landed = parsed(final);
  if (!own || !landed || !/^https?:$/.test(landed.protocol)) return null;
  const host = hostOf(landed);
  return host && host !== hostOf(own) ? host : null;
}

export function LinkPreviewCard({ href, github, preview }: { href: string; github?: GithubRef | null; preview?: LoadedPreview }) {
  // the address is the link's own: the page a redirect lands on (preview.url) is only ever shown as "via", never as
  // where the link goes, or a link could pass itself off as another site
  const url = parsed(href);
  const host = url ? hostOf(url) : href;
  const path = url ? pathOf(url) : "";
  const via = preview ? landedHost(href, preview.url) : null;
  if (preview) {
    const { image, video } = preview;
    return (
      <div className={CARD}>
        {image && (
          <div className="relative bg-ink/5" style={{ aspectRatio: imageRatio(image, video) }}>
            <img src={image.src} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
            {video && (
              <span className="absolute inset-0 grid place-items-center">
                <span className="grid size-11 place-items-center rounded-full bg-[rgb(20_20_20/0.6)] text-[rgb(250_250_250)] backdrop-blur-sm">
                  <Play size={18} fill="currentColor" aria-hidden="true" className="translate-x-px" />
                </span>
              </span>
            )}
          </div>
        )}
        <div className="p-4">
          {preview.title && <div dir="auto" className="line-clamp-2 break-words text-lead font-semibold leading-snug">{preview.title}</div>}
          {preview.description && (
            <div dir="auto" className={`${preview.title ? "mt-1 " : ""}line-clamp-3 break-words text-label leading-5 text-ink-secondary`}>{preview.description}</div>
          )}
          <div className="mt-3">
            <AddressLine host={host} path={path} github={Boolean(github)} />
            {via && (
              <div data-link-preview-via="" dir="ltr" className="mt-0.5 truncate ps-[22px] text-small text-ink-tertiary [unicode-bidi:isolate]">
                {t("links.card.via", { host: via })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (github) {
    const Icon = GITHUB_REF_ICONS[github.kind];
    const title = github.kind === "commit"
      ? t("links.card.commit", { id: githubRefLabel(github, false) })
      : t(github.kind === "pull" ? "links.card.pullRequest" : github.kind === "issue" ? "links.card.issue" : "links.card.reference", { id: githubRefLabel(github, false) });
    return (
      <div className={`${CARD} p-4`}>
        <div className="flex items-baseline gap-2">
          <Icon size={15} aria-hidden="true" className="shrink-0 self-center text-ink-secondary" />
          <div dir="auto" className="min-w-0 line-clamp-2 break-words text-lead font-semibold leading-snug">{title}</div>
        </div>
        <div dir="ltr" className="mt-1 line-clamp-3 break-all text-label leading-5 text-ink-secondary [unicode-bidi:isolate]">
          {github.owner}/{github.repo}
        </div>
        <div className="mt-3">
          <AddressLine host={host} path="" github />
        </div>
      </div>
    );
  }
  return (
    <div className={`${CARD} px-3.5 py-3`}>
      <AddressLine host={host} path={path} github={false} />
    </div>
  );
}
