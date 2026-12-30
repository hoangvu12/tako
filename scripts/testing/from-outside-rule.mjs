const APP_CODE = /^(?:\.{1,2}\/)*(?:apps|packages|scripts)\/./;
const WIRE_TYPES = /(?:^|\/)packages\/shared\/wire\.ts$/;
const message = "A test in tests/ knows Tako only from outside: start the server, use its addresses, look at the screen. Only the types of packages/shared/wire.ts may be imported.";

const onlyFromOutside = {
  create(context) {
    const isWireType = ({ parent }) => parent.type === "ImportDeclaration" && parent.importKind === "type" && WIRE_TYPES.test(parent.source.value);
    return {
      Literal(node) {
        if (typeof node.value === "string" && APP_CODE.test(node.value) && !isWireType(node)) context.report({ node, message });
      },
      TemplateLiteral(node) {
        if (APP_CODE.test(node.quasis[0].value.raw)) context.report({ node, message });
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal") context.report({ node, message });
      },
    };
  },
};

export default { meta: { name: "from-outside" }, rules: { "only-from-outside": onlyFromOutside } };
