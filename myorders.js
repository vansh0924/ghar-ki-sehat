import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot, updateDoc, doc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { upiLink } from "./order.js";

const box = document.getElementById("myOrders");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// स्थिति को हिंदी में बदलो
function statusText(o) {
  switch (o.status) {
    case "new": return ["⏳ सेलर के जवाब का इंतज़ार है", ""];
    case "accepted":
      return ["✅ स्वीकार हो गया: लगभग " + o.etaMinutes + " मिनट में " +
        (o.mode === "delivery" ? "पहुँचेगा" : "तैयार होगा"), "good"];
    case "ready":
      return [o.mode === "delivery" ? "🍱 तैयार है, जल्द पहुँचेगा" : "🍱 तैयार है, आकर ले जाएँ", "good"];
    case "delivered": return ["✔️ पूरा हुआ", "good"];
    case "rejected": return ["❌ सेलर ने ये ऑर्डर नहीं लिया", "bad"];
    case "cancelled": return ["🚫 आपने रद्द किया", "bad"];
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

  // भुगतान की स्थिति (पुष्टि सिर्फ सेलर करती है)
  const live = o.status === "new" || o.status === "accepted" || o.status === "ready" || o.status === "delivered";
  if (o.paymentStatus === "received") {
    card.appendChild(el("div", "row", "✅ भुगतान की पुष्टि हो गई"));
  } else if (live) {
    if (o.payment === "upi") {
      card.appendChild(el("div", "row", "📱 UPI: सेलर पैसा देखकर पुष्टि करेंगी"));
      if (o.status !== "delivered") {
        const a = el("a", "secondary-btn", "UPI ऐप खोलें");
        a.href = upiLink(o.upiId, o.shopName, o.total, "GKS " + code);
        a.style.cssText = "display:inline-block;text-decoration:none;margin-top:6px;";
        card.appendChild(a);
      }
    } else {
      card.appendChild(el("div", "row", "💵 ₹" + o.total + " लेते समय दें (कैश या UPI)"));
    }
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
      if (!confirm("क्या ऑर्डर रद्द करना है?")) return;
      cancel.disabled = true;
      await updateDoc(doc(db, "orders", o.id), { status: "cancelled" });
    });
    card.appendChild(cancel);
  }

  return card;
}

onAuthStateChanged(auth, function (user) {
  if (!user) return; // लॉगिन न हो तो home.js पहले पेज पर भेज देगा

  const q = query(collection(db, "orders"), where("customerId", "==", user.uid));
  onSnapshot(q, function (snap) {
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

    box.textContent = "";
    if (orders.length === 0) {
      box.textContent = "अभी कोई ऑर्डर नहीं।";
      return;
    }
    orders.slice(0, 20).forEach(function (o) {
      box.appendChild(makeCard(o));
    });
  }, function (err) {
    box.textContent = "ऑर्डर नहीं आ पाए (" + err.code + ")।";
  });
});