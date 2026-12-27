"use strict";
// A small fake document for the page's parts in Node (scripts/test_ask_room.js): the calls room.js makes and no more, so a
// part that reaches for anything else (innerHTML, style attributes) fails here. Every attribute set is logged.
function makeDoc() {
  const log = { attrs: [], texts: [] };
  class Node {
    constructor(tag, ns) { Object.assign(this, { tagName: tag, ns: ns || null, attributes: {}, children: [], listeners: {}, parent: null, value: "", checked: false, disabled: false, hidden: false }); }
    setAttribute(k, v) { v = String(v); if (/^on/i.test(k) || k === "style") throw Error(`attribute ${k} set`); this.attributes[k] = v; log.attrs.push([this.tagName, k, v]); }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    removeAttribute(k) { delete this.attributes[k]; }
    appendChild(c) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); c.parent = this; this.children.push(c); return c; }
    replaceChildren(...cs) { for (const c of this.children) c.parent = null; this.children = []; for (const c of cs) this.appendChild(c); }
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    fire(t, e) { for (const f of this.listeners[t] || []) f(e || { preventDefault() {} }); }
    get textContent() { return this.tagName === "#text" ? this.data : this.children.map((c) => c.textContent).join(""); }
    set textContent(v) { this.replaceChildren(); if (v !== "") this.appendChild(textNode(String(v))); log.texts.push(String(v)); }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
  }
  const textNode = (data) => { const n = new Node("#text"); n.data = data; return n; };
  const all = (n, out = []) => { out.push(n); for (const c of n.children) all(c, out); return out; };
  const doc = {
    log, body: new Node("body"), head: new Node("head"), activeElement: null,
    createElement: (t) => new Node(String(t).toLowerCase()),
    createElementNS: (ns, t) => new Node(t, ns),
    createTextNode: (d) => textNode(String(d)),
    all: (root) => all(root || doc.body),
    find: (pred, root) => all(root || doc.body).find(pred),
    findAll: (pred, root) => all(root || doc.body).filter(pred),
    byId: (id, root) => all(root || doc.body).find((n) => n.attributes.id === id),
  };
  return doc;
}
module.exports = { makeDoc };
