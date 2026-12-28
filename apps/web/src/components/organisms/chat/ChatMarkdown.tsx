// Security: model output never reaches the DOM as raw HTML (no rehype-raw); Shiki's output is generator-escaped.
import { memo, use, type ReactNode } from "react";
import Markdown, { defaultUrlTransform } from "react-markdown";
import type { MessageAttachmentContext } from "@/components/organisms/attachments/AttachmentPreview";
import { MessageImageViewer } from "@/components/organisms/attachments/MessageImages";
import { createMarkdownRenderCache } from "@/lib/markdown-render-cache";
import { remarkMentions, sameMentionPerson, type MentionPeer, type MentionPerson } from "@/lib/mentions";
import { remarkThreadRefs } from "@/lib/thread-refs";
import { ChatLanguageContext } from "./chat-language";
import { chatUrlTransform } from "./markdown-addresses";
import { STABLE_MARKDOWN_COMPONENTS } from "./markdown-components";
import { rehypePluginsFor, useMathPlugin } from "./markdown-math";
import { BASE_REMARK_PLUGINS, COPY_REMARK_PLUGINS } from "./markdown-plugins";
import { normalizedSourceHasMath, normalizeMessageMarkdown } from "./markdown-source";
import { MessageScopeContext, type DeliveredFiles } from "./message-scope";
import { ThreadRefsContext, type ThreadRefsValue } from "./ThreadRefs";
import "./chat.css";

const NO_MENTION_PEERS: readonly MentionPeer[] = [];

const MAY_LINK_THREAD = /#[^\s#]|tako/i;
const NO_THREAD_REFS: ThreadRefsValue = { threads: [] };

const markdownCache = createMarkdownRenderCache();
const peerSignatures = new WeakMap<readonly MentionPeer[], string>();
const peerSignature = (peers: readonly MentionPeer[]) => {
  let signature = peerSignatures.get(peers);
  if (signature === undefined) {
    signature = peers.map((peer) => `${peer.name}\u0001${peer.hidden ? 1 : 0}${peer.color ?? ""}`).join("\u0002");
    peerSignatures.set(peers, signature);
  }
  return signature;
};
const threadListIds = new WeakMap<object, number>();
let threadListCount = 0;
const threadListId = (threads: object) => {
  let id = threadListIds.get(threads);
  if (id === undefined) threadListIds.set(threads, (id = ++threadListCount));
  return id;
};

export function plainMarkdownElements(text: string): ReactNode {
  return Markdown({ children: normalizeMessageMarkdown(text).source, remarkPlugins: COPY_REMARK_PLUGINS, urlTransform: defaultUrlTransform });
}

export function clearChatMarkdownCache(): void {
  markdownCache.clear();
}

function ChatMarkdownComponent({ text, sourceStart = 0, message, mentionPeers = NO_MENTION_PEERS, mentionPerson, delivered }: {
  text: string; message?: MessageAttachmentContext;
  sourceStart?: number;
  mentionPeers?: readonly MentionPeer[]; mentionPerson?: MentionPerson;
  delivered?: DeliveredFiles;
}) {
  const { threads, currentBotId } = MAY_LINK_THREAD.test(text) ? use(ThreadRefsContext) : NO_THREAD_REFS;
  const { source, imageOffsets } = normalizeMessageMarkdown(text);
  const mathPlugin = useMathPlugin(normalizedSourceHasMath(source));
  const language = use(ChatLanguageContext);
  const mentions = source.includes("@"), linksThreads = threads.length > 0;
  const variant = `${language}\u0003${mathPlugin ? "math" : ""}\u0003${mentions ? `${peerSignature(mentionPeers)}\u0001${mentionPerson?.profileName ?? ""}` : ""}\u0003${linksThreads ? `${threadListId(threads)}\u0001${currentBotId ?? ""}` : ""}`;
  const drawWithoutHooks = () => {
    const remarkPlugins = [...BASE_REMARK_PLUGINS];
    if (mentions) remarkPlugins.push([remarkMentions, { peers: mentionPeers, person: mentionPerson }]);
    if (linksThreads) remarkPlugins.push(remarkThreadRefs(threads, currentBotId));
    const rehypePlugins = rehypePluginsFor(mathPlugin);
    return Markdown({ children: source, remarkPlugins, rehypePlugins, urlTransform: chatUrlTransform, components: STABLE_MARKDOWN_COMPONENTS });
  };
  const markdown = markdownCache.render(text, variant, drawWithoutHooks);
  return (
    <MessageScopeContext.Provider value={{ message, sourceStart, imageOffsets, threads, currentBotId, delivered, mentionPeers }}>
      <MessageImageViewer>
        <div className="chat-md min-w-0 [&>:where(:not(:first-child))]:mt-2">{markdown}</div>
      </MessageImageViewer>
    </MessageScopeContext.Provider>
  );
}

const PEER_FIELDS = ["id", "name", "hidden", "color", "avatarUrl", "avatarCrop", "avatarZoom", "avatarFocusX", "avatarFocusY", "look", "takoBody", "mascotFaceColor"] as const satisfies readonly (keyof MentionPeer)[];

export function samePeers(previous: readonly MentionPeer[], next: readonly MentionPeer[]): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((peer, index) => PEER_FIELDS.every((field) => peer[field] === next[index]![field]));
}

export const ChatMarkdown = memo(ChatMarkdownComponent, (previous, next) => (
  previous.text === next.text && previous.sourceStart === next.sourceStart
  && samePeers(previous.mentionPeers ?? NO_MENTION_PEERS, next.mentionPeers ?? NO_MENTION_PEERS)
  && sameMentionPerson(previous.mentionPerson, next.mentionPerson)
  && previous.message?.threadId === next.message?.threadId
  && previous.message?.messageId === next.message?.messageId
  && sameDelivered(previous.delivered, next.delivered)
));

function sameDelivered(previous: DeliveredFiles | undefined, next: DeliveredFiles | undefined): boolean {
  if (previous === next) return true;
  const a = Object.entries(previous ?? {});
  const b = next ?? {};
  return a.length === Object.keys(b).length && a.every(([name, path]) => b[name] === path);
}
