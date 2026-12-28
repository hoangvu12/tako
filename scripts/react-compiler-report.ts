import { readdirSync } from "node:fs";
import { transformFileSync, type PluginObj } from "@babel/core";
import type { Logger } from "babel-plugin-react-compiler";

type Diagnostic = { reason: string; line?: number; description?: string | null };
type Result = {
  file: string;
  line: number;
  column: number;
  name: string;
  memoSlots?: number;
  diagnostics: Diagnostic[];
};

function priority(file: string) {
  if (/^(state\/|lib\/|hooks\/|App\.tsx$)/.test(file)) return 0;
  if (/^components\/(Sidebar|Chat|Message|Composer|LiveReply|Right|right-side\/|bot-panel\/|ComputerPanel|PanelResize|.*Settings|settings\/)/.test(file)) return 1;
  return 2;
}

const compiled: Result[] = [];
const skipped: Result[] = [];
const root = "apps/web/src";
const files = readdirSync(root, { recursive: true, encoding: "utf8" })
  .map(file => file.replaceAll("\\", "/"))
  .filter(file => /\.tsx?$/.test(file) && !/\.(test|d)\.tsx?$/.test(file))
  .sort((a, b) => priority(a) - priority(b) || a.localeCompare(b));

for (const file of files) {
  const names = new Map<number, string>();
  const rows = new Map<number, Result>();
  const collectNames: PluginObj = {
    visitor: {
      Program(program) {
        program.traverse({
          Function(path) {
            const fn = path.node;
            const declaration = path.findParent(parent => parent.isVariableDeclarator());
            const id = "id" in fn && fn.id || (declaration?.isVariableDeclarator() && declaration.node.id);
            if (id && id.type === "Identifier" && fn.start != null) names.set(fn.start, id.name);
          },
        });
      },
    },
  };
  const logger: Logger = {
    logEvent(_, event) {
      if (event.kind !== "CompileSuccess" && event.kind !== "CompileError" && event.kind !== "CompileSkip" && event.kind !== "PipelineError") return;
      if (!event.fnLoc) throw new Error(`${file}: ${JSON.stringify(event)}`);
      const { index, line, column } = event.fnLoc.start;
      const row: Result = rows.get(index) ?? { file, line, column: column + 1, name: names.get(index) ?? "(anonymous)", diagnostics: [] };
      rows.set(index, row);
      if (event.kind === "CompileSuccess") {
        row.name = event.fnName ?? row.name;
        row.memoSlots = event.memoSlots;
      } else if (event.kind === "CompileError") {
        const loc = event.detail.primaryLocation();
        row.diagnostics.push({
          reason: event.detail.reason,
          description: event.detail.description,
          line: typeof loc === "object" && loc ? loc.start.line : undefined,
        });
      } else {
        row.diagnostics.push({ reason: event.kind === "CompileSkip" ? event.reason : event.data });
      }
    },
  };
  transformFileSync(`${root}/${file}`, {
    babelrc: false,
    configFile: false,
    code: false,
    parserOpts: { plugins: file.endsWith("x") ? ["jsx", "typescript"] : ["typescript"] },
    plugins: [collectNames, ["babel-plugin-react-compiler", { logger }]],
  });
  for (const row of rows.values()) (row.memoSlots === undefined ? skipped : compiled).push(row);
}

const counts = new Map<string, number>();
for (const row of skipped) {
  for (const reason of new Set(row.diagnostics.map(d => d.reason))) counts.set(reason, (counts.get(reason) ?? 0) + 1);
}
const reasons = Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]));
console.log(JSON.stringify({ counts: { compiled: compiled.length, skipped: skipped.length, reasons }, skipped, compiled }, null, 2));
