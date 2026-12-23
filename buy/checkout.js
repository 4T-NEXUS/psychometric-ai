/* PayPal Smart Buttons. Hidden until APP_CONFIG.PAYPAL_CLIENT_ID is set.
   Currency is ILS. Buyer email is stored on the order as custom_id so the
   webhook can create the login user. Never put the PayPal secret here. */
(function () {
  const cfg = window.APP_CONFIG || {};
  const clientId = String(cfg.PAYPAL_CLIENT_ID || "").trim();
  const root = document.getElementById("paypal-checkout");
  const buttons = document.getElementById("paypal-buttons");
  const emailInput = document.getElementById("buyer-email");
  const priceEl = document.getElementById("paypal-price");
  const statusEl = document.getElementById("paypal-status");
  const prices = Array.isArray(cfg.PAYPAL_PRICES) && cfg.PAYPAL_PRICES.length ? cfg.PAYPAL_PRICES : [199, 449];
  const currency = String(cfg.PAYPAL_CURRENCY || "ILS").toUpperCase();

  function allowedPrice(value) {
    const n = Number(value);
    return prices.some(function (item) { return Math.round(Number(item) * 100) === Math.round(n * 100); }) ? n : Number(prices[0]);
  }

  function queryPrice() {
    try {
      return allowedPrice(new URLSearchParams(location.search).get("sum") || cfg.PAYPAL_PRICE || prices[0]);
    } catch (err) {
      return allowedPrice(cfg.PAYPAL_PRICE || prices[0]);
    }
  }

  function emailOk(value) {
    const clean = String(value || "").trim().toLowerCase();
    return clean.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text || "";
  }

  if (!root) return;
  if (!clientId) {
    root.hidden = true;
    root.setAttribute("hidden", "");
    return;
  }

  root.hidden = false;
  root.removeAttribute("hidden");
  const price = queryPrice();
  if (priceEl) priceEl.textContent = String(price);

  function loadSdk() {
    return new Promise(function (resolve, reject) {
      if (window.paypal) return resolve(window.paypal);
      const script = document.createElement("script");
      script.src = "https://www.paypal.com/sdk/js?client-id=" + encodeURIComponent(clientId) +
        "&currency=" + encodeURIComponent(currency) + "&intent=capture";
      script.onload = function () { resolve(window.paypal); };
      script.onerror = function () { reject(new Error("sdk")); };
      document.head.appendChild(script);
    });
  }

  loadSdk().then(function (paypal) {
    if (!paypal || !paypal.Buttons) {
      setStatus("לא ניתן לטעון את PayPal.");
      return;
    }
    paypal.Buttons({
      onClick: function (data, actions) {
        if (!emailOk(emailInput && emailInput.value)) {
          setStatus("צריך מייל תקין לפני התשלום.");
          return actions.reject();
        }
        setStatus("");
        return actions.resolve();
      },
      createOrder: function (data, actions) {
        const email = String(emailInput.value || "").trim().toLowerCase();
        return actions.order.create({
          intent: "CAPTURE",
          purchase_units: [{
            amount: { currency_code: currency, value: price.toFixed(2) },
            custom_id: email,
            description: "Psychometric AI access"
          }],
          payer: { email_address: email }
        });
      },
      onApprove: function (data, actions) {
        return actions.order.capture().then(function () {
          location.href = "../success/";
        });
      },
      onError: function () {
        setStatus("התשלום לא הושלם. אפשר לנסות שוב.");
      }
    }).render(buttons);
  }).catch(function () {
    setStatus("לא ניתן לטעון את PayPal.");
  });
})();
