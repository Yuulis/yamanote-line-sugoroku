/** Playing alone must not load multiplayer: only `loadMultiplayer` may lead there, and only on demand. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, it } from "vitest";
import ts from "typescript";

const DOOR = "src/features/multiplayer/loadMultiplayer.ts";
const LAZY_ENTRY = "src/features/multiplayer/index.ts";

function resolveModule(from: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(from), specifier);
  const file = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((path) => /\.tsx?$/.test(path) && existsSync(path));
  return file ? relative(process.cwd(), file) : null;
}

/** Modules that load together with `entry`; type-only imports and `import()` do not. */
function loadedWith(entry: string): Set<string> {
  const loaded = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (loaded.has(file)) continue;
    loaded.add(file);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, verbatimModuleSyntax: true } });
    const source = ts.createSourceFile("module.js", outputText, ts.ScriptTarget.ES2022);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      const { moduleSpecifier } = statement;
      const target = moduleSpecifier && ts.isStringLiteral(moduleSpecifier) ? resolveModule(file, moduleSpecifier.text) : null;
      if (target) queue.push(target);
    }
  }
  return loaded;
}

it("keeps multiplayer out of what a single-player game loads", () => {
  const app = [...loadedWith("src/main.tsx")];
  expect(app).toContain("src/app/usePlayScreen.ts");
  expect(app.filter((file) => file.startsWith("src/features/multiplayer/") && file !== DOOR)).toEqual([]);
});

it("reaches multiplayer through the door", () => {
  expect([...loadedWith(DOOR)]).toEqual([DOOR]);
  expect(readFileSync(DOOR, "utf8")).toContain('import("./index")');
  expect([...loadedWith(LAZY_ENTRY)]).toContain("src/features/multiplayer/roomConnection.ts");
});
