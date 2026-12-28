import { Component, type ReactNode } from "react";

import { plainBotBubble } from "./chat-bubble";
import { MessageImageViewer } from "@/components/organisms/attachments/MessageImages";

export class MessageBoundary extends Component<{ children: ReactNode; fallbackText: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return <div data-chat-bubble="simple" className={plainBotBubble()}>{this.props.fallbackText}</div>;
    }
    return <MessageImageViewer>{this.props.children}</MessageImageViewer>;
  }
}
