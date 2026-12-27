/*
 * JSON parser that keeps what JSON.parse throws away: exact number text,
 * key order, duplicate keys, and the position of errors.
 *
 * Nodes: { type: "object", entries: [{ key, value }] }
 *        { type: "array", items: [node] }
 *        { type: "string" | "boolean" | "null", value }
 *        { type: "number", raw }
 */
(function (global) {
  "use strict";

  var numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  var plainCharsPattern = /[^"\\\u0000-\u001f]*/y;
  var literals = { t: ["true", "boolean", true], f: ["false", "boolean", false], n: ["null", "null", null] };

  function describePosition(text, index) {
    var before = text.slice(0, index);
    var line = before.split("\n").length;

    return "line " + line + ", column " + (index - before.lastIndexOf("\n"));
  }

  function parseNodes(text, duplicates) {
    var index = 0;

    function fail(message) {
      throw new SyntaxError(message + " at " + describePosition(text, index) + ".");
    }

    function describeCurrent() {
      return index >= text.length ? "Unexpected end of input" : "Unexpected " + JSON.stringify(String.fromCodePoint(text.codePointAt(index)));
    }

    function skipWhitespace() {
      var char = text[index];

      while (char === " " || char === "\n" || char === "\r" || char === "\t") {
        index += 1;
        char = text[index];
      }
    }

    function parseString() {
      var start = index;

      index += 1;
      for (;;) {
        plainCharsPattern.lastIndex = index;
        plainCharsPattern.test(text);
        index = plainCharsPattern.lastIndex;

        if (index >= text.length) {
          fail("Unterminated string");
        }
        if (text[index] === '"') {
          index += 1;
          return JSON.parse(text.slice(start, index));
        }
        if (text[index] !== "\\") {
          fail("Unescaped control character in string");
        }
        if (!/^(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(text.slice(index + 1, index + 6))) {
          fail("Invalid escape sequence");
        }
        index += 2;
      }
    }

    function parseObject(path) {
      var entries = [];
      var seen = new Set();
      var key;

      index += 1;
      skipWhitespace();
      if (text[index] === "}") {
        index += 1;
        return { type: "object", entries: entries };
      }

      for (;;) {
        skipWhitespace();
        if (text[index] !== '"') {
          fail(describeCurrent() + ", expected a double-quoted key");
        }
        key = parseString();
        if (seen.has(key)) {
          duplicates.add(appendPath(path, key));
        }
        seen.add(key);
        skipWhitespace();
        if (text[index] !== ":") {
          fail(describeCurrent() + ', expected ":"');
        }
        index += 1;
        entries.push({ key: key, value: parseValue(appendPath(path, key)) });
        skipWhitespace();
        if (text[index] === "}") {
          index += 1;
          return { type: "object", entries: entries };
        }
        if (text[index] !== ",") {
          fail(describeCurrent() + ', expected "," or "}"');
        }
        index += 1;
      }
    }

    function parseArray(path) {
      var items = [];

      index += 1;
      skipWhitespace();
      if (text[index] === "]") {
        index += 1;
        return { type: "array", items: items };
      }

      for (;;) {
        items.push(parseValue(appendPath(path, items.length)));
        skipWhitespace();
        if (text[index] === "]") {
          index += 1;
          return { type: "array", items: items };
        }
        if (text[index] !== ",") {
          fail(describeCurrent() + ', expected "," or "]"');
        }
        index += 1;
      }
    }

    function parseValue(path) {
      var char;
      var literal;
      var match;

      skipWhitespace();
      char = text[index];

      if (char === "{") {
        return parseObject(path);
      }
      if (char === "[") {
        return parseArray(path);
      }
      if (char === '"') {
        return { type: "string", value: parseString() };
      }

      literal = Object.hasOwn(literals, char) ? literals[char] : null;
      if (literal && text.startsWith(literal[0], index)) {
        index += literal[0].length;
        return { type: literal[1], value: literal[2] };
      }

      numberPattern.lastIndex = index;
      match = numberPattern.exec(text);
      if (!match) {
        fail(describeCurrent());
      }
      index += match[0].length;
      return { type: "number", raw: match[0] };
    }

    var root = parseValue("$");

    skipWhitespace();
    if (index < text.length) {
      fail(describeCurrent() + " after the end of the JSON");
    }
    return root;
  }

  // Returns { ok, value, duplicates } or { ok: false, empty, error }.
  function parse(text) {
    var duplicates = new Set();

    if (text.trim() === "") {
      return { ok: false, empty: true, error: "Empty input" };
    }

    try {
      return { ok: true, value: parseNodes(text, duplicates), duplicates: Array.from(duplicates) };
    } catch (error) {
      return {
        ok: false,
        empty: false,
        error: error instanceof RangeError ? "The document is nested too deeply." : error.message
      };
    }
  }

  function appendPath(base, part) {
    if (typeof part === "number") {
      return base + "[" + part + "]";
    }
    return /^[\p{L}_$][\p{L}\p{N}_$-]*$/u.test(part) ? base + "." + part : base + "[" + JSON.stringify(part) + "]";
  }

  function scalarText(node) {
    return node.type === "number" ? node.raw : JSON.stringify(node.value);
  }

  function minify(node) {
    if (node.type === "object") {
      return "{" + node.entries.map(function (entry) {
        return JSON.stringify(entry.key) + ":" + minify(entry.value);
      }).join(",") + "}";
    }
    if (node.type === "array") {
      return "[" + node.items.map(minify).join(",") + "]";
    }
    return scalarText(node);
  }

  function span(className, text) {
    return '<span class="' + className + '">' + global.ToolKit.escapeHtml(text) + "</span>";
  }

  // One { text, html, node } per line of two-space indented output.
  function toLines(root) {
    var lines = [];

    function walk(node, indent, keyText, suffix) {
      var isObject = node.type === "object";
      var children = isObject ? node.entries : node.items;
      var prefix = keyText === null ? "" : keyText + ": ";
      var prefixHtml = keyText === null ? "" : span("key", keyText) + ": ";
      var open = isObject ? "{" : "[";
      var close = isObject ? "}" : "]";
      var value;

      if (!children) {
        value = scalarText(node);
        lines.push({ text: indent + prefix + value + suffix, html: indent + prefixHtml + span(node.type, value) + suffix, node: node });
        return;
      }

      if (children.length === 0) {
        lines.push({ text: indent + prefix + open + close + suffix, html: indent + prefixHtml + open + close + suffix, node: node });
        return;
      }

      lines.push({ text: indent + prefix + open, html: indent + prefixHtml + open, node: node });
      children.forEach(function (child, position) {
        walk(
          isObject ? child.value : child,
          indent + "  ",
          isObject ? JSON.stringify(child.key) : null,
          position < children.length - 1 ? "," : ""
        );
      });
      lines.push({ text: indent + close + suffix, html: indent + close + suffix, node: node });
    }

    walk(root, "", null, "");
    return lines;
  }

  function format(node) {
    return toLines(node).map(function (line) {
      return line.text;
    }).join("\n");
  }

  function highlight(node) {
    return toLines(node).map(function (line) {
      return line.html;
    }).join("\n");
  }

  // Same value, same text: 1, 1.0 and 10e-1 all become "1e0".
  function canonicalNumber(raw) {
    var parts = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
    var fraction = parts[3] || "";
    var digits = (parts[2] + fraction).replace(/^0+/, "");
    var trimmed = digits.replace(/0+$/, "");

    if (trimmed === "") {
      return "0";
    }
    return parts[1] + trimmed + "e" + (BigInt(parts[4] || 0) - BigInt(fraction.length) + BigInt(digits.length - trimmed.length));
  }

  global.ToolJson = {
    appendPath: appendPath,
    canonicalNumber: canonicalNumber,
    format: format,
    highlight: highlight,
    minify: minify,
    parse: parse,
    toLines: toLines
  };
}(window));
