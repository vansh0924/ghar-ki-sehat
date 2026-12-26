import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const box = document.getElementById("oldReqs");
const OLD_DAYS = 7; // इतने दिन बाद समस्या "पुरानी" मानी जाएगी

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function isOld(r) {
  if (r.status === "closed") return true;
  return !!(r.createdAt && r.createdAt.seconds &&
    Date.now() / 1000 - r.createdAt.seconds > OLD_DAYS * 86400);
}

function statusInfo(r) {
  if (r.status === "closed") return ["✅ हल हुआ", "good"];
  if (r.status === "answered") return ["💬 जवाब आ गया", "good"];
  return ["⌛ पुरानी हो गई", ""];
}

onAuthStateChanged(auth, function (user) {
  if (!user) {
    window.location.href = "index.html";
    return;
  }

  const q = query(collection(db, "helpRequests"), where("userId", "==", user.uid));
  onSnapshot(q, function (snap) {
    const list = [];
    snap.forEach(function (d) {
      const r = { id: d.id, ...d.data() };
      if (isOld(r) && !r.hiddenByUser) list.push(r);
    });

    list.sort(function (a, b) {
      const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0;
      const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0;
      return tb - ta;
    });

    box.textContent = "";
    if (list.length === 0) {
      box.appendChild(el("p", "hint", "अभी कोई पुरानी समस्या नहीं है।"));
      return;
    }

    list.forEach(function (r) {
      const card = el("div", "order-card");
      card.appendChild(el("div", "dish-title", r.category + (r.orderCode ? " · ऑर्डर " + r.orderCode : "")));

      const st = statusInfo(r);
      const row = el("div", "row");
      row.appendChild(el("span", "pill " + st[1], st[0]));
      card.appendChild(row);

      card.appendChild(el("div", "row", r.message));
      if (r.reply) card.appendChild(el("div", "reply-box", "💬 हमारा जवाब:\n" + r.reply));
      if (r.createdAt && r.createdAt.toDate) {
        card.appendChild(el("div", "hint", r.createdAt.toDate().toLocaleString("hi-IN")));
      }
      box.appendChild(card);
    });
  }, function (err) {
    box.textContent = "समस्याएँ नहीं आ पाईं (" + err.code + ")।";
  });
});