import ts from "typescript";

import { eachNode, type Source } from "../../apps/server/testing/ways-in/read-source.ts";

const REPEATED_CHECKS = new Set(["poll", "waitFor", "waitUntil"]);

export const LOADS_THE_MOVED_CLOCK = String.raw`/moved-clock\.ts"|\bisClockMoved\b`;

export function waitsLongerThan(limitMs: number, source: Source): string[] {
  const named = new Map<string, ts.Expression>(), checks: ts.CallExpression[] = [];
  eachNode(source, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) named.set(node.name.text, node.initializer);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && REPEATED_CHECKS.has(node.expression.name.text)) checks.push(node);
  });

  function limitOf(value: ts.Expression): number | undefined {
    if (ts.isNumericLiteral(value)) return Number(value.text);
    if (ts.isIdentifier(value)) return named.has(value.text) ? limitOf(named.get(value.text)!) : NaN;
    if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.AsteriskToken) return limitOf(value.left)! * limitOf(value.right)!;
    if (!ts.isObjectLiteralExpression(value)) return NaN;
    return value.properties.reduce<number | undefined>((limit, property) => {
      if (ts.isSpreadAssignment(property)) return limitOf(property.expression) ?? limit;
      if (property.name?.getText() !== "timeout") return limit;
      return ts.isPropertyAssignment(property) ? limitOf(property.initializer) : NaN;
    }, undefined);
  }

  return checks.flatMap((check) => {
    const limit = check.arguments[1] && limitOf(check.arguments[1]);
    if (limit === undefined || limit <= limitMs) return [];
    const { line } = check.getSourceFile().getLineAndCharacterOfPosition(check.getStart());
    return [`${source.file}:${line + 1} ${Number.isNaN(limit) ? "a limit this check cannot read" : `${limit / 1_000} s`}`];
  });
}
