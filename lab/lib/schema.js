"use strict";
// The part of JSON Schema the lab's tools use. One schema per tool serves the check here, the CLI help and MCP.
const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
function check(schema, value, at = "input") {
  const types = schema.type && [].concat(schema.type), t = typeOf(value);
  if (types && !types.some((x) => x === t || (x === "integer" && Number.isInteger(value)))) throw Error(`${at} must be ${types.join(" or ")}, got ${t}`);
  if (t === "number" && !Number.isFinite(value)) throw Error(`${at} must be a finite number`);
  if (schema.enum && !schema.enum.includes(value)) throw Error(`${at} must be one of ${schema.enum.join(", ")}`);
  if (value < schema.minimum || value > schema.maximum) throw Error(`${at} must be ${schema.minimum === undefined ? `at most ${schema.maximum}` : schema.maximum === undefined ? `at least ${schema.minimum}` : `from ${schema.minimum} to ${schema.maximum}`}`);
  if (t === "string" && value.length > (schema.maxLength ?? Infinity)) throw Error(`${at} is longer than ${schema.maxLength} characters`);
  if (t === "string" && schema.pattern && !new RegExp(schema.pattern).test(value)) throw Error(`${at} must match ${schema.pattern}`);
  if (t === "array") {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) throw Error(`${at} must have ${schema.minItems ?? 0} to ${schema.maxItems ?? "any number of"} items`);
    if (schema.items) value.forEach((v, i) => check(schema.items, v, `${at}[${i}]`));
  }
  if (t === "object") {
    for (const k of schema.required || []) if (value[k] === undefined) throw Error(`${at}.${k} is required`);
    for (const [k, v] of Object.entries(value)) {
      const sub = schema.properties && Object.hasOwn(schema.properties, k) ? schema.properties[k] : null;
      if (sub) check(sub, v, `${at}.${k}`);
      else if (schema.additionalProperties === false) throw Error(`${at}.${k} is unknown. Known: ${Object.keys(schema.properties || {}).join(", ")}`);
      else if (typeof schema.additionalProperties === "object") check(schema.additionalProperties, v, `${at}.${k}`);
    }
  }
  return value;
}
module.exports = { check };
