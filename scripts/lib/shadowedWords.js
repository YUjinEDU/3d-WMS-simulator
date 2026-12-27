"use strict";
// Where a call t(...) does not reach the words of the page: a variable called t in the function (a time, a task) hides the import, or there is no t at all.
// The browser finds out when the page is opened ("t is not a function"), so this reads the syntax tree instead: scopes by hand, no dependency beyond acorn.
// shadowedCalls(ast) -> [{ line, why }]
const names = (p, out) => {
  if (!p) return out;
  if (p.type === "Identifier") out.push(p.name);
  else if (p.type === "ObjectPattern") for (const q of p.properties) names(q.type === "RestElement" ? q.argument : q.value, out);
  else if (p.type === "ArrayPattern") for (const q of p.elements) names(q, out);
  else if (p.type === "AssignmentPattern") names(p.left, out);
  else if (p.type === "RestElement") names(p.argument, out);
  return out;
};
const FUNCTION = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;
// var declarations anywhere below a function body (not inside a nested function), and function declarations that belong to the body itself
function hoisted(node, out, top) {
  if (!node || typeof node.type !== "string") return;
  if (node.type === "VariableDeclaration" && node.kind === "var") for (const d of node.declarations) names(d.id, out);
  if (FUNCTION.test(node.type) && !top) { if (node.type === "FunctionDeclaration" && node.id) { /* declared in the enclosing block, handled there */ } return; }
  for (const k in node) { const v = node[k]; if (v && typeof v === "object") { if (Array.isArray(v)) v.forEach((x) => hoisted(x, out, false)); else if (typeof v.type === "string") hoisted(v, out, false); } }
}
function declared(node) {
  const out = new Set();
  const body = node.type === "Program" || node.type === "BlockStatement" || node.type === "StaticBlock" ? node.body : node.type === "SwitchStatement" ? node.cases.flatMap((c) => c.consequent) : [];
  for (const s of body) {
    if (s.type === "VariableDeclaration" && s.kind !== "var") for (const d of s.declarations) names(d.id, []).forEach((n) => out.add(n));
    if ((s.type === "FunctionDeclaration" || s.type === "ClassDeclaration") && s.id) out.add(s.id.name);
    if (s.type === "ImportDeclaration") for (const sp of s.specifiers) out.add(sp.local.name);
    if (s.type === "ExportNamedDeclaration" && s.declaration) { const d = s.declaration; if (d.id) out.add(d.id.name); if (d.declarations) for (const x of d.declarations) names(x.id, []).forEach((n) => out.add(n)); }
  }
  if (node.type === "Program") hoisted(node, [], true), (() => { const v = []; for (const s of node.body) hoisted(s, v, false); v.forEach((n) => out.add(n)); })();
  if (FUNCTION.test(node.type)) {
    for (const p of node.params) names(p, []).forEach((n) => out.add(n));
    if (node.type === "FunctionExpression" && node.id) out.add(node.id.name);
    const v = [];
    if (node.body.type === "BlockStatement") for (const s of node.body.body) hoisted(s, v, false);
    v.forEach((n) => out.add(n));
  }
  if (node.type === "CatchClause" && node.param) names(node.param, []).forEach((n) => out.add(n));
  if (/^(ForStatement)$/.test(node.type) && node.init && node.init.type === "VariableDeclaration") for (const d of node.init.declarations) names(d.id, []).forEach((n) => out.add(n));
  if (/^(ForInStatement|ForOfStatement)$/.test(node.type) && node.left.type === "VariableDeclaration") for (const d of node.left.declarations) names(d.id, []).forEach((n) => out.add(n));
  return out;
}
const SCOPES = /^(Program|BlockStatement|StaticBlock|SwitchStatement|CatchClause|ForStatement|ForInStatement|ForOfStatement|FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;
function shadowedCalls(ast, name = "t") {
  const found = [], stack = [];
  const visit = (n) => {
    const scoped = SCOPES.test(n.type);
    if (scoped) stack.push(declared(n));
    if (n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === name) {
      let at = -1;
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].has(name)) { at = i; break; }
      if (at === -1) found.push({ line: n.loc.start.line, why: `${name}() with no ${name} in scope` });
      else if (at > 0) found.push({ line: n.loc.start.line, why: `${name}() where a local ${name} hides the words` });
    }
    for (const k in n) { const v = n[k]; if (v && typeof v === "object") { if (Array.isArray(v)) v.forEach((x) => x && typeof x.type === "string" && visit(x)); else if (typeof v.type === "string") visit(v); } }
    if (scoped) stack.pop();
  };
  visit(ast);
  return found;
}
module.exports = { shadowedCalls };
