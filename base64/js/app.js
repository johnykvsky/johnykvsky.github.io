(function () {
  "use strict";

  var maxFileBytes = 20 * 1024 * 1024;
  var emptyMessage = "Edit either panel to encode or decode.";
  var encodedInput = ToolKit.$("encodedInput");
  var decodedInput = ToolKit.$("decodedInput");
  var fileInput = ToolKit.$("fileInput");
  var urlSafeInput = ToolKit.$("urlSafeInput");
  var downloadBtn = ToolKit.$("downloadBtn");
  var status = ToolKit.$("status");
  var currentBytes = null;
  var currentName = "";
  var fileTypes = [
    ["png", [0x89, 0x50, 0x4e, 0x47]],
    ["jpg", [0xff, 0xd8, 0xff]],
    ["gif", [0x47, 0x49, 0x46, 0x38]],
    ["pdf", [0x25, 0x50, 0x44, 0x46]],
    ["zip", [0x50, 0x4b, 0x03, 0x04]],
    ["gz", [0x1f, 0x8b]]
  ];

  function encodeBytes(bytes) {
    var binary = "";
    var encoded;

    for (var i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }

    encoded = btoa(binary);
    return urlSafeInput.checked ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : encoded;
  }

  // Accepts standard and URL-safe Base64, with or without padding, and data: URLs.
  function decodeToBytes(value) {
    var base64 = value
      .replace(/^\s*data:[^,]*;base64,/i, "")
      .replace(/\s+/g, "")
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .replace(/=+$/, "");
    var binary;
    var bytes;

    if (/[^A-Za-z0-9+/]/.test(base64)) {
      throw new Error("the input contains characters that are not Base64.");
    }
    if (base64.length % 4 === 1) {
      throw new Error("the input is incomplete.");
    }

    binary = atob(base64);
    bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function bytesToText(bytes) {
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch (error) {
      return null;
    }
  }

  function setBytes(bytes, name) {
    currentBytes = bytes;
    currentName = name || "";
    downloadBtn.disabled = !bytes || bytes.length === 0;
  }

  function formatSize(length) {
    return length.toLocaleString("en") + " byte" + (length === 1 ? "" : "s");
  }

  // Shows the bytes as text when they are text. Returns whether they were.
  function showDecoded(bytes) {
    var text = bytesToText(bytes);

    decodedInput.value = text === null ? "" : text;
    decodedInput.placeholder = text === null ? "Binary data, " + formatSize(bytes.length) + ". Use Download to save it." : "";
    return text !== null;
  }

  function reset(message, state) {
    setBytes(null);
    decodedInput.value = "";
    decodedInput.placeholder = "";
    ToolKit.setStatus(status, state || "neutral", message || emptyMessage);
  }

  function decodeFromEncoded() {
    var bytes;

    if (encodedInput.value.trim() === "") {
      reset();
      return;
    }

    try {
      bytes = decodeToBytes(encodedInput.value);
    } catch (error) {
      reset("Decode error: " + error.message, "error");
      return;
    }

    setBytes(bytes);
    if (showDecoded(bytes)) {
      ToolKit.setStatus(status, "ok", "Base64 decoded.");
    } else {
      ToolKit.setStatus(status, "warning", "Decoded " + formatSize(bytes.length) + " of binary data. Use Download to save it.");
    }
  }

  function encodeFromDecoded() {
    if (decodedInput.value === "") {
      encodedInput.value = "";
      reset();
      return;
    }

    decodedInput.placeholder = "";
    setBytes(new TextEncoder().encode(decodedInput.value));
    encodedInput.value = encodeBytes(currentBytes);
    ToolKit.setStatus(status, "ok", "Text encoded.");
  }

  function encodeFile(file) {
    if (file.size > maxFileBytes) {
      ToolKit.setStatus(status, "error", "That file is too large. The limit is 20 MB.");
      return Promise.resolve();
    }

    return file.arrayBuffer().then(function (buffer) {
      setBytes(new Uint8Array(buffer), file.name);
      encodedInput.value = encodeBytes(currentBytes);
      showDecoded(currentBytes);
      ToolKit.setStatus(status, "ok", "Encoded " + file.name + ", " + formatSize(currentBytes.length) + ".");
    }).catch(function () {
      ToolKit.setStatus(status, "error", "The file could not be read.");
    });
  }

  function downloadName() {
    var type = fileTypes.find(function (candidate) {
      return candidate[1].every(function (byte, index) {
        return currentBytes[index] === byte;
      });
    });

    if (currentName) {
      return currentName;
    }
    if (type) {
      return "decoded." + type[0];
    }
    return bytesToText(currentBytes) === null ? "decoded.bin" : "decoded.txt";
  }

  function download() {
    var link = document.createElement("a");
    var url = URL.createObjectURL(new Blob([currentBytes], { type: "application/octet-stream" }));

    link.href = url;
    link.download = downloadName();
    link.click();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 10000);
  }

  ToolKit.$("openFileBtn").addEventListener("click", function () {
    fileInput.click();
  });
  fileInput.addEventListener("change", function () {
    if (fileInput.files[0]) {
      encodeFile(fileInput.files[0]);
    }
    fileInput.value = "";
  });
  urlSafeInput.addEventListener("change", function () {
    if (currentBytes) {
      encodedInput.value = encodeBytes(currentBytes);
    }
  });
  downloadBtn.addEventListener("click", download);
  ToolKit.$("copyEncodedBtn").addEventListener("click", function (event) {
    ToolKit.copyText(encodedInput.value, event.currentTarget, encodedInput);
  });
  ToolKit.$("copyDecodedBtn").addEventListener("click", function (event) {
    ToolKit.copyText(decodedInput.value, event.currentTarget, decodedInput);
  });
  ToolKit.$("clearBtn").addEventListener("click", function () {
    encodedInput.value = "";
    reset();
  });
  encodedInput.addEventListener("input", decodeFromEncoded);
  decodedInput.addEventListener("input", encodeFromDecoded);

  decodeFromEncoded();
}());
