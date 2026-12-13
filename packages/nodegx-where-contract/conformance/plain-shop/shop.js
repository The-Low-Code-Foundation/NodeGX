/*! The plain-HTML shop (phase 137 STK S2 conformance sender). No framework, real page loads. MIT License. */
(function () {
  'use strict';
  var cfg = window.SHOP || {};
  var where = window.nodegxWhere;
  // Loaded as a <script> from the backend it starts itself; anywhere else (a test page), the config says how.
  if (where && !where.isOn() && cfg.start) where.start(cfg.start);
  var app = document.getElementById('app') || document.body;
  var path = location.pathname.replace(/\/+$/, '') || '/';

  function go(to) {
    if (typeof cfg.navigate === 'function') cfg.navigate(to);
    else location.assign(to);
  }

  function h(html) {
    app.innerHTML = html;
  }

  if (/^\/product\//.test(path)) {
    h('<h1>Shito pepper sauce, 500 g</h1><p>GHS 45</p><button id="add" type="button">Add to basket</button>');
    document.getElementById('add').addEventListener('click', function () {
      go('/basket');
    });
  } else if (path === '/basket') {
    h('<h1>Your basket</h1><p>Shito pepper sauce, 500 g × 1</p><a href="/delivery" data-step="checkout">Go to checkout</a>');
  } else if (path === '/delivery') {
    h(
      '<h1>Where does it go?</h1>' +
        '<form name="delivery" data-step="delivery">' +
        '<label>Your name <input name="buyerName" required></label>' +
        '<label>Phone <input name="phone" type="tel" required></label>' +
        '<label>Address <input name="address"></label>' +
        '<button type="submit">Place order</button>' +
        '</form><p id="said" role="status"></p>'
    );
    var form = document.querySelector('form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var said = document.getElementById('said');
      said.removeAttribute('data-done');
      var field = function (name) {
        return form.elements.namedItem(name).value;
      };
      var order = {
        buyerName: field('buyerName'),
        phone: field('phone'),
        address: field('address'),
        country: cfg.country,
        currency: 'GHS',
        lines: [{ productId: cfg.product, quantity: 1 }],
        pay: {}
      };
      order.pay[cfg.country] = cfg.cod;
      var headers = { 'Content-Type': 'application/json', 'X-Parse-Application-Id': cfg.appId };
      // The one line that links the backend's refusals to this visit.
      var visit = where ? where.headers() : {};
      for (var k in visit) headers[k] = visit[k];
      fetch((cfg.backend || '') + '/functions/placeOrder', { method: 'POST', headers: headers, body: JSON.stringify({ order: order }) })
        .then(function (r) {
          return r.json().then(function (j) {
            if (r.ok) return go('/thanks');
            said.textContent = j.error || 'That did not work.';
            said.setAttribute('data-done', 'refused');
          });
        })
        .catch(function () {
          said.textContent = 'The shop could not be reached.';
          said.setAttribute('data-done', 'error');
        });
    });
  } else if (path === '/thanks') {
    h('<h1>Thank you</h1><div class="track">Track my order</div><button id="print" type="button">Print receipt</button>');
    document.getElementById('print').addEventListener('click', function () {
      throw new Error('No receipt printer');
    });
  } else {
    h('<h1>Market Square</h1><a href="/product/' + cfg.product + '">Shito pepper sauce</a>');
  }
})();
