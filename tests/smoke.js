"use strict";

process.env.TZ = "Europe/Warsaw";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const toolPages = ["base64", "json", "json_compare", "jwt", "timestamp", "uuid"];
const pages = ["index.html", "apps/index.html", ...toolPages.map((tool) => `${tool}/index.html`)];
const subtle = crypto.webcrypto.subtle;
const tests = [];

function test(name, run) {
  tests.push({ name, run });
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function exists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

/* A small fake DOM: enough to run each tool's real scripts against its real page. */

function makeElement(id) {
  const listeners = {};
  let text = "";
  let html = "";

  return {
    id,
    value: "",
    className: "",
    placeholder: "",
    checked: false,
    disabled: false,
    hidden: false,
    files: [],
    attributes: {},
    children: [],
    classList: { toggle: () => true },
    get textContent() { return text; },
    set textContent(value) { text = String(value); html = ""; },
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; text = value.replace(/<[^>]+>/g, ""); },
    addEventListener(name, handler) { (listeners[name] = listeners[name] || []).push(handler); },
    dispatch(name, event) {
      return Promise.all((listeners[name] || []).map((handler) => handler({ currentTarget: this, ...event })));
    },
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; },
    removeAttribute(name) { delete this.attributes[name]; },
    appendChild(child) { this.children.push(child); },
    focus() {}
  };
}

function loadTool(tool) {
  const html = read(`${tool}/index.html`);
  const elements = {};
  const timers = new Map();
  const copied = [];

  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    elements[id] = makeElement(id);
  }
  for (const [, id, value] of html.matchAll(/<textarea id="([^"]+)"[^>]*>([^<]*)<\/textarea>/g)) {
    elements[id].value = value;
  }
  if (elements.encodeAlgorithm) {
    elements.encodeAlgorithm.value = "none";
  }
  if (elements.unitSelect) {
    elements.unitSelect.value = "auto";
  }
  if (elements.countInput) {
    elements.countInput.value = "1";
  }

  const context = {
    TextDecoder, TextEncoder, URL, Blob, atob, btoa, console,
    Uint8Array,
    crypto: crypto.webcrypto,
    navigator: { clipboard: { writeText: async (text) => { copied.push(text); } } },
    setTimeout: (run) => { const id = timers.size + 1; timers.set(id, run); return id; },
    clearTimeout: (id) => timers.delete(id),
    document: {
      documentElement: makeElement("html"),
      createElement: makeElement,
      getElementById: (id) => elements[id] || null
    }
  };

  context.window = context;
  vm.createContext(context);
  for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) {
    const file = path.join(tool, src);
    vm.runInContext(read(file), context, { filename: file });
  }

  return { ...elements, context, timers, copied };
}

function enter(element, value) {
  element.value = value;
  return element.dispatch("input");
}

function base64UrlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function toPem(label, buffer) {
  return `-----BEGIN ${label}-----\n${Buffer.from(buffer).toString("base64").match(/.{1,64}/g).join("\n")}\n-----END ${label}-----`;
}

/* Pages */

test("pages load shared assets and have no inline code the CSP would block", () => {
  pages.forEach((file) => {
    const html = read(file);

    assert(html.includes("default-src 'none'"), `${file} must have a CSP`);
    assert(!html.includes("connect-src"), `${file} must not allow network connections`);
    assert(!/<style|\sstyle=|\son\w+=|<script>/.test(html), `${file} must not use inline styles or scripts`);
    assert(html.includes('id="themeToggle"'), `${file} must include the theme toggle`);

    for (const [, url] of html.matchAll(/(?:href|src)="(\.[^"]*)"/g)) {
      const target = path.join(path.dirname(file), url.replace(/\?.*$/, ""));
      assert(exists(target.endsWith("/") ? `${target}index.html` : target), `${file} links to missing ${url}`);
    }
  });

  assert(read("index.html").includes('href="./apps/"'), "main index must link to the apps page");
  toolPages.forEach((tool) => {
    assert(read(`${tool}/index.html`).includes(`data-current="${tool}"`), `${tool} must name itself in the navigation`);
    assert(read("index.html").includes(`./${tool}/`), `main index must link to ${tool}`);
    assert(read("assets/toolkit/tool.js").includes(`["${tool}", `), `navigation must include ${tool}`);
  });
});

