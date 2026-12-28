import type { SkillRequestCardData } from "../../../../../../packages/shared/skill-request";

/** Security: learned instructions render as inert plain text. */
export function SkillFiles({ request }: { request: Pick<SkillRequestCardData, "name" | "preview" | "references"> }) {
  return (
    <>
      <pre
        tabIndex={0}
        aria-label={`Full SKILL.md for ${request.name}`}
        className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-ink"
      >
        {request.preview}
      </pre>
      {request.references?.map((file) => (
        <div key={file.path} className="mt-3 border-t border-transparent pt-2">
          <div className="font-mono text-[11px] text-ink-secondary">{file.path}</div>
          <pre
            tabIndex={0}
            aria-label={`Full ${file.path} for ${request.name}`}
            className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-ink"
          >
            {file.content}
          </pre>
        </div>
      ))}
    </>
  );
}
