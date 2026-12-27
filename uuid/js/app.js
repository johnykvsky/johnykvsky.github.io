(function () {
  "use strict";

  var uuidResult = ToolKit.$("uuidResult");
  var uuidInput = ToolKit.$("uuidInput");
  var countInput = ToolKit.$("countInput");
  var status = ToolKit.$("status");
  var validationResult = ToolKit.$("validationResult");
  var versionResult = ToolKit.$("versionResult");
  var variantResult = ToolKit.$("variantResult");
  var timestampSourceResult = ToolKit.$("timestampSourceResult");
  var localTimeResult = ToolKit.$("localTimeResult");
  var utcTimeResult = ToolKit.$("utcTimeResult");
  var unixSecondsResult = ToolKit.$("unixSecondsResult");
  var unixMillisecondsResult = ToolKit.$("unixMillisecondsResult");
  var maxCount = 1000;
  var lastV7 = { ms: 0, counter: 0 };
  var gregorianUnixOffset = 122192928000000000n;

  function makeUuidV4() {
    var bytes = window.crypto.getRandomValues(new Uint8Array(16));

    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return formatUuidBytes(bytes);
  }

  // The 12 bits after the version hold a counter, so values made in the same
  // millisecond still sort in the order they were made (RFC 9562, section 6.2).
  function makeUuidV7() {
    var bytes = window.crypto.getRandomValues(new Uint8Array(16));
    var now = Date.now();

    if (now > lastV7.ms) {
      lastV7.ms = now;
      lastV7.counter = ((bytes[6] & 0x07) << 8) | bytes[7];
    } else {
      lastV7.counter += 1;
      if (lastV7.counter > 0xfff) {
        lastV7.ms += 1;
        lastV7.counter = 0;
      }
    }

    for (var i = 0; i < 6; i += 1) {
      bytes[i] = Math.floor(lastV7.ms / Math.pow(256, 5 - i)) % 256;
    }
    bytes[6] = 0x70 | (lastV7.counter >> 8);
    bytes[7] = lastV7.counter & 0xff;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return formatUuidBytes(bytes);
  }

  function formatUuidBytes(bytes) {
    return Array.from(bytes, function (byte) {
      return byte.toString(16).padStart(2, "0");
    }).join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  }

  // Also accepts {braces} and the urn:uuid: prefix.
  function normalizeUuid(value) {
    var bare = value.trim().toLowerCase().replace(/^urn:uuid:/, "").replace(/^\{(.*)\}$/, "$1");

    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(bare) ? bare : null;
  }

  function setDetail(element, value) {
    element.textContent = value;
  }

  function resetDetails() {
    [
      versionResult,
      variantResult,
      timestampSourceResult,
      localTimeResult,
      utcTimeResult,
      unixSecondsResult,
      unixMillisecondsResult
    ].forEach(function (element) {
      setDetail(element, "-");
    });
  }

  function getVariant(value) {
    var variantNibble = parseInt(value.split("-")[3].charAt(0), 16);

    if (variantNibble < 8) {
      return "NCS compatibility";
    }
    if (variantNibble < 12) {
      return "RFC 9562 (formerly RFC 4122)";
    }
    if (variantNibble < 14) {
      return "Microsoft compatibility";
    }
    return "Reserved for future use";
  }

  function getUnixMillisecondsFromUuid(value, version) {
    var groups = value.split("-");
    var timestamp100ns;

    if (version === "1") {
      timestamp100ns = BigInt("0x" + groups[2].slice(1) + groups[1] + groups[0]);
      return (timestamp100ns - gregorianUnixOffset) / 10000n;
    }

    if (version === "6") {
      timestamp100ns = BigInt("0x" + groups[0] + groups[1] + groups[2].slice(1));
      return (timestamp100ns - gregorianUnixOffset) / 10000n;
    }

    if (version === "7") {
      return BigInt("0x" + groups[0] + groups[1]);
    }

    return null;
  }

  function renderDateDetails(milliseconds, source) {
    var date = new Date(Number(milliseconds));

    setDetail(timestampSourceResult, source);

    if (!ToolKit.isValidDate(date)) {
      setDetail(localTimeResult, "Outside JavaScript Date range");
      setDetail(utcTimeResult, "Outside JavaScript Date range");
      setDetail(unixSecondsResult, "-");
      setDetail(unixMillisecondsResult, milliseconds.toString());
      return;
    }

    setDetail(localTimeResult, ToolKit.formatLocalDate(date));
    setDetail(utcTimeResult, date.toUTCString());
    setDetail(unixSecondsResult, (milliseconds / 1000n).toString());
    setDetail(unixMillisecondsResult, milliseconds.toString());
  }

  function renderUuidDetails(value) {
    var version = value.charAt(14);
    var milliseconds;

    resetDetails();
    setDetail(versionResult, "Version " + version);
    setDetail(variantResult, getVariant(value));

    milliseconds = getUnixMillisecondsFromUuid(value, version);

    if (milliseconds === null) {
      setDetail(timestampSourceResult, "No timestamp encoded in UUID version " + version + ".");
      return;
    }

    if (version === "1") {
      renderDateDetails(milliseconds, "UUID v1 Gregorian timestamp.");
    } else if (version === "6") {
      renderDateDetails(milliseconds, "UUID v6 reordered Gregorian timestamp.");
    } else {
      renderDateDetails(milliseconds, "UUID v7 Unix millisecond timestamp.");
    }
  }

  function showUuid(value) {
    if (/^[0-]+$/.test(value) || /^[f-]+$/.test(value)) {
      resetDetails();
      setDetail(versionResult, value.charAt(0) === "0" ? "Nil UUID" : "Max UUID");
      setDetail(timestampSourceResult, "Special value with no version or timestamp.");
      ToolKit.setStatus(validationResult, "ok", value.charAt(0) === "0" ? "Valid nil UUID." : "Valid max UUID.");
    } else if (!/[89ab]/.test(value.charAt(19)) || !/[1-8]/.test(value.charAt(14))) {
      resetDetails();
      setDetail(variantResult, getVariant(value));
      ToolKit.setStatus(validationResult, "warning", "The format is right, but this is not a standard UUID version 1-8.");
    } else {
      renderUuidDetails(value);
      ToolKit.setStatus(validationResult, "ok", "Valid UUID v" + value.charAt(14) + ".");
    }
  }

  function readCount() {
    var count = Math.min(maxCount, Math.max(1, Math.floor(Number(countInput.value)) || 1));

    countInput.value = String(count);
    return count;
  }

  function generate(makeUuid, version) {
    var count = readCount();
    var uuids;

    if (!window.crypto || typeof window.crypto.getRandomValues !== "function") {
      ToolKit.setStatus(status, "error", "Secure crypto is not available in this browser context.");
      return;
    }

    uuids = Array.from({ length: count }, makeUuid);
    uuidResult.textContent = uuids.join("\n");
    uuidInput.value = uuids[0];
    showUuid(uuids[0]);
    ToolKit.setStatus(status, "ok", count === 1 ? "UUID " + version + " generated." : count + " UUID " + version + " values generated.");
  }

  function generateUuid() {
    generate(makeUuidV4, "v4");
  }

  function validateUuid() {
    var value = normalizeUuid(uuidInput.value);

    if (value) {
      showUuid(value);
      return;
    }

    resetDetails();
    if (uuidInput.value.trim() === "") {
      ToolKit.setStatus(validationResult, "neutral", "Paste a UUID to validate.");
    } else {
      ToolKit.setStatus(validationResult, "error", "Not a valid UUID.");
    }
  }

  ToolKit.$("generateBtn").addEventListener("click", generateUuid);
  ToolKit.$("generateV7Btn").addEventListener("click", function () {
    generate(makeUuidV7, "v7");
  });
  ToolKit.$("copyGeneratedBtn").addEventListener("click", function (event) {
    ToolKit.copyText(uuidResult.textContent, event.currentTarget, uuidResult);
  });
  uuidInput.addEventListener("input", validateUuid);

  generateUuid();
}());
