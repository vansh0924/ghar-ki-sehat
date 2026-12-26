import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot, updateDoc, doc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const box = document.getElementById("orderList");
const soundBtn = document.getElementById("soundBtn");
const BASE_TITLE = document.title;
const ACTIVE = ["new", "accepted", "ready"];
const STALE_HOURS = 24; // इतने घंटे में पूरा न हो तो पुराने ऑर्डर में चला जाएगा
const SEND_EVERY_MS = 15000; // लोकेशन कितने सेकंड में एक बार भेजनी है

let audioCtx = null;
let soundOn = false;
let lastOrders = [];
const trackers = {}; // ऑर्डर आईडी -> लोकेशन भेजने की जानकारी

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ऑर्डर 24 घंटे से पुराना हो गया?
function isStale(o) {
  if (!o.createdAt || !o.createdAt.seconds) return false; // अभी-अभी बना है
  return Date.now() / 1000 - o.createdAt.seconds > STALE_HOURS * 3600;
}

// चालू ऑर्डर: सही हालत में हो और 24 घंटे से पुराना न हो
function isActive(o) {
  return ACTIVE.includes(o.status) && !isStale(o);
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

/* ---------- डिलीवरी की लाइव लोकेशन ---------- */

// स्क्रीन बंद न हो, इसकी कोशिश
async function lockScreen(id) {
  try {
    if ("wakeLock" in navigator && trackers[id]) {
      trackers[id].wake = await navigator.wakeLock.request("screen");
    }
  } catch (e) {
    // न चले तो भी लोकेशन भेजना जारी रहेगा
  }
}

// इसी फोन पर लोकेशन भेजना रोको
function stopLocal(id) {
  const t = trackers[id];
  if (!t) return;
  navigator.geolocation.clearWatch(t.watchId);
  if (t.wake) t.wake.release().catch(function () {});
  delete trackers[id];
}

async function stopTracking(id) {
  stopLocal(id);
  await change(id, { tracking: false, partnerGeo: null });
  draw();
}

function startTracking(o) {
  if (!navigator.geolocation) {
    alert("आपका ब्राउज़र लोकेशन नहीं देता।");
    return;
  }
  if (trackers[o.id]) return;

  trackers[o.id] = { watchId: null, lastWrite: 0, wake: null };
  const t = trackers[o.id];

  // ग्राहक को तुरंत "रास्ते में है" दिखे
  updateDoc(doc(db, "orders", o.id), { tracking: true }).catch(function () {});

  t.watchId = navigator.geolocation.watchPosition(
    function (pos) {
      const nowMs = Date.now();
      if (nowMs - t.lastWrite < SEND_EVERY_MS) return;
      t.lastWrite = nowMs;
      updateDoc(doc(db, "orders", o.id), {
        tracking: true,
        partnerGeo: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        partnerAt: serverTimestamp()
      }).catch(function (err) {
        console.log("लोकेशन नहीं भेज पाए:", err.code);
      });
    },
    function (err) {
      if (err.code === 1) {
        alert("लोकेशन की अनुमति नहीं मिली। ब्राउज़र में लोकेशन Allow करें, फिर दोबारा कोशिश करें।");
        stopLocal(o.id);
        updateDoc(doc(db, "orders", o.id), { tracking: false, partnerGeo: null }).catch(function () {});
        draw();
      }
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
  );

  lockScreen(o.id);
  draw();
}

/* ---------- ऑर्डर के कार्ड ---------- */

function statusPill(o) {
  switch (o.status) {
    case "new": return ["🆕 नया ऑर्डर", ""];
    case "accepted": return ["✅ स्वीकार किया: " + o.etaMinutes + " मिनट बताए", "good"];
    case "ready": return ["🍱 तैयार है", "good"];
    default: return [o.status, ""];
  }
}

function makeCard(o) {
  const card = el("div", "order-card");
  const code = o.code || o.id.slice(0, 5).toUpperCase();
  const paid = o.paymentStatus === "received";
  const canTrack = o.mode === "delivery" && (o.status === "accepted" || o.status === "ready");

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

  // लोकेशन साझा होने की स्थिति
  if (canTrack) {
    if (trackers[o.id]) {
      card.appendChild(el("div", "row",
        "📡 आपकी लाइव लोकेशन ग्राहक को दिख रही है। ये पेज खुला और फोन की स्क्रीन चालू रखें।"));
    } else if (o.tracking) {
      card.appendChild(el("div", "row",
        "⚠️ लोकेशन साझा करना रुका हुआ है (पेज दोबारा खुला है)। नीचे से फिर चालू करें।"));
    }
  }

  // भुगतान की स्थिति
  const pRow = el("div", "row");
  if (paid) {
    pRow.appendChild(el("span", "pill good", "✅ भुगतान मिल गया"));
  } else if (o.payment === "upi") {
    if (o.paymentStatus === "claimed") {
      pRow.appendChild(el("span", "pill", "🟡 ग्राहक ने भुगतान किया बताया: अपने UPI ऐप में जाँचें"));
    } else {
      pRow.appendChild(el("span", "pill bad", "📱 UPI: भुगतान अभी पक्का नहीं"));
    }
  } else {
    pRow.appendChild(el("span", "pill", "💵 लेते समय कैश या UPI में लेना है"));
  }
  card.appendChild(pRow);

  if (o.payment === "upi" && !paid) {
    card.appendChild(el("p", "hint",
      "ग्राहक स्वीकार से पहले भी भुगतान कर सकता है। अपने UPI ऐप में ₹" + o.total +
      " और नोट में 'GKS " + code + "' दिखे, तभी 'भुगतान मिल गया' दबाएँ।"));
  }
  if (paid && o.status === "new") {
    card.appendChild(el("p", "hint",
      "भुगतान ले चुकी हैं, इसलिए ऑर्डर मना नहीं कर सकतीं। स्वीकार करें, या ग्राहक से बात करके पैसा लौटाएँ।"));
  }

  if (o.createdAt && o.createdAt.toDate) {
    card.appendChild(el("div", "hint", o.createdAt.toDate().toLocaleString("hi-IN")));
  }

  // बटन
  const btns = el("div", "btn-row");

  // नया ऑर्डर: समय बताकर स्वीकार करें, या मना करें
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

    // भुगतान मिल चुका हो तो मना नहीं कर सकतीं
    if (!paid) {
      const reject = el("button", "secondary-btn", "❌ मना करें");
      reject.type = "button";
      reject.addEventListener("click", function () {
        const warn = o.paymentStatus === "claimed"
          ? "ग्राहक ने भुगतान किया बताया है। मना करने पर पैसा लौटाना होगा। फिर भी मना करें?"
          : "ये ऑर्डर मना करना है?";
        if (!confirm(warn)) return;
        change(o.id, { status: "rejected" });
      });
      btns.appendChild(reject);
    }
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

  // डिलीवरी की लाइव लोकेशन चालू या बंद करना
  if (canTrack) {
    if (trackers[o.id]) {
      const stop = el("button", "secondary-btn", "⏹️ लोकेशन साझा करना बंद करें");
      stop.type = "button";
      stop.addEventListener("click", function () {
        stop.disabled = true;
        stopTracking(o.id);
      });
      btns.appendChild(stop);
    } else {
      const start = el("button", "primary-btn",
        o.tracking ? "▶️ लोकेशन फिर चालू करें" : "🛵 डिलीवरी शुरू करें (लाइव लोकेशन)");
      start.type = "button";
      start.style.cssText = "width:auto;margin-top:0;padding:10px 16px;";
      start.addEventListener("click", function () { startTracking(o); });
      btns.appendChild(start);
    }
  }

  if (o.status === "ready") {
    const done = el("button", "primary-btn", "✔️ दे दिया, पूरा हुआ");
    done.type = "button";
    done.style.cssText = "width:auto;margin-top:0;padding:10px 16px;";
    done.addEventListener("click", function () {
      done.disabled = true;
      stopLocal(o.id);
      change(o.id, { status: "delivered", tracking: false, partnerGeo: null });
    });
    btns.appendChild(done);
  }

  // भुगतान की पुष्टि सिर्फ सेलर करती है (UPI में स्वीकार से पहले भी, कैश में स्वीकार के बाद)
  if (!paid && (o.payment === "upi" || o.status !== "new")) {
    const paidBtn = el("button", "secondary-btn", "💰 भुगतान मिल गया");
    paidBtn.type = "button";
    paidBtn.addEventListener("click", function () {
      if (!confirm("क्या ₹" + o.total + " सच में मिल गए? (UPI ऐप में देख लें)")) return;
      paidBtn.disabled = true;
      change(o.id, { paymentStatus: "received", paidAt: serverTimestamp() });
    });
    btns.appendChild(paidBtn);
  }

  if (btns.children.length > 0) card.appendChild(btns);
  return card;
}

function historyLink() {
  const a = el("a", "secondary-btn", "📜 पुराने ऑर्डर देखें");
  a.href = "history.html";
  a.style.cssText = "display:inline-block;text-decoration:none;margin-top:10px;";
  return a;
}

// सारे चालू ऑर्डर स्क्रीन पर बनाओ
function draw() {
  // जो ऑर्डर अब चालू नहीं रहे, उनकी लोकेशन भेजना रोको
  Object.keys(trackers).forEach(function (id) {
    const o = lastOrders.find(function (x) { return x.id === id; });
    if (!o || !isActive(o)) stopLocal(id);
  });

  // सिर्फ चालू ऑर्डर, नया ऊपर
  const active = lastOrders.filter(function (o) { return isActive(o); });
  active.sort(function (a, b) {
    const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.now();
    const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.now();
    return tb - ta;
  });

  box.textContent = "";
  if (active.length === 0) box.appendChild(el("p", "hint", "अभी कोई चालू ऑर्डर नहीं।"));
  active.forEach(function (o) { box.appendChild(makeCard(o)); });
 
}

let firstLoad = true;
let lastSig = "";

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

    const orders = [];
    snap.forEach(function (d) {
      orders.push({ id: d.id, ...d.data() });
    });

    // सिर्फ तभी दोबारा बनाओ जब कुछ ज़रूरी बदला हो (हर लोकेशन अपडेट पर नहीं)
    const sig = JSON.stringify(orders.map(function (o) {
      return [o.id, o.status, o.paymentStatus, o.etaMinutes, !!o.tracking, o.createdAt ? 1 : 0, isStale(o)];
    }));
    if (sig === lastSig) return;
    lastSig = sig;

    lastOrders = orders;
    draw();
  }, function (err) {
    box.textContent = "ऑर्डर नहीं आ पाए (" + err.code + ")।";
  });
});