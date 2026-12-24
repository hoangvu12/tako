import ts from "typescript";

import type { Sources } from "./page-sources.ts";

const PHONE_FILE = "apps/mobile/src/native-platform.ts";
const PLATFORM = "MobilePlatform";
const HANDS_OVER = /^(set|register|install)[A-Z]/;
const ASKED_FROM_OUTSIDE = ["PhoneAction", "ShortcutAction"];

type Members = ts.NodeArray<ts.TypeElement>;

const parse = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

function declared<Found extends ts.Statement>(sources: Sources, name: string, is: (node: ts.Statement) => node is Found): Found | undefined {
  const word = new RegExp(`\\b(interface|type|function) ${name}\\b`);
  const found = Object.entries(sources).filter(([, text]) => word.test(text))
    .flatMap(([file, text]) => [...parse(file, text).statements].filter(is))
    .filter((node) => (node as unknown as { name?: ts.Identifier }).name?.text === name);
  if (found.length > 1) throw new Error(`${name} is declared ${found.length} times, so the phone's functions can't be read: give one another name`);
  return found[0];
}

const isNothing = (type: ts.TypeNode) => type.kind === ts.SyntaxKind.UndefinedKeyword || (ts.isLiteralTypeNode(type) && type.literal.kind === ts.SyntaxKind.NullKeyword);

function bare(type: ts.TypeNode): ts.TypeNode {
  if (ts.isParenthesizedTypeNode(type)) return bare(type.type);
  if (ts.isUnionTypeNode(type)) {
    const real = type.types.filter((one) => !isNothing(one));
    return real.length === 1 ? bare(real[0]!) : type;
  }
  if (ts.isTypeReferenceNode(type) && type.typeName.getText() === "Promise") return bare(type.typeArguments![0]!);
  return type;
}

const isPlain = (type: ts.TypeNode): boolean => ts.isUnionTypeNode(type) ? type.types.every(isPlain) : ts.isLiteralTypeNode(type) || ts.isToken(type);

function membersOf(sources: Sources, type: ts.TypeNode): Members | undefined {
  if (ts.isTypeLiteralNode(type)) return type.members;
  if (!ts.isTypeReferenceNode(type)) return undefined;
  const found = declared(sources, type.typeName.getText(), ts.isInterfaceDeclaration);
  if (found?.heritageClauses) throw new Error(`${found.name.text} extends another interface, which the reader of the phone's functions doesn't follow`);
  return found?.members;
}

function functionsOf(sources: Sources, members: Members, at: string): string[] {
  return members.flatMap((member) => {
    if (!ts.isMethodSignature(member) && !ts.isPropertySignature(member)) throw new Error(`${at} has a member the reader of the phone's functions doesn't know: ${member.getText()}`);
    const way = `${at}.${member.name.getText()}`;
    const type = bare(member.type!);
    const called = ts.isMethodSignature(member) ? type : ts.isFunctionTypeNode(type) ? bare(type.type) : undefined;
    const inside = membersOf(sources, called ?? type);
    if (!called && !inside && !isPlain(type)) throw new Error(`${way} is a ${type.getText()}, which may hold functions: declare it as an interface, so they can be counted`);
    return [...(called ? [way] : []), ...(inside ? functionsOf(sources, inside, called ? `${way}()` : way) : [])];
  });
}

/** What the phone's file hands the page besides its platform: the type each `set…`, `register…` or `install…` it calls takes. */
function handedOver(sources: Sources): ts.TypeNode[] {
  const file = parse(PHONE_FILE, sources[PHONE_FILE]!);
  const names = file.statements.filter(ts.isImportDeclaration)
    .filter((one) => (one.moduleSpecifier as ts.StringLiteral).text.startsWith("@/"))
    .flatMap((one) => { const bound = one.importClause?.namedBindings; return bound && ts.isNamedImports(bound) ? bound.elements.map((each) => each.name.text) : []; });
  return names.filter((name) => HANDS_OVER.test(name)).map((name) => bare(declared(sources, name, ts.isFunctionDeclaration)!.parameters[0]!.type!));
}

function kindsOf(sources: Sources, name: string): string[] {
  const type = declared(sources, name, ts.isTypeAliasDeclaration)?.type;
  if (!type || !ts.isUnionTypeNode(type)) throw new Error(`${name} is no list of kinds any more, so what a notification or Siri asks can't be read`);
  return type.types.flatMap((one) => {
    const kind = (one as ts.TypeLiteralNode).members.find((member) => member.name?.getText() === "kind") as ts.PropertySignature;
    const kinds = ts.isUnionTypeNode(kind.type!) ? kind.type.types : [kind.type!];
    return kinds.map((each) => `${name} ${((each as ts.LiteralTypeNode).literal as ts.StringLiteral).text}`);
  });
}

export function phoneFunctions(sources: Sources): string[] {
  const platform = declared(sources, PLATFORM, ts.isInterfaceDeclaration)!;
  return [
    ...functionsOf(sources, platform.members, PLATFORM),
    ...handedOver(sources).flatMap((type) => functionsOf(sources, membersOf(sources, type)!, type.getText())),
    ...ASKED_FROM_OUTSIDE.flatMap((name) => kindsOf(sources, name)),
  ];
}
