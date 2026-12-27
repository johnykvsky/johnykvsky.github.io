(function () {
  "use strict";

  var tokenInput = ToolKit.$("tokenInput");
  var decodeView = ToolKit.$("decodeView");
  var encodeView = ToolKit.$("encodeView");
  var decodeModeBtn = ToolKit.$("decodeModeBtn");
  var encodeModeBtn = ToolKit.$("encodeModeBtn");
  var keyInput = ToolKit.$("keyInput");
  var decodeResult = ToolKit.$("decodeResult");
  var verifyResult = ToolKit.$("verifyResult");
  var headerOutput = ToolKit.$("headerOutput");
  var payloadOutput = ToolKit.$("payloadOutput");
  var algorithmResult = ToolKit.$("algorithmResult");
  var typeResult = ToolKit.$("typeResult");
  var subjectResult = ToolKit.$("subjectResult");
  var issuerResult = ToolKit.$("issuerResult");
  var audienceResult = ToolKit.$("audienceResult");
  var issuedAtResult = ToolKit.$("issuedAtResult");
  var notBeforeResult = ToolKit.$("notBeforeResult");
  var expiresResult = ToolKit.$("expiresResult");
  var timeStatusResult = ToolKit.$("timeStatusResult");
  var encodeAlgorithm = ToolKit.$("encodeAlgorithm");
  var encodeSecret = ToolKit.$("encodeSecret");
  var encodeHeaderInput = ToolKit.$("encodeHeaderInput");
  var encodePayloadInput = ToolKit.$("encodePayloadInput");
  var generatedTokenOutput = ToolKit.$("generatedTokenOutput");
  var encodeResult = ToolKit.$("encodeResult");
  var lastHeader = "";
  var lastPayload = "";
  var lastGeneratedToken = "";
  var decodedToken = null;

  // Counters that let a newer action discard the result of an older one.
  var verifyRun = 0;
  var encodeRun = 0;

  var algorithms = {
    EdDSA: { type: "Ed25519", importParams: { name: "Ed25519" }, signParams: { name: "Ed25519" } }
  };

  [[256, "P-256"], [384, "P-384"], [512, "P-521"]].forEach(function (size) {
    var bits = size[0];
    var hash = "SHA-" + bits;

    algorithms["HS" + bits] = { type: "HMAC", minimumBits: bits, importParams: { name: "HMAC", hash: hash }, signParams: { name: "HMAC" } };
    algorithms["RS" + bits] = {
      type: "RSA",
      importParams: { name: "RSASSA-PKCS1-v1_5", hash: hash },
      signParams: { name: "RSASSA-PKCS1-v1_5" }
    };
    algorithms["PS" + bits] = {
      type: "RSA",
      importParams: { name: "RSA-PSS", hash: hash },
      signParams: { name: "RSA-PSS", saltLength: bits / 8 }
    };
    algorithms["ES" + bits] = {
      type: "EC",
      importParams: { name: "ECDSA", namedCurve: size[1] },
      signParams: { name: "ECDSA", hash: hash }
    };
  });

  // Ed25519 is the newer name for the same algorithm (RFC 9864).
  algorithms.Ed25519 = algorithms.EdDSA;

  function getAlgorithm(name) {
    if (!Object.hasOwn(algorithms, name)) {
      throw new Error("Unsupported algorithm: " + (name || "missing"));
    }
    return algorithms[name];
  }

  function base64UrlToBase64(value) {
    var base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    var padding = base64.length % 4;

    if (padding === 2) {
      base64 += "==";
    } else if (padding === 3) {
      base64 += "=";
    } else if (padding !== 0) {
      throw new Error("Invalid base64url length.");
    }

    return base64;
  }

  function bytesToBase64Url(bytes) {
    var binary = "";

    bytes.forEach(function (byte) {
      binary += String.fromCharCode(byte);
    });

    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function textToBase64Url(value) {
    return bytesToBase64Url(new TextEncoder().encode(value));
  }

  function base64UrlToBytes(value) {
    var binary = atob(base64UrlToBase64(value));
    var bytes = new Uint8Array(binary.length);

    for (var i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
  }

  function decodeJsonObject(value, label) {
    var result = ToolJson.parse(new TextDecoder("utf-8", { fatal: true }).decode(base64UrlToBytes(value)));

    if (!result.ok) {
      throw new Error(label + " is not valid JSON. " + result.error);
    }
    if (result.value.type !== "object") {
      throw new Error(label + " must be a JSON object.");
    }
    return { node: result.value, value: JSON.parse(ToolJson.minify(result.value)) };
  }

  function parseToken() {
    var token = tokenInput.value.trim().replace(/^(?:authorization:\s*)?bearer\s+/i, "");
    var parts = token.split(".");

    if (token === "") {
      return { ok: false, empty: true, error: "Paste a JWT to decode." };
    }
    if (parts.length === 5) {
      return { ok: false, error: "This looks like an encrypted token (JWE), which is not supported." };
    }
    if (parts.length !== 3) {
      return { ok: false, error: "JWT must contain header, payload, and signature parts." };
    }

    try {
      return {
        ok: true,
        parts: parts,
        header: decodeJsonObject(parts[0], "Header"),
        payload: decodeJsonObject(parts[1], "Payload")
      };
    } catch (error) {
      return { ok: false, error: "Decode error: " + error.message };
    }
  }

  function renderGeneratedToken(token) {
    var parts = token.split(".");

    lastGeneratedToken = token;
    generatedTokenOutput.innerHTML = token === "" ? "" : [
      '<span class="token-header">' + ToolKit.escapeHtml(parts[0]) + "</span>",
      '<span class="token-payload">' + ToolKit.escapeHtml(parts[1]) + "</span>",
      '<span class="token-signature">' + ToolKit.escapeHtml(parts[2]) + "</span>"
    ].join('<span class="token-dot">.</span>');
  }

  function setDetail(element, value) {
    if (value === undefined || value === null || value === "") {
      element.textContent = "-";
    } else if (Array.isArray(value)) {
      element.textContent = value.join(", ");
    } else {
      element.textContent = typeof value === "object" ? JSON.stringify(value) : String(value);
    }
  }

  function resetVerification() {
    verifyRun += 1;
    ToolKit.setStatus(verifyResult, "neutral", "Verification is optional.");
  }

  function renderDateClaim(value) {
    var date;

    if (value === undefined || value === null) {
      return "-";
    }
    if (typeof value !== "number") {
      return JSON.stringify(value) + " (not a number, so not a valid date claim)";
    }

    date = new Date(value * 1000);
    if (!ToolKit.isValidDate(date)) {
      return value + " (outside JavaScript Date range)";
    }
    return value + " / " + ToolKit.formatLocalDate(date) + " / " + date.toUTCString();
  }

  function getTimeStatus(payload) {
    var now = Math.floor(Date.now() / 1000);

    if (typeof payload.nbf === "number" && now < payload.nbf) {
      return "Not active yet.";
    }
    if (typeof payload.exp === "number" && now >= payload.exp) {
      return "Expired.";
    }
    if (typeof payload.exp === "number" || typeof payload.nbf === "number") {
      return "Currently active.";
    }
    return "No exp or nbf claim.";
  }

  function renderDecoded(header, payload) {
    lastHeader = header ? ToolJson.format(header.node) : "";
    lastPayload = payload ? ToolJson.format(payload.node) : "";
    headerOutput.innerHTML = header ? ToolJson.highlight(header.node) : "";
    payloadOutput.innerHTML = payload ? ToolJson.highlight(payload.node) : "";

    setDetail(algorithmResult, header && header.value.alg);
    setDetail(typeResult, header && header.value.typ);
    setDetail(subjectResult, payload && payload.value.sub);
    setDetail(issuerResult, payload && payload.value.iss);
    setDetail(audienceResult, payload && payload.value.aud);
    setDetail(issuedAtResult, payload && renderDateClaim(payload.value.iat));
    setDetail(notBeforeResult, payload && renderDateClaim(payload.value.nbf));
    setDetail(expiresResult, payload && renderDateClaim(payload.value.exp));
    setDetail(timeStatusResult, payload && getTimeStatus(payload.value));
  }

  function decodeToken() {
    var result = parseToken();

    decodedToken = result.ok ? result : null;
    resetVerification();
    renderDecoded(result.header || null, result.payload || null);
    ToolKit.setStatus(decodeResult, result.ok ? "ok" : result.empty ? "neutral" : "error", result.ok ? "JWT decoded." : result.error);
  }

  /* Keys */

  function pemToBytes(pem, label) {
    var match = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/.exec(pem);
    var found = match ? match[1] : "";

    if (!match) {
      throw new Error('Expected a PEM key ("BEGIN ' + label + '") or a JWK.');
    }
    if (found !== label) {
      if (label === "PUBLIC KEY" && /PRIVATE KEY$/.test(found)) {
        throw new Error("This is a private key. Paste the matching public key instead.");
      }
      if (label === "PRIVATE KEY" && found === "PUBLIC KEY") {
        throw new Error("This is a public key. Signing needs the private key.");
      }
      throw new Error('"BEGIN ' + found + '" is not supported. Convert the key to "BEGIN ' + label + '" first, for example with openssl.');
    }
    return base64UrlToBytes(match[2].replace(/\s+/g, ""));
  }

  // Returns the JWK in the text, or null when the text is not a JWK or JWK Set.
  function readJwk(text, algName, kid) {
    var keyTypes = { HMAC: "oct", RSA: "RSA", EC: "EC", Ed25519: "OKP" };
    var algorithm = getAlgorithm(algName);
    var parsed;
    var candidates;

    function matchesAlgorithm(jwk) {
      return Boolean(jwk) && jwk.kty === keyTypes[algorithm.type] &&
        (!jwk.alg || getAlgorithm(jwk.alg) === algorithm) &&
        (!algorithm.importParams.namedCurve || jwk.crv === algorithm.importParams.namedCurve);
    }

    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return null;
    }
    if (!parsed || (!parsed.kty && !Array.isArray(parsed.keys))) {
      return null;
    }

    if (!Array.isArray(parsed.keys)) {
      if (!matchesAlgorithm(parsed)) {
        throw new Error("This JWK is not a key for " + algName + ".");
      }
      return parsed;
    }

    candidates = parsed.keys.filter(function (jwk) {
      try {
        return matchesAlgorithm(jwk) && (kid === undefined || jwk.kid === kid);
      } catch (error) {
        return false;
      }
    });
    if (candidates.length === 0) {
      throw new Error("The JWK Set has no " + algName + " key" + (kid === undefined ? "." : ' with kid "' + kid + '".'));
    }
    if (candidates.length > 1) {
      throw new Error("The JWK Set has several " + algName + " keys that match. Paste the one to use.");
    }
    return candidates[0];
  }

  function toPublicJwk(jwk) {
    return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, n: jwk.n, e: jwk.e };
  }

  function importHmacKey(text, jwk, algName, usage) {
    var bytes = jwk ? base64UrlToBytes(jwk.k || "") : new TextEncoder().encode(text);
    var algorithm = getAlgorithm(algName);

    if (!jwk && /-----BEGIN [A-Z0-9 ]+-----/.test(text)) {
      throw new Error("This is a PEM key, but " + algName + " uses a shared secret.");
    }
    if (usage === "sign" && bytes.length * 8 < algorithm.minimumBits) {
      throw new Error(algName + " requires an HMAC secret of at least " + algorithm.minimumBits + " bits. Current secret is " + bytes.length * 8 + " bits.");
    }
    return crypto.subtle.importKey("raw", bytes, algorithm.importParams, false, [usage]);
  }

  async function importKey(text, algName, usage, kid) {
    var algorithm = getAlgorithm(algName);
    var jwk = readJwk(text, algName, kid);
    var isPublic = usage === "verify";
    var keyData;

    if (algorithm.type === "HMAC") {
      return importHmacKey(text, jwk, algName, usage);
    }
    if (jwk) {
      if (!isPublic && !jwk.d) {
        throw new Error("This is a public JWK. Signing needs the private key.");
      }
      keyData = isPublic ? toPublicJwk(jwk) : Object.assign(toPublicJwk(jwk), { d: jwk.d, p: jwk.p, q: jwk.q, dp: jwk.dp, dq: jwk.dq, qi: jwk.qi });
    } else {
      keyData = pemToBytes(text, isPublic ? "PUBLIC KEY" : "PRIVATE KEY");
    }

    try {
      // Private keys are extractable only so that exportPublicPem can work.
      return await crypto.subtle.importKey(jwk ? "jwk" : isPublic ? "spki" : "pkcs8", keyData, algorithm.importParams, !isPublic, [usage]);
    } catch (error) {
      if (error.name === "NotSupportedError") {
        throw new Error("This browser does not support " + algName + ".");
      }
      throw new Error("The key could not be read as " + (isPublic ? "a public" : "a private") + " key for " + algName + ".");
    }
  }

  async function exportPublicPem(privateKey, algName) {
    var jwk = toPublicJwk(await crypto.subtle.exportKey("jwk", privateKey));
    var publicKey = await crypto.subtle.importKey("jwk", jwk, getAlgorithm(algName).importParams, true, ["verify"]);
    var spki = new Uint8Array(await crypto.subtle.exportKey("spki", publicKey));
    var base64 = btoa(String.fromCharCode.apply(null, spki));

    return "-----BEGIN PUBLIC KEY-----\n" + base64.match(/.{1,64}/g).join("\n") + "\n-----END PUBLIC KEY-----";
  }

  /* Verify */

  async function checkSignature(token, keyText) {
    var algName = token.header.value.alg;
    var algorithm = getAlgorithm(algName);
    var key = await importKey(keyText, algName, "verify", token.header.value.kid);

    return crypto.subtle.verify(
      algorithm.signParams,
      key,
      base64UrlToBytes(token.parts[2]),
      new TextEncoder().encode(token.parts[0] + "." + token.parts[1])
    );
  }

  async function verifySignature() {
    var run;
    var state;
    var message;

    resetVerification();
    run = verifyRun;

    if (!decodedToken) {
      ToolKit.setStatus(verifyResult, "warning", "Paste a valid JWT first.");
      return;
    }
    if (decodedToken.header.value.alg === "none") {
      ToolKit.setStatus(verifyResult, "warning", "Token uses alg none; there is no signature to verify.");
      return;
    }
    if (keyInput.value.trim() === "") {
      ToolKit.setStatus(verifyResult, "warning", "Enter a secret, PEM public key or JWK.");
      return;
    }
    if (!crypto.subtle) {
      ToolKit.setStatus(verifyResult, "error", "Web Crypto is not available in this browser context.");
      return;
    }

    ToolKit.setStatus(verifyResult, "neutral", "Verifying signature...");
    try {
      state = await checkSignature(decodedToken, keyInput.value) ? "ok" : "error";
      message = state === "ok" ? "Signature is valid." : "Signature is invalid.";
    } catch (error) {
      state = "error";
      message = "Verification error: " + error.message;
    }

    if (run === verifyRun) {
      ToolKit.setStatus(verifyResult, state, message);
    }
  }

  /* Encode */

  function parseObjectInput(input, label) {
    var result = ToolJson.parse(input.value);

    if (!result.ok) {
      throw new Error(label + " JSON is invalid: " + result.error);
    }
    if (result.value.type !== "object") {
      throw new Error(label + " must be a JSON object.");
    }
    return result.value;
  }

  // Sets alg to the selected algorithm, and typ when it is missing.
  function applyAlgorithm(header) {
    var algEntry = { key: "alg", value: { type: "string", value: encodeAlgorithm.value } };
    var position = header.entries.findIndex(function (entry) {
      return entry.key === "alg";
    });

    header.entries = header.entries.filter(function (entry) {
      return entry.key !== "alg";
    });
    header.entries.splice(Math.max(position, 0), 0, algEntry);

    if (!header.entries.some(function (entry) { return entry.key === "typ"; })) {
      header.entries.push({ key: "typ", value: { type: "string", value: "JWT" } });
    }
    return header;
  }

  function showNewToken(token, verificationKey) {
    renderGeneratedToken(token);
    tokenInput.value = token;
    keyInput.value = verificationKey;
    decodeToken();
  }

  async function encodeToken() {
    var algName = encodeAlgorithm.value;
    var keyText = encodeSecret.value;
    var run;
    var header;
    var payload;
    var signingInput;
    var key;
    var signature;
    var verificationKey;

    encodeRun += 1;
    run = encodeRun;
    renderGeneratedToken("");

    try {
      header = applyAlgorithm(parseObjectInput(encodeHeaderInput, "Header"));
      payload = parseObjectInput(encodePayloadInput, "Payload");
      encodeHeaderInput.value = ToolJson.format(header);
      signingInput = textToBase64Url(ToolJson.minify(header)) + "." + textToBase64Url(ToolJson.minify(payload));

      if (algName === "none") {
        showNewToken(signingInput + ".", "");
        ToolKit.setStatus(encodeResult, "warning", "Unsigned token encoded with alg none.");
        return;
      }
      if (keyText.trim() === "") {
        ToolKit.setStatus(encodeResult, "warning", "Enter a secret, PEM PKCS#8 private key or private JWK before signing.");
        return;
      }
      if (!crypto.subtle) {
        throw new Error("Web Crypto is not available in this browser context.");
      }

      ToolKit.setStatus(encodeResult, "neutral", "Signing token...");
      key = await importKey(keyText, algName, "sign");
      signature = await crypto.subtle.sign(getAlgorithm(algName).signParams, key, new TextEncoder().encode(signingInput));
      // The private key must never reach the verification field.
      verificationKey = getAlgorithm(algName).type === "HMAC" ? keyText : await exportPublicPem(key, algName);

      if (run === encodeRun) {
        showNewToken(signingInput + "." + bytesToBase64Url(new Uint8Array(signature)), verificationKey);
        ToolKit.setStatus(encodeResult, "ok", "Token encoded and signed. It is also loaded in the Decode tab.");
      }
    } catch (error) {
      if (run === encodeRun) {
        ToolKit.setStatus(encodeResult, "error", "Encode error: " + error.message);
      }
    }
  }

  // A token on screen must always match the inputs next to it.
  function discardGeneratedToken() {
    encodeRun += 1;
    renderGeneratedToken("");
    ToolKit.setStatus(encodeResult, "neutral", "Inputs changed. Encode to create a new token.");
  }

  function changeAlgorithm() {
    discardGeneratedToken();
    try {
      encodeHeaderInput.value = ToolJson.format(applyAlgorithm(parseObjectInput(encodeHeaderInput, "Header")));
    } catch (error) {
      ToolKit.setStatus(encodeResult, "error", error.message);
    }
  }

  function clearDecoder() {
    tokenInput.value = "";
    keyInput.value = "";
    decodeToken();
  }

  function showMode(mode) {
    var isEncode = mode === "encode";

    decodeView.hidden = isEncode;
    encodeView.hidden = !isEncode;
    [[decodeModeBtn, !isEncode], [encodeModeBtn, isEncode]].forEach(function (tab) {
      tab[0].setAttribute("aria-selected", String(tab[1]));
      tab[0].setAttribute("tabindex", tab[1] ? "0" : "-1");
    });
  }

  decodeModeBtn.addEventListener("click", function () {
    showMode("decode");
  });
  encodeModeBtn.addEventListener("click", function () {
    showMode("encode");
  });
  [[decodeModeBtn, encodeModeBtn, "encode"], [encodeModeBtn, decodeModeBtn, "decode"]].forEach(function (tab) {
    tab[0].addEventListener("keydown", function (event) {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        showMode(tab[2]);
        tab[1].focus();
      }
    });
  });
  ToolKit.$("verifyBtn").addEventListener("click", verifySignature);
  ToolKit.$("encodeBtn").addEventListener("click", encodeToken);
  ToolKit.$("clearBtn").addEventListener("click", clearDecoder);
  ToolKit.$("copyTokenBtn").addEventListener("click", function (event) {
    ToolKit.copyText(tokenInput.value, event.currentTarget, tokenInput);
  });
  ToolKit.$("copyHeaderBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastHeader, event.currentTarget, headerOutput);
  });
  ToolKit.$("copyPayloadBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastPayload, event.currentTarget, payloadOutput);
  });
  ToolKit.$("copyGeneratedTokenBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastGeneratedToken, event.currentTarget, generatedTokenOutput);
  });
  encodeAlgorithm.addEventListener("change", changeAlgorithm);
  [encodeHeaderInput, encodePayloadInput, encodeSecret].forEach(function (input) {
    input.addEventListener("input", discardGeneratedToken);
  });
  tokenInput.addEventListener("input", decodeToken);
  keyInput.addEventListener("input", resetVerification);

  decodeToken();
  ToolKit.setStatus(encodeResult, "neutral", "Edit the header and payload, then encode.");
}());
