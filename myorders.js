import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot, updateDoc, doc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { openPayment } from "./order.js";

const box = document.getElementById("myOrders");
const ACTIVE = ["new", "accepted", "ready"];
const STALE_HOURS = 24; // इतने घंटे में पूरा न हो तो पुराने ऑर्डर में चला जाएगा

// ऑर्डर 24 घंटे से पुराना हो गया?
function isStale(o) {
  if (!o.createdAt || !o.createdAt.seconds) return false; // अभी-अभी बना है
  return Date.now() / 1000 - o.createdAt.seconds > STALE_HOURS * 3600;
}

function isActive(o) {
  return ACTIVE.includes(o.status) && !isStale(o);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// दो जगहों के बीच की सीधी दूरी किमी में
function distanceKm(a, b) {
  const R = 6371;
  function rad(x) { return (x * Math.PI) / 180; }
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

function timeText(ts) {
  if (!ts || !ts.toDate) return "";
  return ts.toDate().toLocaleTimeString("hi-IN", { hour: "2-digit", minute: "2-digit" });
}

// डिलीवरी करने वाले की लाइव लोकेशन का डिब्बा
function trackBox(o) {
  const t = el("div", "track-box");
  t.appendChild(el("div", "dish-title", "🛵 आपका खाना रास्ते में है"));

  const g = o.partnerGeo;
  if (!g) {
    t.appendChild(el("p", "hint", "डिलीवरी करने वाले की लोकेशन का इंतज़ार है..."));
    return t;
  }

  let line = "आख़िरी अपडेट: " + timeText(o.partnerAt);
  if (o.customerGeo) {
    const km = distanceKm(g, o.customerGeo);
    line += " · आपसे " + (km < 0.1 ? "100 मीटर से भी पास" : "लगभग " + km.toFixed(1) + " किमी (सीधी दूरी)");
  }
  t.appendChild(el("p", "hint", line));

  const ageSec = o.partnerAt && o.partnerAt.seconds
    ? Math.round(Date.now() / 1000 - o.partnerAt.seconds) : 0;
  if (ageSec > 90) {
    t.appendChild(el("p", "error",
      "⚠️ लोकेशन " + Math.max(1, Math.round(ageSec / 60)) +
      " मिनट पुरानी है। हो सकता है डिलीवरी वाले के फोन की स्क्रीन बंद हो।"));
  }

  const d = 0.004;
  const bbox = [g.lng - d, g.lat - d, g.lng + d, g.lat + d].join(",");
  const frame = document.createElement("iframe");
  frame.className = "track-map";
  frame.loading = "lazy";
  frame.src = "https://www.openstreetmap.org/export/embed.html?bbox=" +
    encodeURIComponent(bbox) + "&layer=mapnik&marker=" +
    encodeURIComponent(g.lat + "," + g.lng);
  t.appendChild(frame);

  const a = el("a", "secondary-btn", "Google Map पर खोलें");
  a.href = "https://www.google.com/maps?q=" + g.lat + "," + g.lng;
  a.target = "_blank";
  a.style.cssText = "display:inline-block;text-decoration:none;margin-top:8px;";
  t.appendChild(a);

  return t;
}

function statusText(o) {
  switch (o.status) {
    case "new": return ["⏳ सेलर के जवाब का इंतज़ार है", ""];
    case "accepted":
      return ["✅ स्वीकार हो गया: लगभग " + o.etaMinutes + " मिनट में " +
        (o.mode === "delivery" ? "पहुँचेगा" : "तैयार होगा"), "good"];
    case "ready":
      return [o.mode === "delivery" ? "🍱 तैयार है, जल्द पहुँचेगा" : "🍱 तैयार है, आकर ले जाएँ", "good"];
    default: return [o.status, ""];
  }
}

function makeCard(o) {
  const card = el("div", "order-card");
  const code = o.code || o.id.slice(0, 5).toUpperCase();

  card.appendChild(el("div", "row", "🏠 " + (o.shopName || "रसोई") + " · कोड " + code));
  card.appendChild(el("div", "dish-title", o.qty + " × " + o.dishName + " — ₹" + o.total));

  const st = statusText(o);
  const row = el("div", "row");
  row.appendChild(el("span", "pill " + st[1], st[0]));
  card.appendChild(row);

  card.appendChild(el("div", "row", o.mode === "delivery" ? "🛵 डिलीवरी" : "🚶 टेक-अवे"));

  // डिलीवरी पर निकलने के बाद लाइव लोकेशन
  if (o.mode === "delivery" && o.tracking) {
    card.appendChild(trackBox(o));
  }

  // भुगतान की स्थिति (पुष्टि सिर्फ सेलर करती है)
  if (o.paymentStatus === "received") {
    card.appendChild(el("div", "row", "✅ भुगतान की पुष्टि हो गई"));
  } else if (o.payment === "upi") {
    card.appendChild(el("div", "row", o.paymentStatus === "claimed"
      ? "📱 UPI: आपने भुगतान बताया, सेलर पैसा देखकर पुष्टि करेंगी"
      : "📱 UPI: भुगतान बाकी है"));

    const payBtn = el("button", "primary-btn", "📱 भुगतान करें (QR दिखाएँ)");
    payBtn.type = "button";
    payBtn.style.cssText = "width:auto;margin-top:8px;padding:10px 16px;";
    payBtn.addEventListener("click", function () { openPayment(o); });
    card.appendChild(payBtn);
  } else {
    card.appendChild(el("div", "row", "💵 ₹" + o.total + " लेते समय दें (कैश या UPI)"));
  }

  if (o.createdAt && o.createdAt.toDate) {
    card.appendChild(el("div", "hint", o.createdAt.toDate().toLocaleString("hi-IN")));
  }

  // नया ऑर्डर हो तो रद्द कर सकते हैं
  if (o.status === "new") {
    const cancel = el("button", "secondary-btn", "ऑर्डर रद्द करें");
    cancel.type = "button";
    cancel.style.marginTop = "8px";
    cancel.addEventListener("click", async function () {
      const warn = o.payment === "upi" && o.paymentStatus !== "pending"
        ? "आपने भुगतान बताया है। रद्द करने पर पैसा सेलर से वापस माँगना होगा। फिर भी रद्द करें?"
        : "क्या ऑर्डर रद्द करना है?";
      if (!confirm(warn)) return;
      cancel.disabled = true;
      await updateDoc(doc(db, "orders", o.id), { status: "cancelled" });
    });
    card.appendChild(cancel);
  }

  return card;
}

function historyLink() {
  const a = el("a", "secondary-btn", "📜 पुराने ऑर्डर देखें");
  a.href = "history.html";
  a.style.cssText = "display:inline-block;text-decoration:none;margin-top:10px;";
  return a;
}

onAuthStateChanged(auth, function (user) {
  if (!user) return; // लॉगिन न हो तो home.js पहले पेज पर भेज देगा

  const q = query(collection(db, "orders"), where("customerId", "==", user.uid));
  onSnapshot(q, function (snap) {
    const orders = [];
    snap.forEach(function (d) {
      orders.push({ id: d.id, ...d.data() });
    });

    // सिर्फ चालू ऑर्डर, नया ऊपर
    const active = orders.filter(function (o) { return isActive(o); });
    active.sort(function (a, b) {
      const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.now();
      const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.now();
      return tb - ta;
    });

    box.textContent = "";
    if (active.length === 0) {
      box.appendChild(el("p", "hint", "अभी कोई चालू ऑर्डर नहीं।"));
    }
    active.forEach(function (o) {
      box.appendChild(makeCard(o));
    });

  }, function (err) {
    box.textContent = "ऑर्डर नहीं आ पाए (" + err.code + ")।";
  });
});