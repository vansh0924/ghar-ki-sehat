import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot, doc, getDoc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { openOrderForm } from "./order.js";

const box = document.getElementById("histList");
const filter = document.getElementById("histFilter");
const backLink = document.getElementById("backLink");
const CLOSED = ["delivered", "rejected", "cancelled"];
const OPEN = ["new", "accepted", "ready"];
const STALE_HOURS = 24;
const RADIUS_KM = 3;

const KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = { mon: "सोम", tue: "मंगल", wed: "बुध", thu: "गुरु", fri: "शुक्र", sat: "शनि", sun: "रवि" };

let role = "";
let myGeo = null;
let all = [];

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

// ऑर्डर 24 घंटे से पुराना हो गया?
function isStale(o) {
  if (!o.createdAt || !o.createdAt.seconds) return false;
  return Date.now() / 1000 - o.createdAt.seconds > STALE_HOURS * 3600;
}

// ऑर्डर किस तरह का है: पूरा, मना, रद्द या समय बीत गया
function kind(o) {
  return CLOSED.includes(o.status) ? o.status : "expired";
}

function statusInfo(o) {
  switch (kind(o)) {
    case "delivered": return ["✔️ पूरा हुआ", "good"];
    case "rejected": return [role === "seller" ? "❌ आपने मना किया" : "❌ सेलर ने मना किया", "bad"];
    case "cancelled": return [role === "seller" ? "🚫 ग्राहक ने रद्द किया" : "🚫 आपने रद्द किया", "bad"];
    default: return ["⌛ 24 घंटे में पूरा नहीं हुआ", ""];
  }
}

// "दोबारा ऑर्डर" : जाँच करके उसी डिश का ऑर्डर फॉर्म खोलो
async function reorder(o, btn, msg) {
  msg.textContent = "";
  btn.disabled = true;
  try {
    const dSnap = await getDoc(doc(db, "dishes", o.dishId));
    if (!dSnap.exists()) {
      msg.textContent = "ये डिश अब मेन्यू में नहीं है।";
      return;
    }
    const dish = { id: dSnap.id, ...dSnap.data() };

    if (!dish.available) {
      msg.textContent = "ये डिश अभी उपलब्ध नहीं है।";
      return;
    }

    const todayKey = KEYS[new Date().getDay()];
    if (dish.days && dish.days.length > 0 && !dish.days.includes(todayKey)) {
      const names = dish.days.map(function (k) { return DAY_NAMES[k]; }).join(", ");
      msg.textContent = "ये डिश आज नहीं बनती। बनने के दिन: " + names + "।";
      return;
    }

    const sSnap = await getDoc(doc(db, "sellers", dish.sellerId));
    if (!sSnap.exists()) {
      msg.textContent = "रसोई की जानकारी नहीं मिली।";
      return;
    }
    const seller = sSnap.data();

    if (myGeo && seller.geo) {
      const km = distanceKm(myGeo, seller.geo);
      if (km > RADIUS_KM) {
        msg.textContent = "ये रसोई अब आपसे लगभग " + km.toFixed(1) + " किमी दूर है, " +
          RADIUS_KM + " किमी के बाहर।";
        return;
      }
    }

    if (Number(dish.price) !== Number(o.price)) {
      const ok = confirm("रेट बदल गया है: पहले ₹" + o.price + ", अब ₹" + dish.price + "। आगे बढ़ें?");
      if (!ok) return;
    }

    await openOrderForm(dish, seller, { qty: o.qty, note: o.note });
  } catch (err) {
    msg.textContent = "अभी दोबारा ऑर्डर नहीं हो पाया (" + (err.code || "गड़बड़") + ")।";
  } finally {
    btn.disabled = false;
  }
}

