/* Business search for the visibility report form (/visibility-report).
   Turns on only when /api/places says search is set up. The page calls only
   this site's /api/places (the Google key stays on the server). Picking a
   result fills two hidden fields, place_id and place_label, which assets/forms.js
   sends with the lead. The pick is required: the free report scans one place
   on Google Maps, so assets/forms.js stops a submit without a place_id and
   api/_lead.js refuses one too. A typed name is never enough. */
(function () {
  "use strict";

  var input = document.querySelector("[data-place-search]");
  if (!input) return;
  var form = input.form;
  var idField = form.elements.place_id;
  var labelField = form.elements.place_label;
  var list = document.getElementById("place-results");
  var note = document.getElementById("place-note");
  if (!idField || !labelField || !list || !note) return;

  var timer = null;
  var retry = null;
  var seq = 0;
  var places = [];
  var active = -1;
  var enabled = false;
  var cache = {};       // query -> places, so backspacing never searches again
  var shownFor = "";   // the query whose matches are on screen
  var HINT = "Type your business name, then pick it.";

  // The note keeps its line even when empty (see the page's markup), so the fields below
  // never move when it changes.
  function say(text) { note.textContent = text || "\u00a0"; }

  function clearPick() {
    idField.value = "";
    labelField.value = "";
  }

  function close() {
    list.hidden = true;
    list.textContent = "";
    places = [];
    shownFor = "";
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function choose(place) {
    input.value = place.name;
    idField.value = place.placeId;
    labelField.value = place.address ? place.name + ", " + place.address : place.name;
    close();
    input.removeAttribute("aria-invalid");
    var status = form.querySelector(".form-status.is-error");
    if (status) { status.className = "form-status full"; status.textContent = ""; }
    say("Picked: " + labelField.value + ". Not right? Keep typing to change it.");
    // The town field is filled from the address only when it is still empty.
    var location = form.elements.location;
    if (location && !location.value && place.address) {
      // "12 Main St, Saint Paul, TX, USA" -> "Saint Paul, TX". With no town in the address
      // (a service-area business can show only "TX, USA"), the visitor types it.
      var parts = place.address.split(",").map(function (p) { return p.trim(); }).filter(Boolean);
      if (/^(USA|United States|Canada|UK|United Kingdom|Australia|New Zealand|Ireland)$/i.test(parts[parts.length - 1] || "")) parts.pop();
      if (parts.length >= 2) location.value = parts.slice(-2).join(", ");
    }
  }

  function highlight(next) {
    var items = list.children;
    if (!items.length) return;
    active = (next + items.length) % items.length;
    for (var i = 0; i < items.length; i++) items[i].setAttribute("aria-selected", i === active ? "true" : "false");
    input.setAttribute("aria-activedescendant", items[active].id);
  }

  function show(found, q) {
    list.textContent = "";
    places = found;
    shownFor = found.length ? q : "";
    found.forEach(function (place, i) {
      var li = document.createElement("li");
      li.id = "place-opt-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      var strong = document.createElement("strong");
      strong.textContent = place.name;
      li.appendChild(strong);
      if (place.address) {
        var small = document.createElement("span");
        small.textContent = place.address;
        li.appendChild(small);
      }
      // mousedown, so the pick lands before the input loses focus.
      li.addEventListener("mousedown", function (ev) { ev.preventDefault(); choose(place); });
      list.appendChild(li);
    });
    list.hidden = !found.length;
    input.setAttribute("aria-expanded", found.length ? "true" : "false");
    active = -1;
  }

  // Matches for a longer spelling of the same name stay up while Google has nothing for a
  // half-typed word ("Omega Masonr"), so the list never blinks shut mid-word.
  function keepsShown(q) {
    return shownFor && q.toLowerCase().indexOf(shownFor.toLowerCase()) === 0;
  }

  function answer(q, found) {
    if (found.length) { show(found, q); say(""); return; }
    if (keepsShown(q)) { say(""); return; }
    close();
    say("No match yet. Try adding your town.");
  }

  async function search(q, mine) {
    if (cache[q]) return answer(q, cache[q]);
    try {
      var response = await fetch("/api/places", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ q: q }),
        credentials: "omit"
      });
      var data = await response.json().catch(function () { return null; });
      if (mine !== seq) return;
      if (response.status === 429) {
        // Too many searches for now: keep what is on screen and try once more shortly.
        var wait = Math.min(Number(response.headers.get("Retry-After")) || 10, 30);
        say("Searching again in a few seconds\u2026");
        retry = window.setTimeout(function () { if (mine === seq) search(q, mine); }, wait * 1000);
        return;
      }
      if (!response.ok || !data || !Array.isArray(data.places)) {
        if (!keepsShown(q)) close();
        say("Search is busy. Try again in a moment.");
        return;
      }
      cache[q] = data.places;
      answer(q, data.places);
    } catch (e) {
      if (mine !== seq) return;
      if (!keepsShown(q)) close(); // search is down: the form works without it
      say("Search is busy. Try again in a moment.");
    }
  }

  function queue() {
    clearPick();
    say("");
    window.clearTimeout(timer);
    window.clearTimeout(retry);
    var q = input.value.trim();
    seq += 1;
    if (q.length < 3) { close(); say(HINT); return; }
    var mine = seq;
    timer = window.setTimeout(function () { search(q, mine); }, cache[q] ? 0 : 450);
  }

  input.addEventListener("input", function () { if (enabled) queue(); });

  input.addEventListener("keydown", function (ev) {
    if (list.hidden) return;
    if (ev.key === "ArrowDown") { ev.preventDefault(); highlight(active + 1); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); highlight(active - 1); }
    else if (ev.key === "Enter" && active >= 0) { ev.preventDefault(); choose(places[active]); }
    else if (ev.key === "Escape") { close(); }
  });

  input.addEventListener("blur", function () { window.setTimeout(close, 120); });

  // assets/forms.js calls this after a sent form is reset.
  form.resetPlace = function () { clearPick(); say(enabled ? HINT : ""); close(); };

  // Turn the search on only when the server says it is set up.
  fetch("/api/places", { headers: { "Accept": "application/json" }, credentials: "omit" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data || data.enabled !== true) return;
      enabled = true;
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", "false");
      input.setAttribute("aria-controls", "place-results");
      input.setAttribute("autocomplete", "off");
      input.placeholder = "Start typing, then pick your business";
      say(HINT);
      // A city page sends people here with the business name filled in: show its matches.
      if (input.value.trim().length >= 3 && !idField.value) queue();
    })
    .catch(function () {});
})();
