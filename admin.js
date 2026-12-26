import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, onSnapshot, doc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// ===== यहाँ उस अकाउंट की ईमेल भरो जिससे आप ये पेज खोलेंगे =====
const ADMIN_EMAIL = "shrivastavvansh971@gmail.com";
// ================================================================

const box = document.getElementById("adminList");
const filter = document.getElementById("adminFilter");
const msg = document.getElementById("adminMsg");

let all = [];
let lastSig = "";

const STATUS = {
  open: "🆕 नई",
  answered: "💬 जवाब दिया",
  closed: "✅ हल हुआ",
  cancelled: "🚫 यूज़र ने हटाई"
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function matches(r) {
  const f = filter.value;
  if (f === "all") return true;
  if (f === "open") return r.status === "open";
  if (f === "closed") return r.status === "closed";
  return r.status === "open" || r.status === "answered";
}

async function save(r, status, text, btn) {
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "helpRequests", r.id), {
      reply: text,
      status: status,
      answeredAt: serverTimestamp()
    });
  } catch (err) {
    alert("सेव नहीं हुआ (" + err.code + ")");
    btn.disabled = false;
  }
}

function makeCard(r) {
  const card = el("div", "order-card");

  card.appendChild(el("div", "dish-title",
    (r.category || "") + (r.orderCode ? " · ऑर्डर " + r.orderCode : "")));

  const sRow = el("div", "row");
  sRow.appendChild(el("span", "pill", STATUS[r.status] || r.status));
  card.appendChild(sRow);

  card.appendChild(el("div", "row",
    "👤 " + (r.name || "") + " (" + (r.role === "seller" ? "सेलर" : "कस्टमर") + ")"));
  if (r.email) card.appendChild(el("div", "row", "✉️ " + r.email));

  if (r.mobile) {
    const links = el("div", "btn-row");
    const tel = el("a", "secondary-btn", "📞 " + r.mobile);
    tel.href = "tel:" + r.mobile;
    tel.style.cssText = "display:inline-block;text-decoration:none;";
    links.appendChild(tel);
    const wa = el("a", "wa-btn", "💬 WhatsApp");
    wa.href = "https://wa.me/91" + r.mobile;
    wa.target = "_blank";
    links.appendChild(wa);
    card.appendChild(links);
  }

  card.appendChild(el("p", "", r.message || ""));
  if (r.createdAt && r.createdAt.toDate) {
    card.appendChild(el("div", "hint", r.createdAt.toDate().toLocaleString("hi-IN")));
  }

  // जवाब लिखने का डिब्बा
  const ta = document.createElement("textarea");
  ta.rows = 3;
  ta.placeholder = "अपना जवाब यहाँ लिखें (यूज़र को ऐप में दिखेगा)";
  ta.value = r.reply || "";
  ta.style.marginTop = "8px";
  card.appendChild(ta);

  const btns = el("div", "btn-row");

  const b1 = el("button", "secondary-btn", "💬 जवाब भेजें (चालू रहे)");
  b1.type = "button";
  b1.addEventListener("click", function () { save(r, "answered", ta.value.trim(), b1); });
  btns.appendChild(b1);

  const b2 = el("button", "primary-btn", "✅ जवाब दे दिया, हल हुआ (हटा दें)");
  b2.type = "button";
  b2.style.cssText = "width:auto;margin-top:0;padding:10px 16px;";
  b2.addEventListener("click", function () { save(r, "closed", ta.value.trim(), b2); });
  btns.appendChild(b2);

  if (r.email) {
    const b3 = el("button", "secondary-btn", "✉️ ईमेल से जवाब");
    b3.type = "button";
    b3.addEventListener("click", function () {
      const subject = "घर की सेहत: आपकी समस्या (" + (r.category || "") + ")";
      window.location.href = "mailto:" + r.email +
        "?subject=" + encodeURIComponent(subject) +
        "&body=" + encodeURIComponent(ta.value);
    });
    btns.appendChild(b3);
  }

  card.appendChild(btns);
  return card;
}

function render() {
  const list = all.filter(matches);
  list.sort(function (a, b) {
    const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.now();
    const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.now();
    return tb - ta;
  });

  box.textContent = "";
  if (list.length === 0) {
    box.appendChild(el("p", "hint", "यहाँ अभी कोई समस्या नहीं है।"));
    return;
  }
  list.forEach(function (r) { box.appendChild(makeCard(r)); });
}

filter.addEventListener("change", function () {
  lastSig = "";
  render();
});

onAuthStateChanged(auth, function (user) {
  if (!user) {
    window.location.href = "index.html";
    return;
  }
  if (!ADMIN_EMAIL) {
    msg.textContent = "admin.js में ऊपर ADMIN_EMAIL भरें।";
    box.textContent = "";
    return;
  }
  if ((user.email || "").toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
    msg.textContent = "इस पेज की अनुमति आपके खाते को नहीं है।";
    box.textContent = "";
    return;
  }

  onSnapshot(collection(db, "helpRequests"), function (snap) {
    const list = [];
    snap.forEach(function (d) { list.push({ id: d.id, ...d.data() }); });

    // कुछ बदला हो तभी दोबारा बनाओ (लिखते समय डिब्बा न साफ़ हो)
    const sig = JSON.stringify(list.map(function (r) { return [r.id, r.status, r.reply]; }));
    if (sig === lastSig) return;
    lastSig = sig;

    all = list;
    render();
  }, function (err) {
    box.textContent = "समस्याएँ नहीं आ पाईं (" + err.code + ")।";
  });
});