import ts from "typescript";

import { eachNode, sourceOf, unique, type Source } from "./read-source.ts";

const words = (node: ts.Node): string[] => {
  const found: string[] = [];
  const walk = (one: ts.Node) => { if (ts.isStringLiteralLike(one)) found.push(one.text); ts.forEachChild(one, walk); };
  walk(node);
  return found;
};
const IS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken]);

function comparedWith(source: Source, name: RegExp): string[] {
  const found: string[] = [];
  eachNode(source, (node) => {
    if (ts.isBinaryExpression(node) && IS.has(node.operatorToken.kind)) {
      if (name.test(node.left.getText())) found.push(...words(node.right));
      if (name.test(node.right.getText())) found.push(...words(node.left));
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "includes"
      && node.arguments[0] && name.test(node.arguments[0].getText())) found.push(...words(node.expression.expression));
    if (ts.isSwitchStatement(node) && name.test(node.expression.getText())) {
      for (const clause of node.caseBlock.clauses) if (ts.isCaseClause(clause)) found.push(...words(clause.expression));
    }
  });
  return found;
}

export function terminalIn(source: Source): string[] {
  const commands = new Set(comparedWith(source, /^\(?argv\[0\](?:!| \?\? "")?\)?$/));
  const underCommand: string[] = [];
  eachNode(source, (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === "COMMANDS" && node.initializer) for (const word of words(node.initializer)) commands.add(word);
    if (ts.isIfStatement(node)) {
      const check = node.expression.getText();
      const under = /\bcommand === "([\w-]+)"/.exec(check)?.[1];
      if (under) for (const [, word] of check.matchAll(/\barg === "([\w-]+)"/g)) underCommand.push(`tako ${under} ${word}`);
    }
  });
  return unique([...commands].filter(Boolean).map((command) => `tako ${command}`).concat(underCommand));
}

export function headlessIn(source: Source): string[] {
  const verbs: string[] = [];
  eachNode(source, (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === "VERBS" && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
      for (const verb of node.initializer.properties) verbs.push(`tako ${(verb.name as ts.StringLiteral | ts.Identifier).text}`);
    }
  });
  return unique(verbs);
}

export const chatAppIn = (sources: readonly Source[]): string[] => unique(sources.flatMap((source) => comparedWith(source, /^(?:command|name)$/)).map((word) => `chat app /${word}`));

export function messageBoxIn(source: Source): string[] {
  const commands: string[] = [];
  eachNode(source, (node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === "ComposerSlashCommandId") commands.push(...words(node.type).map((word) => `message box /${word}`));
  });
  return unique(commands);
}

export const typedWays = (): string[] => unique([
  ...["apps/server/cli.ts", "apps/server/cli-update.ts"].flatMap((file) => terminalIn(sourceOf(file))),
  ...headlessIn(sourceOf("apps/server/headless/args.ts")),
  ...chatAppIn([sourceOf("apps/server/messengers/bridge.ts"), sourceOf("packages/shared/chat-commands.ts")]),
  ...messageBoxIn(sourceOf("apps/web/src/lib/composer-commands.ts")),
]);
