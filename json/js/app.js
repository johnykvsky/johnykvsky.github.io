(function () {
  "use strict";

  var sourceInput = ToolKit.$("sourceInput");
  var formattedOutput = ToolKit.$("formattedOutput");
  var status = ToolKit.$("status");
  var lastOutput = "";

  function describeDuplicates(paths) {
    var shown = paths.slice(0, 3).join(", ");

    return "Valid JSON, but with duplicate keys: " + shown + (paths.length > 3 ? " and " + (paths.length - 3) + " more" : "") + ".";
  }

  function render() {
    var result = ToolJson.parse(sourceInput.value);

    if (!result.ok) {
      lastOutput = "";
      formattedOutput.textContent = "";
      if (result.empty) {
        ToolKit.setStatus(status, "neutral", "Paste JSON to validate and format.");
      } else {
        ToolKit.setStatus(status, "error", "Invalid JSON: " + result.error);
      }
      return result;
    }

    lastOutput = ToolJson.format(result.value);
    formattedOutput.innerHTML = ToolJson.highlight(result.value);
    if (result.duplicates.length > 0) {
      ToolKit.setStatus(status, "warning", describeDuplicates(result.duplicates));
    } else {
      ToolKit.setStatus(status, "ok", "JSON is valid.");
    }
    return result;
  }

  function rewriteInput(write) {
    var result = render();

    if (result.ok) {
      sourceInput.value = write(result.value);
    }
  }

  // Removes characters you cannot see and rarely mean to have. Other Unicode
  // text is kept, including the joiners that emoji and some scripts need.
  function cleanText(text) {
    var output = "";
    var removed = 0;
    var inString = false;
    var char;

    for (var i = 0; i < text.length; i += 1) {
      char = text[i];

      if (inString && char === "\\") {
        output += char + (text[i + 1] || "");
        i += 1;
      } else if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u2060\ufeff]/.test(char)) {
        removed += 1;
      } else if (inString && char === "\t") {
        output += "\\t";
        removed += 1;
      } else if (!inString && /[\u200c-\u200f\u2028\u2029]/.test(char)) {
        removed += 1;
      } else if (!inString && /[\u00a0\u2000-\u200a\u202f\u205f\u3000]/.test(char)) {
        output += " ";
        removed += 1;
      } else {
        if (char === '"') {
          inString = !inString;
        }
        output += char;
      }
    }

    return { text: output, removed: removed };
  }

  function cleanInput() {
    var cleaned = cleanText(sourceInput.value);
    var message = cleaned.removed === 0
      ? "Nothing to clean."
      : "Cleaned " + cleaned.removed + " character" + (cleaned.removed === 1 ? "" : "s") + ".";

    sourceInput.value = cleaned.text;
    if (!render().empty) {
      status.textContent = message + " " + status.textContent;
    }
  }

  ToolKit.$("formatBtn").addEventListener("click", function () {
    rewriteInput(ToolJson.format);
  });
  ToolKit.$("minifyBtn").addEventListener("click", function () {
    rewriteInput(ToolJson.minify);
  });
  ToolKit.$("cleanBtn").addEventListener("click", cleanInput);
  ToolKit.$("wrapBtn").addEventListener("click", function (event) {
    var isWrapped = formattedOutput.classList.toggle("wordwrap");

    event.currentTarget.setAttribute("aria-pressed", String(isWrapped));
  });
  ToolKit.$("copyOutputBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastOutput, event.currentTarget, formattedOutput);
  });
  ToolKit.$("clearInputBtn").addEventListener("click", function () {
    sourceInput.value = "";
    render();
  });
  sourceInput.addEventListener("input", render);

  render();
}());
