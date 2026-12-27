(function () {
  "use strict";

  // Longest-common-subsequence table size limit for arrays; past it, items are
  // compared by position.
  var maxAlignCells = 1000000;

  var leftInput = ToolKit.$("leftInput");
  var rightInput = ToolKit.$("rightInput");
  var leftStatus = ToolKit.$("leftStatus");
  var rightStatus = ToolKit.$("rightStatus");
  var leftOutput = ToolKit.$("leftOutput");
  var rightOutput = ToolKit.$("rightOutput");
  var summary = ToolKit.$("summary");
  var changesList = ToolKit.$("changesList");

  var lastRendered = {
    left: "",
    right: "",
    changes: ""
  };

  // Last value wins for duplicate keys, as in JSON.parse.
  function entriesByKey(node) {
    return new Map(node.entries.map(function (entry) {
      return [entry.key, entry.value];
    }));
  }

  function compareDocuments(leftRoot, rightRoot) {
    var changes = [];
    var marks = new Map();
    var signatures = new Map();

    // Equal values have equal signatures, whatever their key order or number style.
    function signature(node) {
      var result = signatures.get(node);
      var values;

      if (result !== undefined) {
        return result;
      }

      if (node.type === "object") {
        values = entriesByKey(node);
        result = "{" + Array.from(values.keys()).sort().map(function (key) {
          return JSON.stringify(key) + ":" + signature(values.get(key));
        }).join(",") + "}";
      } else if (node.type === "array") {
        result = "[" + node.items.map(signature).join(",") + "]";
      } else {
        result = node.type === "number" ? ToolJson.canonicalNumber(node.raw) : JSON.stringify(node.value);
      }

      signatures.set(node, result);
      return result;
    }

    function markTree(node, state) {
      marks.set(node, state);
      (node.items || []).forEach(function (item) {
        markTree(item, state);
      });
      (node.entries || []).forEach(function (entry) {
        markTree(entry.value, state);
      });
    }

    function add(node, path) {
      changes.push({ type: "added", path: path, after: node });
      markTree(node, "added");
    }

    function remove(node, path) {
      changes.push({ type: "removed", path: path, before: node });
      markTree(node, "removed");
    }

    function compareNodes(left, right, leftPath, rightPath) {
      if (signature(left) === signature(right)) {
        return;
      }

      if (left.type === right.type && (left.type === "object" || left.type === "array")) {
        marks.set(left, "contains");
        marks.set(right, "contains");
        if (left.type === "object") {
          compareObjects(left, right, leftPath, rightPath);
        } else {
          compareArrays(left.items, right.items, leftPath, rightPath);
        }
        return;
      }

      changes.push({ type: "changed", path: leftPath, newPath: rightPath, before: left, after: right });
      markTree(left, "changed");
      markTree(right, "changed");
    }

    function compareObjects(left, right, leftPath, rightPath) {
      var leftValues = entriesByKey(left);
      var rightValues = entriesByKey(right);
      var keys = new Set(Array.from(leftValues.keys()).concat(Array.from(rightValues.keys())));

      Array.from(keys).sort().forEach(function (key) {
        if (!leftValues.has(key)) {
          add(rightValues.get(key), ToolJson.appendPath(rightPath, key));
        } else if (!rightValues.has(key)) {
          remove(leftValues.get(key), ToolJson.appendPath(leftPath, key));
        } else {
          compareNodes(
            leftValues.get(key),
            rightValues.get(key),
            ToolJson.appendPath(leftPath, key),
            ToolJson.appendPath(rightPath, key)
          );
        }
      });
    }

    // Items between two matches are paired up in order; leftovers were added or removed.
    function compareArrays(left, right, leftPath, rightPath) {
      var leftStart = 0;
      var rightStart = 0;

      function closeGap(leftEnd, rightEnd) {
        while (leftStart < leftEnd || rightStart < rightEnd) {
          if (leftStart >= leftEnd) {
            add(right[rightStart], ToolJson.appendPath(rightPath, rightStart));
          } else if (rightStart >= rightEnd) {
            remove(left[leftStart], ToolJson.appendPath(leftPath, leftStart));
          } else {
            compareNodes(
              left[leftStart],
              right[rightStart],
              ToolJson.appendPath(leftPath, leftStart),
              ToolJson.appendPath(rightPath, rightStart)
            );
          }
          leftStart = Math.min(leftStart + 1, leftEnd);
          rightStart = Math.min(rightStart + 1, rightEnd);
        }
      }

      matchItems(left.map(signature), right.map(signature)).forEach(function (match) {
        closeGap(match[0], match[1]);
        leftStart = match[0] + 1;
        rightStart = match[1] + 1;
      });
      closeGap(left.length, right.length);
    }

    compareNodes(leftRoot, rightRoot, "$", "$");
    return { changes: changes, marks: marks };
  }

  // Index pairs of a longest common subsequence.
  function matchItems(left, right) {
    var matches = [];
    var tail = [];
    var start = 0;
    var leftEnd = left.length;
    var rightEnd = right.length;
    var width;
    var table;
    var i;
    var j;

    while (start < leftEnd && start < rightEnd && left[start] === right[start]) {
      matches.push([start, start]);
      start += 1;
    }
    while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
      leftEnd -= 1;
      rightEnd -= 1;
      tail.unshift([leftEnd, rightEnd]);
    }

    if ((leftEnd - start) * (rightEnd - start) <= maxAlignCells) {
      width = rightEnd - start + 1;
      table = new Uint32Array((leftEnd - start + 1) * width);

      for (i = leftEnd - 1; i >= start; i -= 1) {
        for (j = rightEnd - 1; j >= start; j -= 1) {
          table[(i - start) * width + j - start] = left[i] === right[j]
            ? table[(i - start + 1) * width + j - start + 1] + 1
            : Math.max(table[(i - start + 1) * width + j - start], table[(i - start) * width + j - start + 1]);
        }
      }

      i = start;
      j = start;
      while (i < leftEnd && j < rightEnd) {
        if (left[i] === right[j]) {
          matches.push([i, j]);
          i += 1;
          j += 1;
        } else if (table[(i - start + 1) * width + j - start] >= table[(i - start) * width + j - start + 1]) {
          i += 1;
        } else {
          j += 1;
        }
      }
    }

    return matches.concat(tail);
  }

  function renderJson(root, marks) {
    return ToolJson.toLines(root).map(function (line) {
      return '<span class="json-line ' + (marks.get(line.node) || "") + '">' + line.html + "</span>";
    }).join("");
  }

  function formatChange(change) {
    if (change.type === "added") {
      return change.path + " added: " + ToolJson.minify(change.after);
    }
    if (change.type === "removed") {
      return change.path + " removed: " + ToolJson.minify(change.before);
    }
    return [
      change.path,
      change.newPath === change.path ? "" : " (now " + change.newPath + ")",
      " changed: ",
      ToolJson.minify(change.before),
      " -> ",
      ToolJson.minify(change.after)
    ].join("");
  }

  function countByType(changes, type) {
    return changes.filter(function (change) {
      return change.type === type;
    }).length;
  }

  function updateParseStatus(element, result, label) {
    if (!result.ok) {
      ToolKit.setStatus(element, result.empty ? "neutral" : "error", label + (result.empty ? " is empty." : " is invalid: " + result.error));
    } else if (result.duplicates.length > 0) {
      ToolKit.setStatus(element, "warning", label + " has duplicate keys; the last value is compared: " + result.duplicates.join(", "));
    } else {
      ToolKit.setStatus(element, "ok", label + " is valid.");
    }
  }

  function render() {
    var left = ToolJson.parse(leftInput.value);
    var right = ToolJson.parse(rightInput.value);
    var result;
    var changes;

    leftOutput.innerHTML = "";
    rightOutput.innerHTML = "";
    changesList.innerHTML = "";
    lastRendered.left = "";
    lastRendered.right = "";
    lastRendered.changes = "";

    updateParseStatus(leftStatus, left, "JSON 1");
    updateParseStatus(rightStatus, right, "JSON 2");

    if (!left.ok || !right.ok) {
      if (left.empty && right.empty) {
        ToolKit.setStatus(summary, "neutral", "Paste JSON into both panels to compare.");
      } else {
        ToolKit.setStatus(summary, "error", "Fix invalid or missing JSON before comparing.");
      }
      return;
    }

    result = compareDocuments(left.value, right.value);
    changes = result.changes;

    lastRendered.left = ToolJson.format(left.value);
    lastRendered.right = ToolJson.format(right.value);
    lastRendered.changes = changes.map(formatChange).join("\n");
    leftOutput.innerHTML = renderJson(left.value, result.marks);
    rightOutput.innerHTML = renderJson(right.value, result.marks);
    changesList.innerHTML = changes.map(function (change) {
      return '<li><span class="badge ' + change.type + '">' + change.type + '</span><span class="change-path">' +
        ToolKit.escapeHtml(formatChange(change)) + "</span></li>";
    }).join("");

    if (changes.length === 0) {
      ToolKit.setStatus(summary, "ok", "Equal: both JSON documents have the same structure and values.");
      return;
    }

    ToolKit.setStatus(
      summary,
      "changed",
      "Different: " + changes.length + " change" + (changes.length === 1 ? "" : "s") + ". " +
        countByType(changes, "added") + " added, " +
        countByType(changes, "removed") + " removed, " +
        countByType(changes, "changed") + " changed."
    );
  }

  ToolKit.$("compareBtn").addEventListener("click", render);
  ToolKit.$("swapBtn").addEventListener("click", function () {
    var leftValue = leftInput.value;

    leftInput.value = rightInput.value;
    rightInput.value = leftValue;
    render();
  });
  ToolKit.$("clearLeftBtn").addEventListener("click", function () {
    leftInput.value = "";
    render();
  });
  ToolKit.$("clearRightBtn").addEventListener("click", function () {
    rightInput.value = "";
    render();
  });
  ToolKit.$("copyLeftBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastRendered.left, event.currentTarget, leftOutput);
  });
  ToolKit.$("copyRightBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastRendered.right, event.currentTarget, rightOutput);
  });
  ToolKit.$("copyChangesBtn").addEventListener("click", function (event) {
    ToolKit.copyText(lastRendered.changes, event.currentTarget, changesList);
  });
  leftInput.addEventListener("input", render);
  rightInput.addEventListener("input", render);

  render();
}());
