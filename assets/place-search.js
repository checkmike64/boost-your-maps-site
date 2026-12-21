/* Business search for the visibility report form (/visibility-report).
   Turns on only when /api/places says search is set up. The page calls only
   this site's /api/places (the Google key stays on the server). Picking a
   result fills two hidden fields, place_id and place_label, which assets/forms.js
   sends with the lead. The pick is required: the free report scans one place
   on Google Maps, so assets/forms.js stops a submit without a place_id and
   api/_lead.js refuses one too. A typed name is never enough.
   Password managers get in the way here: they take focus from the field, and
   some fill it without an "input" event. So the list closes only when the
   visitor moves on, comes back when the field is used again, and the value is
   watched as well as the events. */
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
  var seq = 0;
  var places = [];
  var active = -1;
  var seen = input.value.trim(); // the last value handled
  var watch = null;
  var cache = {}; // answers by query, so coming back to the field costs no search
  var NO_MATCH = "No match yet. Try adding your town after the name.";
  var NO_ANSWER = "The business search is not answering right now. Wait a minute, then click this field again.";

  function say(text) { note.textContent = text; note.hidden = !text; }

  function clearPick() {
    idField.value = "";
    labelField.value = "";
  }

  function close() {
    list.hidden = true;
    list.textContent = "";
    places = [];
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function choose(place) {
    input.value = place.name;
    seen = input.value.trim();
    window.clearTimeout(timer);
    seq += 1;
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
      var parts = place.address.split(",").map(function (p) { return p.trim(); });
      location.value = parts.length > 1 ? parts.slice(-2).join(", ") : parts[0];
    }
  }

  function highlight(next) {
    var items = list.children;
    if (!items.length) return;
    active = (next + items.length) % items.length;
    for (var i = 0; i < items.length; i++) items[i].setAttribute("aria-selected", i === active ? "true" : "false");
    input.setAttribute("aria-activedescendant", items[active].id);
  }

  function show(found) {
    list.textContent = "";
    places = found;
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

  // Has the visitor gone to another part of the page? A password manager's
  // popup (a frame or a custom element) or the bare body does not count.
  function movedOn() {
    var el = document.activeElement;
    if (!el || el === input || el === document.body) return false;
    return el.tagName !== "IFRAME" && el.tagName.indexOf("-") === -1 && !el.shadowRoot;
  }

  function answer(found) {
    if (movedOn()) return; // the list opens when they come back to the field
    show(found);
    say(found.length ? "" : NO_MATCH);
  }

  async function search(q, mine) {
    try {
      var response = await fetch("/api/places", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ q: q }),
        credentials: "omit"
      });
      var data = await response.json().catch(function () { return null; });
      var ok = response.ok && data && Array.isArray(data.places);
      if (ok) cache["q:" + q] = data.places;
      if (mine !== seq) return;
      if (!ok) { close(); say(NO_ANSWER); return; }
      answer(data.places);
    } catch (e) {
      if (mine === seq) { close(); say(NO_ANSWER); }
    }
  }

  function lookUp(q, wait) {
    window.clearTimeout(timer);
    seq += 1;
    if (q.length < 3) return close();
    if (cache["q:" + q]) return answer(cache["q:" + q]);
    var mine = seq;
    timer = window.setTimeout(function () { search(q, mine); }, wait);
  }

  // Safe to call at any time: does nothing until the value really changes.
  function check() {
    var q = input.value.trim();
    if (q === seen) return;
    seen = q;
    clearPick();
    say("");
    lookUp(q, 350);
  }

  function reopen() {
    check();
    if (!idField.value && list.hidden && seen.length >= 3) lookUp(seen, 350);
  }

  ["input", "change", "keyup"].forEach(function (type) { input.addEventListener(type, check); });
  input.addEventListener("focus", function () {
    window.clearInterval(watch);
    watch = window.setInterval(check, 400);
    reopen();
  });
  input.addEventListener("click", reopen);

  input.addEventListener("keydown", function (ev) {
    if (list.hidden) return;
    if (ev.key === "ArrowDown") { ev.preventDefault(); highlight(active + 1); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); highlight(active - 1); }
    else if (ev.key === "Enter" && active >= 0) { ev.preventDefault(); choose(places[active]); }
    else if (ev.key === "Escape") { close(); }
  });

  input.addEventListener("blur", function () {
    window.clearInterval(watch);
    window.setTimeout(function () { if (movedOn()) close(); }, 120);
  });
  document.addEventListener("pointerdown", function (ev) {
    if (!input.parentNode.contains(ev.target)) close();
  });

  // assets/forms.js calls this after a sent form is reset.
  form.resetPlace = function () { seen = input.value.trim(); clearPick(); say(""); close(); };

  // Turn the search on only when the server says it is set up.
  fetch("/api/places", { headers: { "Accept": "application/json" }, credentials: "omit" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data || data.enabled !== true) return;
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", "false");
      input.setAttribute("aria-controls", "place-results");
      input.setAttribute("autocomplete", "off");
      input.placeholder = "Start typing, then pick your business";
    })
    .catch(function () {});
})();
