/* Loaded in <head> so a saved theme applies before the first paint. */
(function () {
  "use strict";

  var theme;

  try {
    theme = window.localStorage.getItem("tool-theme");
  } catch (error) {
    return;
  }

  if (theme === "dark" || theme === "light") {
    document.documentElement.setAttribute("data-theme", theme);
  }
}());