function makeCard(o) {
  const card = el("div", "order-card");
  const code = o.code || o.id.slice(0, 5).toUpperCase();

  card.appendChild(el("div", "dish-title", "#" + code + " · " + o.qty + " × " + o.dishName + " — ₹" + o.total));

  const st = statusInfo(o);
  const row = el("div", "row");
  row.appendChild(el("span", "pill " + st[1], st[0]));
  card.appendChild(row);

  // दूसरी पार्टी की जानकारी
  if (role === "seller") {
    card.appendChild(el("div", "row", "👤 " + (o.customerName || "ग्राहक") +
      (o.customerMobile ? " · 📞 " + o.customerMobile : "")));
  } else {
    card.appendChild(el("div", "row", "🏠 " + (o.shopName || "रसोई")));
  }

  card.appendChild(el("div", "row", (o.mode === "delivery" ? "🛵 डिलीवरी" : "🚶 टेक-अवे") +
    " · " + (o.payment === "upi" ? "📱 UPI" : "💵 कैश")));

  // भुगतान की स्थिति
  if (o.paymentStatus === "received") {
    card.appendChild(el("div", "row", "✅ भुगतान मिल गया"));
  } else if (o.status === "delivered") {
    card.appendChild(el("div", "row", "⚠️ भुगतान की पुष्टि दर्ज नहीं हुई"));
  }

  if (kind(o) === "expired") {
    card.appendChild(el("p", "hint",
      "ये ऑर्डर 24 घंटे में पूरा दर्ज नहीं हुआ, इसलिए चालू सूची से हटा दिया गया। कोई दिक्कत हो तो मदद केंद्र में ऑर्डर कोड के साथ बताएँ।"));
  }

  if (o.createdAt && o.createdAt.toDate) {
    card.appendChild(el("div", "hint", o.createdAt.toDate().toLocaleString("hi-IN")));
  }

  // कस्टमर के लिए: दोबारा ऑर्डर का बटन
  if (role === "customer" && o.dishId) {
    const btn = el("button", "primary-btn", "🔁 दोबारा ऑर्डर करें");
    btn.type = "button";
    btn.style.cssText = "width:auto;margin-top:10px;padding:10px 16px;";
    const msg = el("p", "error");
    btn.addEventListener("click", function () { reorder(o, btn, msg); });
    card.appendChild(btn);
    card.appendChild(msg);
  }

  return card;
}

function render() {
  const f = filter.value;
  const list = all.filter(function (o) { return f === "all" || kind(o) === f; });

  list.sort(function (a, b) {
    const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0;
    const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0;
    return tb - ta;
  });

  box.textContent = "";
  if (list.length === 0) {
    box.appendChild(el("p", "hint", "यहाँ अभी कोई ऑर्डर नहीं है।"));
    return;
  }
  if (role === "customer") {
    box.appendChild(el("p", "hint",
      "दोबारा ऑर्डर करने के बाद उसकी स्थिति ☰ मेन्यू → 'मेरे ऑर्डर' में दिखेगी।"));
  }
  list.forEach(function (o) { box.appendChild(makeCard(o)); });
}

filter.addEventListener("change", render);

onAuthStateChanged(auth, async function (user) {
  if (!user) {
    window.location.href = "index.html";
    return;
  }

  try {
    const s = await getDoc(doc(db, "users", user.uid));
    if (s.exists()) {
      role = s.data().role || "";
      myGeo = s.data().geo || null;
    }
  } catch (err) {
    // भूमिका न मिले तो भी चलेगा
  }

  backLink.href = role === "seller" ? "seller-home.html" : "customer-home.html";

  const field = role === "seller" ? "sellerId" : "customerId";
  const q = query(collection(db, "orders"), where(field, "==", user.uid));
  onSnapshot(q, function (snap) {
    all = [];
    snap.forEach(function (d) {
      const o = { id: d.id, ...d.data() };
      if (CLOSED.includes(o.status) || (OPEN.includes(o.status) && isStale(o))) all.push(o);
    });
    render();
  }, function (err) {
    box.textContent = "ऑर्डर नहीं आ पाए (" + err.code + ")।";
  });
});