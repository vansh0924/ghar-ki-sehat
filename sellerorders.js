import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot, updateDoc, doc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const box = document.getElementById("orderList");
const soundBtn = document.getElementById("soundBtn");
const BASE_TITLE = document.title;

let audioCtx = null;
let soundOn = false;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// बीप की आवाज़ (ब्राउज़र पहले बटन दबवाता है, इसीलिए "आवाज़ चालू करें" बटन है)
function beep() {
  if (!soundOn || !audioCtx) return;
  [0, 0.35, 0.7].forEach(function (t) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.25;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(audioCtx.currentTime + t);
    osc.stop(audioCtx.currentTime + t + 0.2);
  });
}

soundBtn.addEventListener("click", function () {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  audioCtx.resume();
  soundOn = true;
  soundBtn.textContent = "🔔 आवाज़ चालू है";
  beep();
});

window.addEventListener("focus", function () {
  document.title = BASE_TITLE;
});

// ऑर्डर में बदलाव भेजने का छोटा तरीका
async function change(id, data) {
  try {
    await updateDoc(doc(db, "orders", id), data);
  } catch (err) {
    alert("बदलाव सेव नहीं हुआ (" + err.code + ")");
  }
}

function statusPill(o) {
  switch (o.status) {
    case "new": return ["🆕 नया ऑर्डर", ""];
    case "accepted": return ["✅ स्वीकार किया: " + o.etaMinutes + " मिनट बताए", "good"];
    case "ready": return ["🍱 तैयार है", "good"];
    case "delivered": return ["✔️ पूरा हुआ", "good"];
    case "rejected": return ["❌ आपने मना किया", "bad"];
    case "cancelled": return ["🚫 ग्राहक ने रद्द किया", "bad"];
    default: return [o.status, ""];
  }
}

function makeCard(o) {
  const card = el("div", "order-card");
  const code = o.code || o.id.slice(0, 5).toUpperCase();

  card.appendChild(el("div", "dish-title", "#" + code + " · " + o.qty + " × " + o.dishName + " — ₹" + o.total));

  const st = statusPill(o);
  const sRow = el("div", "row");
  sRow.appendChild(el("span", "pill " + st[1], st[0]));
  card.appendChild(sRow);

  // ग्राहक का नाम और फोन
  const who = el("div", "row", "👤 " + (o.customerName || "ग्राहक") + " · 📞 ");
  if (o.customerMobile) {
    const tel = el("a", "", o.customerMobile);
    tel.href = "tel:" + o.customerMobile;
    who.appendChild(tel);
  }
  card.appendChild(who);

  card.appendChild(el("div", "row", o.mode === "delivery"
    ? "🛵 डिलीवरी: " + o.address
    : "🚶 टेक-अवे (ग्राहक खुद आकर लेंगे)"));

  if (o.note) card.appendChild(el("div", "row", "💬 " + o.note));

  // भुगतान की स्थिति
  const closed = o.status === "rejected" || o.status === "cancelled";
  const pRow = el("div", "row");
  if (o.paymentStatus === "received") {
    pRow.appendChild(el("span", "pill good", "✅ भुगतान मिल गया"));
  } else if (o.payment === "upi") {
    pRow.appendChild(el("span", "pill bad", "📱 UPI: भुगतान अभी पक्का नहीं"));
  } else {
    pRow.appendChild(el("span", "pill", "💵 लेते समय कैश या UPI में लेना है"));
  }
  card.appendChild(pRow);

  if (o.payment === "upi" && o.paymentStatus !== "received" && !closed) {
    card.appendChild(el("p", "hint",
      "अपने UPI ऐप में ₹" + o.total + " और नोट में 'GKS " + code + "' देखकर ही 'भुगतान मिल गया' दबाएँ।"));
  }

  if (o.createdAt && o.createdAt.toDate) {
    card.appendChild(el("div", "hint", o.createdAt.toDate().toLocaleString("hi-IN")));
  }

  // बटन
  const btns = el("div", "btn-row");

  if (o.status === "new") {
    const eta = document.createElement("input");
    eta.type = "number";
    eta.min = "5";
    eta.max = "240";
    eta.value = "30";
    eta.style.cssText = "width:80px;";
    btns.appendChild(el("span", "hint", "कितने मिनट?"));
    btns.appendChild(eta);

    const accept = el("button", "primary-btn", "✅ स्वीकार करें");
    accept.type = "button";
    accept.style.cssText = "width:auto;margin-top:0;padding:10px 16px;";
    accept.addEventListener("click", function () {
      const mins = parseInt(eta.value, 10);
      if (!mins || mins < 5 || mins > 240) {
        alert("5 से 240 के बीच मिनट भरें।");
        return;
      }
      accept.disabled = true;
      change(o.id, { status: "accepted", etaMinutes: mins, acceptedAt: serverTimestamp() });
    });
    btns.appendChild(accept);

    const reject = el("button", "secondary-btn", "❌ मना करें");
    reject.type = "button";
    reject.addEventListener("click", function () {
      if (!confirm("ये ऑर्डर मना करना है?")) return;
      change(o.id, { status: "rejected" });
    });
    btns.appendChild(reject);
  }

  if (o.status === "accepted") {
    const ready = el("button", "primary-btn", "🍱 तैयार है");
    ready.type = "button";
    ready.style.cssText = "width:auto;margin-top:0;padding:10px 16px;";
    ready.addEventListener("click", function () {
      ready.disabled = true;
      change(o.id, { status: "ready" });
    });
    btns.appendChild(ready);
  }

  if (o.status === "ready") {
    const done = el("button", "primary-btn", "✔️ दे दिया, पूरा हुआ");
    done.type = "button";
    done.style.cssText = "width:auto;margin-top:0;padding:10px 16px;";
    done.addEventListener("click", function () {
      done.disabled = true;
      change(o.id, { status: "delivered" });
    });
    btns.appendChild(done);
  }

  // भुगतान की पुष्टि सिर्फ सेलर करती है
  if (o.paymentStatus !== "received" && !closed) {
    const paid = el("button", "secondary-btn", "💰 भुगतान मिल गया");
    paid.type = "button";
    paid.addEventListener("click", function () {
      if (!confirm("क्या ₹" + o.total + " सच में मिल गए? (UPI ऐप में देख लें)")) return;
      paid.disabled = true;
      change(o.id, { paymentStatus: "received", paidAt: serverTimestamp() });
    });
    btns.appendChild(paid);
  }

  if (btns.children.length > 0) card.appendChild(btns);
  return card;
}