test("main page search finds single Rust apps and hides them otherwise", async () => {
  const html = read("index.html");
  const cards = [...html.matchAll(/<article class="tool-card[^"]*"([^>]*)>([\s\S]*?)<\/article>/g)].map(([, attributes, body]) => {
    const card = makeElement();
    card.innerHTML = body;
    card.name = body.match(/<a [^>]*>([^<]+)</)[1];
    card.hidden = /\shidden\b/.test(attributes);
    card.setAttribute("data-keywords", attributes.match(/data-keywords="([^"]*)"/)[1]);
    card.hasAttribute = (name) => attributes.includes(name);
    return card;
  });
  const elements = { toolSearch: makeElement("toolSearch"), noTools: makeElement("noTools") };
  const visible = () => cards.filter((card) => !card.hidden).map((card) => card.name);
  const initial = visible();

  vm.runInNewContext(read("assets/index.js"), {
    ToolKit: { $: (id) => elements[id] },
    document: { querySelectorAll: () => cards }
  });

  const links = (page) => [...page.matchAll(/<h2>(<a href="https:[^<]+<\/a>)<\/h2>/g)].map(([, link]) => link);
  assert.deepStrictEqual(links(html), links(read("apps/index.html")), "main index must list the same apps as the apps page");
  assert.strictEqual(initial.length, toolPages.length + 1);

  await enter(elements.toolSearch, "com");
  assert(visible().includes("wincom"));
  await enter(elements.toolSearch, "WinCom");
  assert.deepStrictEqual(visible(), ["wincom"]);
  await enter(elements.toolSearch, "nothing-like-this");
  assert.deepStrictEqual(visible(), []);
  assert.strictEqual(elements.noTools.hidden, false);
  await enter(elements.toolSearch, "");
  assert.deepStrictEqual(visible(), initial);
});

test("every offline file exists and every page asset is available offline", () => {
  const context = { self: { location: { href: "https://example.test/sw.js" }, addEventListener() {} }, URL };
  vm.createContext(context);
  const known = vm.runInContext(`${read("sw.js")}; [...known]`, context).map((url) => url.replace("https://example.test/", ""));

  known.forEach((file) => assert(exists(file === "" || file.endsWith("/") ? `${file}index.html` : file), `missing ${file}`));
  pages.forEach((page) => {
    for (const [, url] of read(page).matchAll(/<(?:script|link)[^>]*(?:src|href)="([^"]+)"/g)) {
      assert(known.includes(path.join(path.dirname(page), url.replace(/\?.*$/, ""))), `${page} asset is not offline: ${url}`);
    }
  });
});

test("offline worker ignores other projects on the same domain", () => {
  const handlers = {};
  const context = {
    self: { location: { href: "https://example.test/sw.js" }, addEventListener: (name, run) => { handlers[name] = run; } },
    URL, fetch: async () => ({ ok: false }), caches: {}, Response
  };
  vm.createContext(context);
  vm.runInContext(read("sw.js"), context);
  const handled = (url, method = "GET") => {
    let responded = false;
    handlers.fetch({ request: { url, method }, respondWith() { responded = true; } });
    return responded;
  };

  assert(handled("https://example.test/json/"));
  assert(handled("https://example.test/json/index.html?x=1"));
  assert(!handled("https://example.test/other-project/"));
  assert(!handled("https://example.test/json/", "POST"));
});

test("copy label recovers after a double click", () => {
  const tool = loadTool("json");
  const button = tool.copyOutputBtn;

  button.textContent = "Copy";
  tool.context.ToolKit.flashButton(button, "Copied");
  tool.context.ToolKit.flashButton(button, "Copied");
  tool.timers.forEach((run) => run());
  assert.strictEqual(button.textContent, "Copy");
});

/* JSON */

test("JSON parser agrees with JSON.parse", () => {
  const { ToolJson } = loadTool("json").context;
  const valid = ['{"a":[1,-0.5,2e4,true,false,null,"x\\n\\u00f3\\"\\\\"],"b":{},"c":[]}', " [ ] ", '"x"', "0", '{"":{"a b":[[[]]]}}'];
  const invalid = ["{", "[1,]", '{"a":1,}', "{a:1}", "01", "1.", "-", "+1", "nul", '"a', '"\\x"', '"\\u12"', '"a\nb"', "[1 2]", "{} x", "'a'", ".5", "NaN", "\ufeff{}"];

  valid.forEach((text) => {
    const result = ToolJson.parse(text);
    assert(result.ok, `${text}: ${result.error}`);
    assert.deepStrictEqual(JSON.parse(ToolJson.minify(result.value)), JSON.parse(text));
    assert.deepStrictEqual(JSON.parse(ToolJson.format(result.value)), JSON.parse(text));
  });
  invalid.forEach((text) => {
    assert.throws(() => JSON.parse(text));
    assert.strictEqual(ToolJson.parse(text).ok, false, `should reject ${text}`);
  });

  const sample = JSON.stringify({ a: [1, { b: [] }], c: {}, d: "<b>" });
  assert.strictEqual(ToolJson.format(ToolJson.parse(sample).value), JSON.stringify(JSON.parse(sample), null, 2));
  assert.match(ToolJson.parse('{\n  "a": x\n}').error, /line 2, column 8/);
  assert.strictEqual(ToolJson.parse("[".repeat(1e6)).ok, false);
  assert(ToolJson.parse(JSON.stringify("ab\\".repeat(1e6))).ok, "long strings must parse");
});

test("JSON Formatter keeps numbers, key order and duplicate keys", () => {
  const tool = loadTool("json");

  enter(tool.sourceInput, '{"2":12345678901234567890,"1":1.0,"2":0}');
  assert.match(tool.status.textContent, /duplicate keys: \$\["2"\]/);
  tool.minifyBtn.dispatch("click");
  assert.strictEqual(tool.sourceInput.value, '{"2":12345678901234567890,"1":1.0,"2":0}');
  enter(tool.sourceInput, '{"a":"<img>"}');
  assert(!tool.formattedOutput.innerHTML.includes("<img>"), "output must be escaped");
});

test("JSON Clean removes invisible characters and keeps real text", () => {
  const tool = loadTool("json");

  tool.sourceInput.value = '\ufeff{\u00a0"n":\u200b"Zażółć 👨‍👩‍👧\t\u0000x"}';
  tool.cleanBtn.dispatch("click");
  assert.strictEqual(tool.sourceInput.value, '{ "n":"Zażółć 👨‍👩‍👧\\tx"}');
  assert.strictEqual(tool.status.textContent, "Cleaned 5 characters. JSON is valid.");
});

/* JSON Compare */

function compare(left, right) {
  const tool = loadTool("json_compare");

  tool.leftInput.value = left;
  tool.rightInput.value = right;
  tool.compareBtn.dispatch("click");
  tool.changes = [...tool.changesList.innerHTML.matchAll(/change-path">(.*?)<\/span>/g)].map((match) => match[1].replace(/&gt;/g, ">"));
  return tool;
}

test("JSON Compare reports changes with paths", () => {
  const tool = compare(
    '{"id":1,"name":"old","removeMe":true,"list":["same","gone"],"nested":{"count":2}}',
    '{"id":1,"name":"new","addedRoot":"yes","list":["same","added"],"nested":{"count":3,"addedNested":false}}'
  );

  assert.strictEqual(tool.summary.textContent, "Different: 6 changes. 2 added, 1 removed, 3 changed.");
  assert.deepStrictEqual(tool.changes, [
    '$.addedRoot added: "yes"',
    '$.list[1] changed: "gone" -> "added"',
    '$.name changed: "old" -> "new"',
    "$.nested.addedNested added: false",
    "$.nested.count changed: 2 -> 3",
    "$.removeMe removed: true"
  ]);
});

test("JSON Compare handles numbers, special keys and array shifts", () => {
  assert.deepStrictEqual(compare("12345678901234567890", "12345678901234567891").changes, ["$ changed: 12345678901234567890 -> 12345678901234567891"]);
  assert.match(compare('{"a":[1.0,2e4,-0,0.10]}', '{"a":[1,20000,0,1e-1]}').summary.textContent, /^Equal/);
  assert.match(compare('{"a":1,"b":2}', '{"b":2,"a":1}').summary.textContent, /^Equal/);
  assert.deepStrictEqual(compare('{"__proto__":1}', '{"__proto__":2}').changes, ["$.__proto__ changed: 1 -> 2"]);
  assert.deepStrictEqual(compare("[1,2,3,4]", "[0,1,2,3,4]").changes, ["$[0] added: 0"]);
  assert.deepStrictEqual(compare("[1,2,3]", "[1,3]").changes, ["$[1] removed: 2"]);
  assert.deepStrictEqual(compare('[1,{"a":1}]', '[0,1,{"a":2}]').changes, ["$[0] added: 0", "$[1].a (now $[2].a) changed: 1 -> 2"]);
  assert.deepStrictEqual(compare('{"a.b":1,"a":{"b":1}}', '{"a.b":2,"a":{"b":1}}').changes, ['$["a.b"] changed: 1 -> 2']);
});

test("JSON Compare highlights whole added objects and only those", () => {
  const states = (html) => [...html.matchAll(/json-line (\w*)/g)].map((match) => match[1]);

  assert.deepStrictEqual(states(compare("{}", '{"a":{"b":1}}').rightOutput.innerHTML), ["contains", "added", "added", "added", "contains"]);
  assert.deepStrictEqual(
    states(compare('{"a.b":1,"a":{"b":1}}', '{"a.b":2,"a":{"b":1}}').leftOutput.innerHTML),
    ["contains", "changed", "", "", "", "contains"]
  );
});

/* Base64 */

test("Base64 handles text, URL-safe input, data URLs and errors", () => {
  const tool = loadTool("base64");

  enter(tool.decodedInput, "zażółć 😀??>");
  assert.strictEqual(tool.encodedInput.value, Buffer.from("zażółć 😀??>").toString("base64"));
  tool.urlSafeInput.checked = true;
  tool.urlSafeInput.dispatch("change");
  assert.strictEqual(tool.encodedInput.value, Buffer.from("zażółć 😀??>").toString("base64url"));

  enter(tool.encodedInput, tool.encodedInput.value);
  assert.strictEqual(tool.decodedInput.value, "zażółć 😀??>");
  enter(tool.encodedInput, "data:text/plain;base64,aGk=");
  assert.strictEqual(tool.decodedInput.value, "hi");

  ["not valid base64 !!!", "ab=c", "a"].forEach((value) => {
    enter(tool.encodedInput, value);
    assert.strictEqual(tool.decodedInput.value, "");
    assert.match(tool.status.textContent, /^Decode error:/);
    assert.strictEqual(tool.downloadBtn.disabled, true);
  });
});

test("Base64 handles binary data and files", async () => {
  const tool = loadTool("base64");
  const bytes = crypto.randomBytes(100000);

  enter(tool.encodedInput, "iVBORw0KGgo=");
  assert.match(tool.status.textContent, /^Decoded 8 bytes of binary data/);
  assert.strictEqual(tool.downloadBtn.disabled, false);

  bytes[0] = 0xff;
  tool.fileInput.files = [{ name: "x.bin", size: bytes.length, arrayBuffer: async () => new Uint8Array(bytes).buffer }];
  tool.fileInput.dispatch("change");
  await new Promise(setImmediate);
  assert.strictEqual(tool.encodedInput.value, bytes.toString("base64"));
  assert.match(tool.status.textContent, /^Encoded x\.bin, 100,000 bytes/);
});

/* JWT */

const sampleJwk = { alg: "none", typ: "JWT" };

test("JWT decodes tokens and rejects bad ones without crashing", () => {
  const tool = loadTool("jwt");
  const header = base64UrlJson(sampleJwk);

  assert.strictEqual(tool.decodeResult.textContent, "JWT decoded.");
  enter(tool.tokenInput, `Bearer ${header}.${base64UrlJson({ sub: "x", exp: "soon" })}.`);
  assert.strictEqual(tool.subjectResult.textContent, "x");
  assert.match(tool.expiresResult.textContent, /not a number/);
  enter(tool.tokenInput, `${header}.${Buffer.from('{"id":12345678901234567890}').toString("base64url")}.`);
  assert.match(tool.payloadOutput.textContent, /12345678901234567890/);

  [
    [`${header}.${base64UrlJson(null)}.`, /Payload must be a JSON object/],
    [`${base64UrlJson([])}.${base64UrlJson({})}.`, /Header must be a JSON object/],
    ["a.b.c.d.e", /JWE/],
    ["abc", /must contain/]
  ].forEach(([token, message]) => {
    enter(tool.tokenInput, token);
    assert.match(tool.decodeResult.textContent, message);
    assert.strictEqual(tool.payloadOutput.textContent, "");
  });
});

async function sign(tool, algorithm, key) {
  tool.encodeAlgorithm.value = algorithm;
  await tool.encodeAlgorithm.dispatch("change");
  await enter(tool.encodeSecret, key);
  await tool.encodeBtn.dispatch("click");
}

async function verify(tool, key) {
  await enter(tool.keyInput, key);
  await tool.verifyBtn.dispatch("click");
  return tool.verifyResult.textContent;
}

test("JWT signs and verifies every algorithm with PEM, JWK and JWK Set", async () => {
  const rsa = { modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  const keyParams = { EdDSA: { name: "Ed25519" } };

  [256, 384, 512].forEach((bits) => {
    keyParams[`RS${bits}`] = { ...rsa, name: "RSASSA-PKCS1-v1_5", hash: `SHA-${bits}` };
    keyParams[`PS${bits}`] = { ...rsa, name: "RSA-PSS", hash: `SHA-${bits}` };
    keyParams[`ES${bits}`] = { name: "ECDSA", namedCurve: bits === 512 ? "P-521" : `P-${bits}` };
  });

  for (const [algorithm, params] of Object.entries(keyParams)) {
    const tool = loadTool("jwt");
    const pair = await subtle.generateKey(params, true, ["sign", "verify"]);
    const other = await subtle.generateKey(params, true, ["sign", "verify"]);
    const privatePem = toPem("PRIVATE KEY", await subtle.exportKey("pkcs8", pair.privateKey));
    const publicPem = toPem("PUBLIC KEY", await subtle.exportKey("spki", pair.publicKey));
    const publicJwk = await subtle.exportKey("jwk", pair.publicKey);

    await sign(tool, algorithm, privatePem);
    assert.match(tool.encodeResult.textContent, /^Token encoded and signed/, `${algorithm}: ${tool.encodeResult.textContent}`);
    assert.strictEqual(tool.keyInput.value, publicPem, `${algorithm} must hand over the public key, not the private one`);
    assert.strictEqual(tool.tokenInput.value, tool.generatedTokenOutput.textContent);
    await tool.verifyBtn.dispatch("click");
    assert.strictEqual(tool.verifyResult.textContent, "Signature is valid.", algorithm);

    assert.strictEqual(await verify(tool, JSON.stringify(publicJwk)), "Signature is valid.", algorithm);
    assert.strictEqual(await verify(tool, JSON.stringify({ keys: [{ kty: "oct", k: "AA" }, publicJwk] })), "Signature is valid.", algorithm);
    assert.strictEqual(await verify(tool, toPem("PUBLIC KEY", await subtle.exportKey("spki", other.publicKey))), "Signature is invalid.", algorithm);
    assert.match(await verify(tool, privatePem), /This is a private key/);

    await sign(tool, algorithm, JSON.stringify(await subtle.exportKey("jwk", pair.privateKey)));
    assert.match(tool.encodeResult.textContent, /^Token encoded and signed/, algorithm);
    await sign(tool, algorithm, JSON.stringify(publicJwk));
    assert.match(tool.encodeResult.textContent, /public JWK/, algorithm);
  }
});

test("JWT HMAC matches Node, enforces key length and picks keys by kid", async () => {
  const tool = loadTool("jwt");
  const secret = "0123456789abcdef".repeat(4);

  for (const bits of [256, 384, 512]) {
    await sign(tool, `HS${bits}`, secret);
    const [header, payload, signature] = tool.generatedTokenOutput.textContent.split(".");
    assert.strictEqual(signature, crypto.createHmac(`sha${bits}`, secret).update(`${header}.${payload}`).digest("base64url"));
    assert.strictEqual(await verify(tool, secret), "Signature is valid.");
    assert.strictEqual(await verify(tool, "wrong"), "Signature is invalid.");
  }

  const signingInput = `${base64UrlJson({ alg: "HS256", kid: "b" })}.${base64UrlJson({})}`;
  const jwk = (kid, value) => ({ kty: "oct", kid, k: Buffer.from(value).toString("base64url") });
  enter(tool.tokenInput, `${signingInput}.${crypto.createHmac("sha256", secret).update(signingInput).digest("base64url")}`);
  assert.strictEqual(await verify(tool, JSON.stringify({ keys: [jwk("a", "nope"), jwk("b", secret)] })), "Signature is valid.");
  assert.match(await verify(tool, JSON.stringify({ keys: [jwk("a", "nope")] })), /no HS256 key with kid "b"/);
  assert.match(await verify(tool, toPem("PUBLIC KEY", "x")), /uses a shared secret/);
});

test("JWT encoder never leaves an outdated token on screen", async () => {
  const tool = loadTool("jwt");

  await enter(tool.encodePayloadInput, '{"id":12345678901234567890}');
  await tool.encodeBtn.dispatch("click");
  assert.match(tool.payloadOutput.textContent, /12345678901234567890/);

  await sign(tool, "HS256", "too-short");
  assert.strictEqual(tool.generatedTokenOutput.textContent, "");
  assert.match(tool.encodeResult.textContent, /at least 256 bits. Current secret is 72 bits/);

  await enter(tool.encodeHeaderInput, "null");
  await tool.encodeBtn.dispatch("click");
  assert.match(tool.encodeResult.textContent, /Header must be a JSON object/);
});

/* UUID */

test("UUID generates valid, unique and ordered values", () => {
  const tool = loadTool("uuid");

  assert.strictEqual(tool.validationResult.textContent, "Valid UUID v4.");
  tool.countInput.value = "1000";
  tool.generateV7Btn.dispatch("click");

  const uuids = tool.uuidResult.textContent.split("\n");
  assert.strictEqual(new Set(uuids).size, 1000);
  assert.deepStrictEqual([...uuids].sort(), uuids, "v7 values must sort in creation order");
  uuids.forEach((uuid) => assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
  assert(Math.abs(parseInt(uuids[0].replace("-", "").slice(0, 12), 16) - Date.now()) < 5000);

  tool.countInput.value = "99999";
  tool.generateBtn.dispatch("click");
  assert.strictEqual(tool.countInput.value, "1000");
});

test("UUID validates every version and special values", () => {
  const tool = loadTool("uuid");

  [
    ["019b76da-a800-7000-8000-000000000000", "Valid UUID v7."],
    ["{C232AB00-9414-11EC-B3C8-9F6BDECED846}", "Valid UUID v1."],
    ["urn:uuid:1ec9414c-232a-6b00-b3c8-9f6bdeced846", "Valid UUID v6."],
    ["00000000-0000-0000-0000-000000000000", "Valid nil UUID."],
    ["ffffffff-ffff-ffff-ffff-ffffffffffff", "Valid max UUID."],
    ["019b76da-a800-7000-c000-000000000000", "The format is right, but this is not a standard UUID version 1-8."],
    ["nope", "Not a valid UUID."]
  ].forEach(([value, message]) => {
    enter(tool.uuidInput, value);
    assert.strictEqual(tool.validationResult.textContent, message);
  });

  enter(tool.uuidInput, "C232AB00-9414-11EC-B3C8-9F6BDECED846");
  assert.strictEqual(tool.utcTimeResult.textContent, "Tue, 22 Feb 2022 19:22:22 GMT");
  assert.strictEqual(tool.uuidInput.value, "C232AB00-9414-11EC-B3C8-9F6BDECED846", "typing must not be rewritten");
});

/* Timestamp */

function convertDate(tool, value) {
  tool.dateInput.value = value;
  tool.dateBtn.dispatch("click");
  return tool.isoResult.textContent;
}

function convertTimestamp(tool, value, unit = "auto") {
  tool.timestampInput.value = value;
  tool.unitSelect.value = unit;
  tool.timestampBtn.dispatch("click");
  return tool.isoResult.textContent;
}

test("Timestamp detects units", () => {
  const tool = loadTool("timestamp");

  ["1767225600", "1767225600000", "1767225600000000", "1767225600000000000"].forEach((value) => {
    assert.strictEqual(convertTimestamp(tool, value), "2026-01-01T00:00:00.000Z");
  });
  assert.strictEqual(convertTimestamp(tool, "1767225600.123"), "2026-01-01T00:00:00.123Z");
  assert.strictEqual(convertTimestamp(tool, "-1"), "1969-12-31T23:59:59.000Z");
  assert.strictEqual(convertTimestamp(tool, "-1", "ns"), "1969-12-31T23:59:59.999Z");
  assert.strictEqual(convertTimestamp(tool, "1000", "ms"), "1970-01-01T00:00:01.000Z");

  tool.dateInput.value = "unchanged";
  assert.strictEqual(convertTimestamp(tool, "9".repeat(40)), "-");
  assert.strictEqual(tool.dateInput.value, "unchanged");
  assert.match(tool.status.textContent, /outside the supported range/);
  assert.strictEqual(convertTimestamp(tool, "abc"), "-");
});

test("Timestamp parses dates in the selected zone and rejects impossible ones", () => {
  const tool = loadTool("timestamp");

  [
    ["2026-08-05", "2026-08-04T22:00:00.000Z"],
    ["2026-08-05 00:00:00", "2026-08-04T22:00:00.000Z"],
    ["2026-08-05T14:30:00.123Z", "2026-08-05T14:30:00.123Z"],
    ["2024-01-02 03:04:05 +02:30", "2024-01-02T00:34:05.000Z"],
    ["2024-01-02 03:04:05 -0230", "2024-01-02T05:34:05.000Z"],
    ["2024-02-29", "2024-02-28T23:00:00.000Z"],
    ["5 Aug 2026 14:30", "2026-08-05T12:30:00.000Z"],
    ["Wed, 05 Aug 2026 14:30:00 GMT", "2026-08-05T14:30:00.000Z"]
  ].forEach(([value, iso]) => assert.strictEqual(convertDate(tool, value), iso, value));

  ["2026-02-31 10:00:00", "2026-02-29", "2026-13-01", "2026-01-01 25:00", "2024-01-02 03:04:05 +99:99", "31 Feb 2026", "hello 1"].forEach((value) => {
    assert.strictEqual(convertDate(tool, value), "-", value);
    assert.strictEqual(tool.status.textContent, "Date could not be parsed.");
  });

  tool.zoneSelect.value = "America/New_York";
  assert.strictEqual(convertDate(tool, "2026-08-05 08:00"), "2026-08-05T12:00:00.000Z");
  assert.strictEqual(tool.localResult.textContent, "2026-08-05 08:00:00 -04:00");
  tool.zoneSelect.value = "Asia/Kolkata";
  tool.zoneSelect.dispatch("change");
  assert.strictEqual(tool.localResult.textContent, "2026-08-05 17:30:00 +05:30");
  assert.strictEqual(tool.isoResult.textContent, "2026-08-05T12:00:00.000Z");
});

test("Timestamp explains clock changes and round-trips", () => {
  const tool = loadTool("timestamp");

  assert.strictEqual(convertDate(tool, "2026-03-29 02:30:00"), "2026-03-29T01:30:00.000Z");
  assert.match(tool.status.textContent, /skipped by a clock change/);
  assert.strictEqual(convertDate(tool, "2026-10-25 02:30:00"), "2026-10-25T00:30:00.000Z");
  assert.match(tool.status.textContent, /happened twice/);

  ["0", "1767225600.123", "-9999999999", "-62167219200", "-50000000000", "99999999999", "253402300799000"].forEach((value) => {
    const iso = convertTimestamp(tool, value);
    assert.strictEqual(convertDate(tool, tool.dateInput.value), iso, value);
    assert.strictEqual(convertTimestamp(tool, tool.timestampInput.value, tool.unitSelect.value), iso, value);
  });
});

test("Timestamp copy buttons copy the converted value", () => {
  const tool = loadTool("timestamp");

  convertTimestamp(tool, "1767225600");
  tool.copyDateBtn.dispatch("click");
  tool.copyTimestampBtn.dispatch("click");
  assert.deepStrictEqual(tool.copied, ["2026-01-01 01:00:00 +01:00", "1767225600"]);
});

async function main() {
  let failed = 0;

  for (const { name, run } of tests) {
    try {
      await run();
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}\n${error.stack}\n`);
    }
  }

  console.log(failed === 0 ? `Smoke checks passed (${tests.length} tests).` : `${failed} of ${tests.length} tests failed.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main();
