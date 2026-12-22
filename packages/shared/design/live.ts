import type { Design, DesignNode, DesignSummary, DesignVariables } from "./design.ts";

export interface DesignChange {
  /** Every new or changed node, whole, by id, and `null` for a deleted one. The keys are in the order the block drew them. */
  nodes: Record<string, DesignNode | null>;
  /** All Screens in their new order, when one was added, deleted or moved in it. */
  screens?: string[];
  /** All Shared parts, when one was added or deleted. A change in one is among the nodes. */
  parts?: string[];
  /** All named values, when one changed. */
  variables?: DesignVariables;
}

/** Live event: sent once for each new revision, and again without a `change` when the picture for the list is ready. */
export interface DesignChangedFrame {
  kind: "design.changed";
  botId: string;
  design: DesignSummary;
  /** From the revision before to this one. Left out when it is too big to send. */
  change?: DesignChange;
  /** The conversation the block came from: the chat, or the thread of a helper. Left out when the person made the change, and for a reader who may not see that conversation. */
  by?: { threadId: string };
}

/** Live event: a Design is gone. Its cards keep their pictures. */
export interface DesignDeletedFrame { kind: "design.deleted"; botId: string; designId: string }

export type DesignFrame = DesignChangedFrame | DesignDeletedFrame;

/** The Design after `frame`: the same object when the frame has nothing new for it, and `null` when a change in between is missing, so it has to be fetched again. Nodes that didn't change keep their identity. */
export function designAfter(design: Design, { design: now, change }: DesignChangedFrame): Design | null {
  if (now.id !== design.id || now.revision <= design.revision) return design;
  if (now.revision > design.revision + 1 || !change) return null;
  const nodes = { ...design.nodes };
  for (const [id, node] of Object.entries(change.nodes)) {
    if (node) nodes[id] = node;
    else delete nodes[id];
  }
  const { screens = design.screens, parts = design.parts, variables = design.variables } = change;
  return { ...design, name: now.name, revision: now.revision, updatedAt: now.updatedAt, screens, ...(parts && { parts }), ...(variables && { variables }), nodes };
}
