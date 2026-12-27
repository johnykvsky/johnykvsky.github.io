(function (global) {
  "use strict";

  var scriptUrl = document.currentScript ? document.currentScript.src : "";
  var themes = ["auto", "light", "dark"];
  var flashTimers = new WeakMap();
  var tools = [
    ["json", "JSON"],
    ["json_compare", "Compare"],
    ["base64", "Base64"],
    ["jwt", "JWT"],
    ["uuid", "UUID"],
    ["timestamp", "Time"]
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function setStatus(element, state, text) {
    element.className = element.className.replace(/\b(neutral|ok|error|changed|warning)\b/g, "").trim();
    element.className = (element.className + " " + state).trim();
    element.textContent = text;
  }

  function selectContents(element) {
    if (typeof element.select === "function") {
      element.select();
      return;
    }

    var selection = window.getSelection();
    var range = document.createRange();

    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function flashButton(button, text) {
    var active = flashTimers.get(button);
    var original = active ? active.original : button.textContent;

    if (active) {
      window.clearTimeout(active.timer);
    }

    button.textContent = text;
    flashTimers.set(button, {
      original: original,
      timer: window.setTimeout(function () {
        button.textContent = original;
        flashTimers.delete(button);
      }, 900)
    });
  }

  function copyText(text, button, fallbackElement) {
    if (!text) {
      return;
    }

    if (!navigator.clipboard) {
      if (fallbackElement) {
        selectContents(fallbackElement);
      }
      if (button) {
        flashButton(button, "Selected");
      }
      return;
    }

    navigator.clipboard.writeText(text).then(function () {
      if (button) {
        flashButton(button, "Copied");
      }
    }).catch(function () {
      if (fallbackElement) {
        selectContents(fallbackElement);
      }
      if (button) {
        flashButton(button, "Selected");
      }
    });
  }

  function zeroPad(value, places) {
    return String(value).padStart(places, "0");
  }

  function formatLocalDate(date) {
    return [
      date.getFullYear(),
      "-",
      zeroPad(date.getMonth() + 1, 2),
      "-",
      zeroPad(date.getDate(), 2),
      " ",
      zeroPad(date.getHours(), 2),
      ":",
      zeroPad(date.getMinutes(), 2),
      ":",
      zeroPad(date.getSeconds(), 2)
    ].join("");
  }

  function isValidDate(date) {
    return date instanceof Date && !Number.isNaN(date.getTime());
  }

  function storeTheme(theme) {
    try {
      if (theme === "auto") {
        global.localStorage.removeItem("tool-theme");
      } else {
        global.localStorage.setItem("tool-theme", theme);
      }
    } catch (error) {
      return;
    }
  }

  function applyTheme(theme, button) {
    if (theme === "auto") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }

    button.textContent = "Theme: " + theme;
  }

  // assets/toolkit/theme.js has already applied the saved theme.
  function initThemeToggle() {
    var button = $("themeToggle");
    var current = document.documentElement.getAttribute("data-theme") || "auto";

    if (!button) {
      return;
    }

    applyTheme(current, button);
    button.addEventListener("click", function () {
      current = themes[(themes.indexOf(current) + 1) % themes.length];
      applyTheme(current, button);
      storeTheme(current);
    });
  }

  function initToolNav() {
    var nav = $("toolNav");
    var current;

    if (!nav) {
      return;
    }

    tools.forEach(function (tool) {
      var link = document.createElement("a");

      link.href = "../" + tool[0] + "/index.html";
      link.textContent = tool[1];
      if (nav.getAttribute("data-current") === tool[0]) {
        link.setAttribute("aria-current", "page");
        current = link;
      }
      nav.appendChild(link);
    });

    // On narrow screens the list scrolls sideways.
    if (current) {
      nav.scrollLeft = current.offsetLeft - nav.offsetLeft;
    }
  }

  function initOffline() {
    if (!scriptUrl || !global.isSecureContext || !global.navigator.serviceWorker) {
      return;
    }

    global.navigator.serviceWorker.register(new URL("../../sw.js", scriptUrl)).catch(function () {
      // The tools work without it; only offline use is lost.
    });
  }

  global.ToolKit = {
    $: $,
    copyText: copyText,
    escapeHtml: escapeHtml,
    flashButton: flashButton,
    formatLocalDate: formatLocalDate,
    isValidDate: isValidDate,
    selectContents: selectContents,
    setStatus: setStatus,
    zeroPad: zeroPad
  };

  initThemeToggle();
  initToolNav();
  initOffline();
}(window));
