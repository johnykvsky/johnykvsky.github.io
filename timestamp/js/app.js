(function () {
  "use strict";

  var maxDateMs = 8640000000000000;
  var firstSafeMs = Date.UTC(1700, 0, 1);
  var units = {
    s: { name: "seconds", toMs: function (value) { return value * 1000n; }, factor: 1000 },
    ms: { name: "milliseconds", toMs: function (value) { return value; }, factor: 1 },
    us: { name: "microseconds", toMs: function (value) { return floorDivide(value, 1000n); }, factor: 1e-3 },
    ns: { name: "nanoseconds", toMs: function (value) { return floorDivide(value, 1000000n); }, factor: 1e-6 }
  };
  var timestampInput = ToolKit.$("timestampInput");
  var unitSelect = ToolKit.$("unitSelect");
  var dateInput = ToolKit.$("dateInput");
  var zoneSelect = ToolKit.$("zoneSelect");
  var status = ToolKit.$("status");
  var localResult = ToolKit.$("localResult");
  var utcResult = ToolKit.$("utcResult");
  var isoResult = ToolKit.$("isoResult");
  var secondsResult = ToolKit.$("secondsResult");
  var millisecondsResult = ToolKit.$("millisecondsResult");
  var formatters = {};
  var currentMs = null;

  function floorDivide(value, divisor) {
    return value / divisor - (value % divisor < 0n ? 1n : 0n);
  }

  /* Time zones */

  // Date.UTC treats years 0-99 as 1900-1999, so set the year separately.
  function utcMs(year, month, day, hour, minute, second, ms) {
    var date = new Date(0);

    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, ms);
    return date.getTime();
  }

  function zoneOffset(ms, zone) {
    var parts = {};

    // No zone had clock changes this early, and engines differ on old calendars.
    if (ms < firstSafeMs) {
      return zoneOffset(firstSafeMs, zone);
    }

    if (!formatters[zone]) {
      formatters[zone] = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        calendar: "gregory",
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric"
      });
    }

    formatters[zone].formatToParts(new Date(ms)).forEach(function (part) {
      parts[part.type] = part.value;
    });
    return utcMs(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second, 0) - Math.floor(ms / 1000) * 1000;
  }

  // Finds the instant when clocks in the zone show the given time. Around clock
  // changes that time can happen twice (the earlier is used) or not at all (the
  // time is moved forward by the length of the gap).
  function wallToInstant(wallMs, zone) {
    var before = zoneOffset(wallMs - 86400000, zone);
    var after = zoneOffset(wallMs + 86400000, zone);
    var matches = [before, after].filter(function (offset, index, offsets) {
      return offsets.indexOf(offset) === index && zoneOffset(wallMs - offset, zone) === offset;
    });

    if (matches.length === 0) {
      return { ms: wallMs - before, note: "That time was skipped by a clock change, so it was moved forward." };
    }
    return {
      ms: wallMs - Math.max.apply(null, matches),
      note: matches.length > 1 ? "That time happened twice because of a clock change; this is the first one." : ""
    };
  }

  function formatWall(ms, zone) {
    var iso = new Date(ms + zoneOffset(ms, zone)).toISOString();

    return iso.replace("T", " ").replace(/(?:\.000)?Z$/, "");
  }

  function formatOffset(ms, zone) {
    var offset = zoneOffset(ms, zone);
    var seconds = Math.abs(offset) / 1000;
    var text = ToolKit.zeroPad(Math.floor(seconds / 3600), 2) + ":" + ToolKit.zeroPad(Math.floor(seconds / 60) % 60, 2);

    if (seconds % 60 !== 0) {
      text += ":" + ToolKit.zeroPad(seconds % 60, 2);
    }
    return (offset < 0 ? "-" : "+") + text;
  }

  // Leaves a day of room so zone offsets never leave the Date range.
  function inRange(ms) {
    return Number.isFinite(ms) && Math.abs(ms) <= maxDateMs - 2 * 86400000;
  }

  /* Parsing */

  function detectUnit(value) {
    var size = Math.abs(value);

    if (size < 1e11) {
      return "s";
    }
    if (size < 1e14) {
      return "ms";
    }
    return size < 1e17 ? "us" : "ns";
  }

  function parseTimestamp(value) {
    var trimmed = value.trim();
    var unit;
    var ms;

    if (trimmed === "") {
      return { ok: false, empty: true, error: "Timestamp is empty." };
    }
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      return { ok: false, error: "Timestamp must be a number." };
    }

    unit = units[unitSelect.value === "auto" ? detectUnit(Number(trimmed)) : unitSelect.value];
    ms = trimmed.includes(".")
      ? Math.round(Number(trimmed) * unit.factor)
      : Number(unit.toMs(BigInt(trimmed.replace(/^\+/, ""))));

    if (!inRange(ms)) {
      return { ok: false, error: "Timestamp is outside the supported range." };
    }
    return { ok: true, ms: ms, unit: unit.name };
  }

  function parseIsoDate(value) {
    var match = /^(\d{4}|[+-]\d{6})-(\d{2})-(\d{2})(?:(?:T|\s+)(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i.exec(value);
    var fields;
    var wallMs;
    var offset;

    if (!match) {
      return null;
    }

    fields = match.slice(1, 7).map(function (field) {
      return Number(field || 0);
    });
    wallMs = utcMs(fields[0], fields[1], fields[2], fields[3], fields[4], fields[5], Number((match[7] || "0").padEnd(3, "0").slice(0, 3)));

    // An impossible day such as February 31 rolls over into another month.
    if (fields[1] < 1 || fields[1] > 12 || fields[2] < 1 || new Date(wallMs).getUTCMonth() !== fields[1] - 1 ||
        fields[3] > 23 || fields[4] > 59 || fields[5] > 59) {
      return null;
    }

    if (!match[8]) {
      return { wallMs: wallMs };
    }
    if (/z/i.test(match[8])) {
      return { ms: wallMs };
    }

    offset = /^([+-])(\d{2}):?(\d{2})?$/.exec(match[8]);
    if (Number(offset[2]) > 23 || Number(offset[3] || 0) > 59) {
      return null;
    }
    return { ms: wallMs - (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3] || 0)) * 60000 };
  }

  // Other formats, such as "5 Aug 2027 14:30" or an HTTP date, are left to the browser.
  function parseOtherDate(value) {
    var date = new Date(value);

    if (/^[+-]?\d{4,6}-\d/.test(value) || !/\d{4}/.test(value) || !ToolKit.isValidDate(date)) {
      return null;
    }
    if (/(?:\b(?:GMT|UTC|[ECMP][SD]T)\b|\dZ$|:\d{2}\s*[+-]\d{2}:?\d{2}\b)/i.test(value)) {
      return { ms: date.getTime() };
    }
    if (!new RegExp("(?:^|\\D)0?" + date.getDate() + "(?:\\D|$)").test(value)) {
      return null;
    }
    return {
      wallMs: utcMs(date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds())
    };
  }

  function parseDate(value) {
    var trimmed = value.trim();
    var parsed;
    var instant;

    if (trimmed === "") {
      return { ok: false, empty: true, error: "Date is empty." };
    }

    parsed = parseIsoDate(trimmed) || parseOtherDate(trimmed);
    if (!parsed) {
      return { ok: false, error: "Date could not be parsed." };
    }
    if (!inRange(parsed.wallMs === undefined ? parsed.ms : parsed.wallMs)) {
      return { ok: false, error: "Date is outside the supported range." };
    }

    instant = parsed.wallMs === undefined ? { ms: parsed.ms, note: "" } : wallToInstant(parsed.wallMs, zoneSelect.value);
    return { ok: true, ms: instant.ms, note: instant.note };
  }

  /* Rendering */

  function renderResults() {
    var date = new Date(currentMs);

    localResult.textContent = formatWall(currentMs, zoneSelect.value) + " " + formatOffset(currentMs, zoneSelect.value);
    utcResult.textContent = date.toUTCString();
    isoResult.textContent = date.toISOString();
    secondsResult.textContent = String(Math.floor(currentMs / 1000));
    millisecondsResult.textContent = String(currentMs);
  }

  function showError(result) {
    currentMs = null;
    [localResult, utcResult, isoResult, secondsResult, millisecondsResult].forEach(function (element) {
      element.textContent = "-";
    });
    ToolKit.setStatus(status, result.empty ? "neutral" : "error", result.error);
  }

  function showTimestamp(ms) {
    timestampInput.value = String(ms / 1000);
    // Far-off dates have second counts large enough to look like milliseconds.
    unitSelect.value = detectUnit(ms / 1000) === "s" ? "auto" : "s";
  }

  function convertTimestamp() {
    var result = parseTimestamp(timestampInput.value);

    if (!result.ok) {
      showError(result);
      return;
    }

    currentMs = result.ms;
    dateInput.value = formatWall(currentMs, zoneSelect.value);
    renderResults();
    ToolKit.setStatus(status, "ok", "Timestamp converted from " + result.unit + ".");
  }

  function convertDate() {
    var result = parseDate(dateInput.value);

    if (!result.ok) {
      showError(result);
      return;
    }

    currentMs = result.ms;
    showTimestamp(currentMs);
    renderResults();
    ToolKit.setStatus(status, result.note ? "warning" : "ok", result.note || "Date converted.");
  }

  function setNow() {
    var wholeSeconds;

    currentMs = Date.now();
    wholeSeconds = Math.floor(currentMs / 1000) * 1000;
    showTimestamp(wholeSeconds);
    dateInput.value = formatWall(wholeSeconds, zoneSelect.value);
    renderResults();
    ToolKit.setStatus(status, "ok", "Current time loaded.");
  }

  // A new zone shows the same instant on a different clock.
  function changeZone() {
    if (currentMs === null) {
      return;
    }
    dateInput.value = formatWall(currentMs, zoneSelect.value);
    renderResults();
    ToolKit.setStatus(status, "ok", "Showing the same moment in " + zoneSelect.value + ".");
  }

  function fillZones() {
    var local = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    var zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

    Array.from(new Set([local, "UTC"].concat(zones))).forEach(function (zone) {
      var option = document.createElement("option");

      option.value = zone;
      option.textContent = zone === local ? zone + " (local)" : zone;
      zoneSelect.appendChild(option);
    });
    zoneSelect.value = local;
  }

  function copyOnClick(buttonId, element) {
    ToolKit.$(buttonId).addEventListener("click", function (event) {
      if (currentMs !== null) {
        ToolKit.copyText(element.textContent, event.currentTarget, element);
      }
    });
  }

  function convertOnEnter(input, convert) {
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        convert();
      }
    });
  }

  ToolKit.$("timestampBtn").addEventListener("click", convertTimestamp);
  ToolKit.$("dateBtn").addEventListener("click", convertDate);
  ToolKit.$("nowBtn").addEventListener("click", setNow);
  unitSelect.addEventListener("change", convertTimestamp);
  zoneSelect.addEventListener("change", changeZone);
  convertOnEnter(timestampInput, convertTimestamp);
  convertOnEnter(dateInput, convertDate);
  copyOnClick("copyDateBtn", localResult);
  copyOnClick("copyTimestampBtn", secondsResult);
  copyOnClick("copyLocalResultBtn", localResult);
  copyOnClick("copyUtcResultBtn", utcResult);
  copyOnClick("copyIsoResultBtn", isoResult);
  copyOnClick("copySecondsResultBtn", secondsResult);
  copyOnClick("copyMillisecondsResultBtn", millisecondsResult);

  fillZones();
  setNow();
}());
