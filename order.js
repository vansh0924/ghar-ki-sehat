import { auth, db } from "./firebase.js";
import {
  collection, doc, setDoc, getDoc, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const QR_SECONDS = 300; // QR कितनी देर दिखेगा (5 मिनट)

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// UPI भुगतान का लिंक (फोन में UPI ऐप खुलता है)
export function upiLink(upiId, shopName, amount, note) {
  return "upi://pay?pa=" + upiId +
    "&pn=" + encodeURIComponent(shopName || "रसोई") +
    "&am=" + Number(amount).toFixed(2) +
    "&cu=INR&tn=" + encodeURIComponent(note || "घर की सेहत");
}

// ऑर्डर का फॉर्म खोलो
export async function openOrderForm(dish, seller) {
  const user = auth.currentUser;
  if (!user) return;

  // कस्टमर की अपनी जानकारी
  let me = null;
  try {
    const s = await getDoc(doc(db, "users", user.uid));
    if (s.exists()) me = s.data();
  } catch (err) {
    // नीचे संभालेंगे
  }
  if (!me) {
    alert("आपकी प्रोफाइल नहीं मिली। पेज रिफ्रेश करें।");
    return;
  }

  const canDeliver = !!(seller && seller.delivers3km);
  const upiId = seller && seller.upiId ? seller.upiId : "";

  const overlay = el("div", "overlay");
  const sheet = el("div", "sheet");
  overlay.appendChild(sheet);
  document.body.appendChild(overlay);

  let timerId = null;
  let unsub = null;

  // टाइमर और ऑर्डर की निगरानी बंद करो
  function cleanup() {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (unsub) { unsub(); unsub = null; }
  }

  function close() {
    cleanup();
    overlay.remove();
  }
  overlay.addEventListener("click", function (e) {
    if (e.target === overlay) close();
  });

  sheet.innerHTML =
    '<h3 id="oTitle"></h3>' +
    '<p class="hint" id="oShop"></p>' +

    '<label for="oQty">कितनी (संख्या)</label>' +
    '<input type="number" id="oQty" min="1" max="20" value="1">' +

    '<label>कैसे लेंगे?</label>' +
    '<label class="opt"><input type="radio" name="oMode" value="takeaway"> 🚶 टेक-अवे (खुद जाकर लूँगा/लूँगी)</label>' +
    '<label class="opt"><input type="radio" name="oMode" value="delivery"> 🛵 डिलीवरी (घर पर)</label>' +
    '<p class="hint" id="oNoDel"></p>' +

    '<div id="oAddrBox">' +
    '<label for="oAddr">डिलीवरी का पता</label>' +
    '<textarea id="oAddr" rows="2"></textarea>' +
    '</div>' +

    '<label for="oNote">सेलर के लिए संदेश (वैकल्पिक)</label>' +
    '<input type="text" id="oNote" placeholder="जैसे: कम तीखा">' +

    '<label>भुगतान कैसे करेंगे?</label>' +
    '<label class="opt"><input type="radio" name="oPay" value="cash"> 💵 लेते समय दूँगा/दूँगी (कैश या UPI)</label>' +
    '<label class="opt" id="oUpiRow"><input type="radio" name="oPay" value="upi"> 📱 अभी UPI से</label>' +
    '<p class="hint">UPI की पुष्टि सेलर अपने UPI ऐप में पैसा देखकर करेंगी।</p>' +

    '<div class="total-line" id="oTotal"></div>' +
    '<p class="error" id="oErr"></p>' +
    '<div class="btn-row">' +
    '<button type="button" class="primary-btn" id="oSend" style="flex:1">ऑर्डर भेजें</button>' +
    '<button type="button" class="secondary-btn" id="oCancel">रद्द करें</button>' +
    '</div>';

  function q(id) { return sheet.querySelector("#" + id); }

  q("oTitle").textContent = "🟢 " + dish.name + " — ₹" + dish.price;
  q("oShop").textContent = "🏠 " + (dish.shopName || "रसोई");

  const qtyInput = q("oQty");
  const addrBox = q("oAddrBox");
  const addr = q("oAddr");
  addr.value = me.address || "";

  const delRadio = sheet.querySelector('input[name="oMode"][value="delivery"]');
  const takeRadio = sheet.querySelector('input[name="oMode"][value="takeaway"]');
  const cashRadio = sheet.querySelector('input[name="oPay"][value="cash"]');

  if (canDeliver) {
    delRadio.checked = true;
  } else {
    takeRadio.checked = true;
    delRadio.disabled = true;
    q("oNoDel").textContent = "ये रसोई अभी सिर्फ टेक-अवे देती है।";
  }
  cashRadio.checked = true;
  if (!upiId) q("oUpiRow").style.display = "none";

  function mode() { return sheet.querySelector('input[name="oMode"]:checked').value; }
  function pay() { return sheet.querySelector('input[name="oPay"]:checked').value; }
  function qty() { return parseInt(qtyInput.value, 10) || 0; }

  function refresh() {
    addrBox.style.display = mode() === "delivery" ? "" : "none";
    q("oTotal").textContent = "कुल: ₹" + Math.round(qty() * dish.price * 100) / 100;
  }
  sheet.addEventListener("change", refresh);
  qtyInput.addEventListener("input", refresh);
  refresh();

  q("oCancel").addEventListener("click", close);

  // "ऑर्डर भेजें" दबाने पर
  q("oSend").addEventListener("click", async function () {
    const errBox = q("oErr");
    errBox.textContent = "";

    const n = qty();
    if (n < 1 || n > 20) { errBox.textContent = "संख्या 1 से 20 के बीच रखें।"; return; }
    const m = mode();
    const address = addr.value.trim();
    if (m === "delivery" && !address) { errBox.textContent = "डिलीवरी का पता भरें।"; return; }

    const sendBtn = q("oSend");
    sendBtn.disabled = true;
    sendBtn.textContent = "भेज रहे हैं...";

    const payment = pay();

    // ऑर्डर का आईडी पहले बनाओ, उसी से 5 अक्षर का कोड निकालो
    const ref = doc(collection(db, "orders"));
    const code = ref.id.slice(0, 5).toUpperCase();

    const order = {
      code: code,
      customerId: user.uid,
      customerName: me.name || "",
      customerMobile: me.mobile || "",
      sellerId: dish.sellerId,
      shopName: dish.shopName || "",
      upiId: payment === "upi" ? upiId : "",
      dishId: dish.id,
      dishName: dish.name,
      price: dish.price,
      qty: n,
      total: Math.round(n * dish.price * 100) / 100,
      mode: m,
      address: m === "delivery" ? address : "",
      note: q("oNote").value.trim(),
      payment: payment,
      paymentStatus: "pending",
      status: "new",
      etaMinutes: null,
      createdAt: serverTimestamp()
    };

    try {
      await setDoc(ref, order);
      showDone(order, ref);
    } catch (err) {
      errBox.textContent = "ऑर्डर नहीं जा पाया (" + err.code + ")।";
      sendBtn.disabled = false;
      sendBtn.textContent = "ऑर्डर भेजें";
    }
  });

  // ऑर्डर जाने के बाद वाली स्क्रीन
  function showDone(order, ref) {
    sheet.innerHTML = "";
    sheet.appendChild(el("h3", "", "✅ ऑर्डर भेज दिया"));
    sheet.appendChild(el("p", "", (order.shopName || "रसोई") +
      " को आपका ऑर्डर अपने आप पहुँच गया है। वो स्वीकार करके बताएँगी कि कितनी देर में मिलेगा। स्थिति 'मेरे ऑर्डर' में दिखेगी।"));
    sheet.appendChild(el("p", "hint", "ऑर्डर कोड: " + order.code + " · " +
      order.qty + " × " + order.dishName + " = ₹" + order.total));

    if (order.payment === "upi") {
      const box = el("div", "order-card");
      box.appendChild(el("div", "total-line", "📱 UPI से ₹" + order.total + " भेजें"));
      box.appendChild(el("p", "hint", "UPI ID: " + order.upiId));

      // QR, बटन और टाइमर यहाँ बदलते रहेंगे
      const payArea = el("div");
      box.appendChild(payArea);

      box.appendChild(el("p", "hint",
        "भुगतान की पुष्टि सेलर अपने UPI ऐप में पैसा और कोड " + order.code + " देखकर करेंगी।"));
      sheet.appendChild(box);

      function stopTimer() {
        if (timerId) { clearInterval(timerId); timerId = null; }
      }

      // QR और टाइमर दिखाओ
      function showQr() {
        stopTimer();
        payArea.textContent = "";

        const link = upiLink(order.upiId, order.shopName, order.total, "GKS " + order.code);

        const a = el("a", "secondary-btn", "UPI ऐप खोलें (फोन में)");
        a.href = link;
        a.style.cssText = "display:inline-block;text-decoration:none;";
        payArea.appendChild(a);

        const qrBox = el("div", "qr-box");
        payArea.appendChild(qrBox);
        if (window.QRCode) {
          new window.QRCode(qrBox, { text: link, width: 180, height: 180 });
        }

        const timerText = el("p", "hint");
        payArea.appendChild(timerText);

        let left = QR_SECONDS;
        function tick() {
          const mm = Math.floor(left / 60);
          const ss = String(left % 60).padStart(2, "0");
          timerText.textContent = "⏱️ ये QR " + mm + ":" + ss + " में हट जाएगा";
          if (left <= 0) {
            stopTimer();
            showExpired();
            return;
          }
          left--;
        }
        tick();
        timerId = setInterval(tick, 1000);
      }

      // समय पूरा होने पर
      function showExpired() {
        payArea.textContent = "";
        payArea.appendChild(el("p", "hint",
          "⏱️ QR का समय पूरा हो गया। अगर आप भुगतान कर चुके हैं तो सेलर की पुष्टि का इंतज़ार करें। अभी नहीं किया हो तो QR फिर से दिखाएँ।"));
        const again = el("button", "secondary-btn", "🔄 QR फिर से दिखाएँ");
        again.type = "button";
        again.addEventListener("click", showQr);
        payArea.appendChild(again);
      }

      showQr();

      // सेलर पुष्टि करे या ऑर्डर रुक जाए, तो QR अपने आप हटाओ
      unsub = onSnapshot(ref, function (snap) {
        const d = snap.data();
        if (!d) return;
        if (d.paymentStatus === "received") {
          stopTimer();
          payArea.textContent = "";
          payArea.appendChild(el("p", "total-line", "✅ भुगतान की पुष्टि हो गई, धन्यवाद!"));
        } else if (d.status === "rejected" || d.status === "cancelled") {
          stopTimer();
          payArea.textContent = "";
          payArea.appendChild(el("p", "hint", "ये ऑर्डर आगे नहीं बढ़ा, इसलिए भुगतान की ज़रूरत नहीं है।"));
        }
      });
    } else {
      sheet.appendChild(el("p", "total-line", "💵 ₹" + order.total + " लेते समय दें (कैश या UPI)"));
    }

    const closeBtn = el("button", "secondary-btn", "बंद करें");
    closeBtn.type = "button";
    closeBtn.style.marginTop = "10px";
    closeBtn.addEventListener("click", close);
    sheet.appendChild(closeBtn);
  }
}