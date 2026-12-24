import ts from "typescript";

import { eachNode, sourceOf, type Source } from "./read-source.ts";

const literals = (type: ts.TypeNode): string[] => {
  if (ts.isUnionTypeNode(type)) return type.types.flatMap(literals);
  return ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal) ? [type.literal.text] : [];
};

const namesOf = (members: ts.NodeArray<ts.TypeElement>) => members.map((member) => member.name!.getText());

export function kindsOf(source: Source, name: string, told: string): string[] {
  const kinds: string[] = [];
  eachNode(source, (node) => {
    if (!ts.isTypeAliasDeclaration(node) || node.name.text !== name || !ts.isUnionTypeNode(node.type)) return;
    for (const one of node.type.types) {
      const by = ts.isTypeLiteralNode(one) ? one.members.find((member) => member.name?.getText() === told) : undefined;
      const found = by && ts.isPropertySignature(by) && by.type ? literals(by.type) : [];
      if (!found.length) throw new Error(`${name} in ${source.file} has a kind that can't be read: ${one.getText().slice(0, 80)}`);
      kinds.push(...found);
    }
  });
  return kinds;
}

export function fieldsOf(source: Source, name: string): string[] {
  const fields: string[] = [];
  eachNode(source, (node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === name) fields.push(...namesOf(node.members));
    if (ts.isTypeAliasDeclaration(node) && node.name.text === name && ts.isTypeLiteralNode(node.type)) fields.push(...namesOf(node.type.members));
  });
  return fields;
}

export const kindsIn = (file: string, name: string, told: string) => kindsOf(sourceOf(file), name, told);
export const fieldsIn = (file: string, name: string) => fieldsOf(sourceOf(file), name);