function render(snap) {
  const orders = [];
  snap.forEach(function (d) {
    orders.push({ id: d.id, ...d.data() });
  });

  // नया ऑर्डर ऊपर
  orders.sort(function (a, b) {
    const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.now();
    const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.now();
    return tb - ta;
  });

  const open = ["new", "accepted", "ready"];
  const active = orders.filter(function (o) { return open.includes(o.status); });
  const old = orders.filter(function (o) { return !open.includes(o.status); }).slice(0, 10);

  box.textContent = "";
  if (orders.length === 0) {
    box.textContent = "अभी कोई ऑर्डर नहीं आया।";
    return;
  }
  if (active.length === 0) box.appendChild(el("p", "hint", "अभी कोई चालू ऑर्डर नहीं।"));
  active.forEach(function (o) { box.appendChild(makeCard(o)); });

  if (old.length > 0) {
    const h = el("h4", "", "पुराने ऑर्डर");
    h.style.color = "#e65100";
    box.appendChild(h);
    old.forEach(function (o) { box.appendChild(makeCard(o)); });
  }
}

let firstLoad = true;

onAuthStateChanged(auth, function (user) {
  if (!user) return; // लॉगिन न हो तो home.js पहले पेज पर भेज देगा

  const q = query(collection(db, "orders"), where("sellerId", "==", user.uid));
  onSnapshot(q, function (snap) {
    // पहली बार के बाद कोई नया ऑर्डर आए तो बीप बजाओ
    if (!firstLoad) {
      snap.docChanges().forEach(function (ch) {
        if (ch.type === "added" && ch.doc.data().status === "new") {
          beep();
          document.title = "🔔 नया ऑर्डर! — घर की सेहत";
        }
      });
    }
    firstLoad = false;
    render(snap);
  }, function (err) {
    box.textContent = "ऑर्डर नहीं आ पाए (" + err.code + ")।";
  });
});