(function () {
  "use strict";

  var search = ToolKit.$("toolSearch");
  var cards = Array.from(document.querySelectorAll(".tool-card"));

  search.addEventListener("input", function () {
    var words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    var visible = 0;

    cards.forEach(function (card) {
      var text = (card.textContent + " " + card.getAttribute("data-keywords")).toLowerCase();
      var searchable = words.length > 0 || !card.hasAttribute("data-search-only");
      var matches = searchable && words.every(function (word) {
        return text.includes(word);
      });

      card.hidden = !matches;
      visible += matches ? 1 : 0;
    });

    ToolKit.$("noTools").hidden = visible > 0;
  });
}());
