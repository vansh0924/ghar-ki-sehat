import { auth, db } from "./firebase.js";
import {
  collection, doc, setDoc, getDoc, updateDoc, onSnapshot, serverTimestamp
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

// WhatsApp की चैट का लिंक (संदेश पहले से लिखा हुआ)
function waLink(mobile, text) {
  return "https://wa.me/91" + mobile + "?text=" + encodeURIComponent(text);
}

// सेलर को भेजने वाला संदेश
function proofText(order, code) {
  const lines = [
    "🧾 घर की सेहत ऐप: UPI भुगतान की सूचना",
    "",
    "ऑर्डर कोड: #" + code,
    "रसोई: " + (order.shopName || ""),
    "",
    "🍽️ " + order.qty + " × " + order.dishName + " (₹" + order.price + " प्रति)",
    "💰 कुल भुगतान: ₹" + order.total + " (UPI)",
    "📝 UPI नोट में लिखा कोड: GKS " + code,
    order.mode === "delivery"
      ? "🛵 डिलीवरी का पता: " + order.address
      : "🚶 टेक-अवे (मैं खुद आकर लूँगा/लूँगी)"
  ];
  if (order.note) lines.push("💬 संदेश: " + order.note);
  lines.push("");
  lines.push("👤 ऐप में दर्ज नाम: " + (order.customerName || ""));
  lines.push("📞 ऐप में दर्ज मोबाइल: " + (order.customerMobile || ""));
  lines.push("");
  lines.push("ℹ️ ये WhatsApp मैसेज किसी और नंबर से आए, या UPI में पैसा भेजने वाले का नाम अलग दिखे, तब भी ऑर्डर ऊपर लिखे नाम और ऐप वाले मोबाइल नंबर का ही है।");
  lines.push("");
  lines.push("भुगतान का स्क्रीनशॉट साथ में है। कृपया अपने UPI ऐप में रकम और कोड देखकर, ऐप में 'भुगतान मिल गया' दबाएँ।");
  return lines.join("\n");
}

// स्क्रीनशॉट (अगर चुना हो) शेयर करो, वरना सेलर की WhatsApp चैट खोलो
async function sendProof(order, code, file, msgBox) {
  msgBox.textContent = "";
  const text = proofText(order, code);

  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: text });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return; // ग्राहक ने खुद रद्द किया
    }
  }

  if (!order.sellerMobile) {
    msgBox.textContent = "सेलर का नंबर नहीं मिला। सेलर से सीधे बात करें या मदद केंद्र में बताएँ।";
    return;
  }
  window.open(waLink(order.sellerMobile, text), "_blank");
  msgBox.textContent = "WhatsApp में अपना भुगतान का स्क्रीनशॉट जोड़कर भेज दें।";
}

// भुगतान वाला हिस्सा: QR, टाइमर, और WhatsApp से बताने का बटन
function payPanel(order, parent) {
  const code = order.code || order.id.slice(0, 5).toUpperCase();
  const link = upiLink(order.upiId, order.shopName, order.total, "GKS " + code);

  const infoLine = el("p", "hint");
  const qrArea = el("div");
  const proofArea = el("div");
  const finalArea = el("div");
  parent.appendChild(infoLine);
  parent.appendChild(qrArea);
  parent.appendChild(proofArea);
  parent.appendChild(finalArea);

  let timerId = null;
  let unsub = null;
  let payStatus = order.paymentStatus || "pending";

  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }

  function cleanup() {
    stopTimer();
    if (unsub) { unsub(); unsub = null; }
  }

  // QR और टाइमर
  function showQr() {
    stopTimer();
    qrArea.textContent = "";

    const a = el("a", "secondary-btn", "UPI ऐप खोलें (फोन में)");
    a.href = link;
    a.style.cssText = "display:inline-block;text-decoration:none;";
    qrArea.appendChild(a);

    const qrBox = el("div", "qr-box");
    qrArea.appendChild(qrBox);
    if (window.QRCode) {
      new window.QRCode(qrBox, { text: link, width: 180, height: 180 });
    }

    const timerText = el("p", "hint");
    qrArea.appendChild(timerText);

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

  function showExpired() {
    qrArea.textContent = "";
    qrArea.appendChild(el("p", "hint", "⏱️ QR का समय पूरा हो गया। भुगतान नहीं किया हो तो QR फिर से दिखाएँ।"));
    const again = el("button", "secondary-btn", "🔄 QR फिर से दिखाएँ");
    again.type = "button";
    again.addEventListener("click", showQr);
    qrArea.appendChild(again);
  }

  showQr();

  // भुगतान के बाद: WhatsApp से सेलर को बताओ
  proofArea.appendChild(el("p", "hint",
    "भुगतान करने के बाद नीचे का बटन दबाएँ। WhatsApp खुलेगा और संदेश पहले से लिखा मिलेगा।"));
  proofArea.appendChild(el("label", "", "भुगतान का स्क्रीनशॉट (वैकल्पिक)"));

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  proofArea.appendChild(fileInput);

  const sendBtn = el("button", "primary-btn", "✅ भुगतान कर दिया: सेलर को WhatsApp पर भेजें");
  sendBtn.type = "button";
  proofArea.appendChild(sendBtn);

  const msgBox = el("p", "hint");
  proofArea.appendChild(msgBox);

  const copyBtn = el("button", "secondary-btn", "📋 संदेश कॉपी करें");
  copyBtn.type = "button";
  copyBtn.style.marginTop = "8px";
  copyBtn.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(proofText(order, code));
      msgBox.textContent = "संदेश कॉपी हो गया। WhatsApp की चैट में चिपका दें।";
    } catch (e) {
      msgBox.textContent = "कॉपी नहीं हो पाया। संदेश हाथ से लिखकर भेज दें।";
    }
  });
  proofArea.appendChild(copyBtn);

  sendBtn.addEventListener("click", function () {
    // "ग्राहक ने भुगतान बताया" दर्ज करो (पुष्टि फिर भी सेलर ही करेगी)
    if (payStatus === "pending") {
      updateDoc(doc(db, "orders", order.id), { paymentStatus: "claimed", claimedAt: serverTimestamp() })
        .catch(function () {});
    }
    sendProof(order, code, fileInput.files[0], msgBox);
  });

  // आख़िरी स्थिति दिखाओ और सब बंद करो
  function finish(title, note) {
    cleanup();
    infoLine.textContent = "";
    qrArea.textContent = "";
    proofArea.textContent = "";
    finalArea.textContent = "";
    finalArea.appendChild(el("p", "total-line", title));
    if (note) finalArea.appendChild(el("p", "hint", note));
  }

  // ऑर्डर की ताज़ा हालत देखते रहो
  unsub = onSnapshot(doc(db, "orders", order.id), function (snap) {
    const d = snap.data();
    if (!d) return;
    payStatus = d.paymentStatus || "pending";

    if (d.paymentStatus === "received") {
      finish("✅ भुगतान की पुष्टि हो गई, धन्यवाद!", "");
      return;
    }
    if (d.status === "rejected" || d.status === "cancelled") {
      finish("❌ ये ऑर्डर आगे नहीं बढ़ा",
        "अगर आपने भुगतान कर दिया है तो सेलर से बात करें या मदद केंद्र में बताएँ, ताकि पैसा वापस मिल सके।");
      return;
    }

    let line = d.status === "new"
      ? "⏳ सेलर ने अभी स्वीकार नहीं किया है। भुगतान आप अभी भी कर सकते हैं।"
      : "✅ सेलर ने स्वीकार किया: लगभग " + d.etaMinutes + " मिनट में " +
        (d.mode === "delivery" ? "पहुँचेगा" : "तैयार होगा");
    if (payStatus === "claimed") line += "  ·  आपने भुगतान बताया, सेलर की पुष्टि बाकी है।";
    infoLine.textContent = line;
  });

  return cleanup;
}

// ऑर्डर का फॉर्म खोलो
export async function openOrderForm(dish, seller, opts) {
  const user = auth.currentUser;
  if (!user) return;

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
  const sellerMobile = seller && seller.mobile ? seller.mobile : "";

  const overlay = el("div", "overlay");
  const sheet = el("div", "sheet");
  overlay.appendChild(sheet);
  document.body.appendChild(overlay);

  let panelCleanup = null;

  function close() {
    if (panelCleanup) { panelCleanup(); panelCleanup = null; }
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
    '<p class="hint">UPI का पैसा सीधे सेलर के पास जाता है। अगर सेलर ऑर्डर मना कर दे, तो पैसा वापस सेलर से माँगना होगा।</p>' +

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
    if (opts && opts.qty) qtyInput.value = String(Math.min(20, Math.max(1, opts.qty)));
  if (opts && opts.note) q("oNote").value = opts.note;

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
      customerGeo: me.geo || null,
      sellerId: dish.sellerId,
      sellerMobile: sellerMobile,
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
      showDone(Object.assign({ id: ref.id }, order));
    } catch (err) {
      errBox.textContent = "ऑर्डर नहीं जा पाया (" + err.code + ")।";
      sendBtn.disabled = false;
      sendBtn.textContent = "ऑर्डर भेजें";
    }
  });

  // ऑर्डर जाने के बाद वाली स्क्रीन
  function showDone(order) {
    sheet.innerHTML = "";
    sheet.appendChild(el("h3", "", "✅ ऑर्डर भेज दिया"));
    sheet.appendChild(el("p", "", (order.shopName || "रसोई") +
      " को आपका ऑर्डर अपने आप पहुँच गया है। स्थिति 'मेरे ऑर्डर' में दिखेगी।"));
    sheet.appendChild(el("p", "hint", "ऑर्डर कोड: " + order.code + " · " +
      order.qty + " × " + order.dishName + " = ₹" + order.total));

    if (order.payment === "upi") {
      const box = el("div", "order-card");
      box.appendChild(el("div", "total-line", "📱 UPI से ₹" + order.total + " भेजें"));
      box.appendChild(el("p", "hint", "UPI ID: " + order.upiId));
      sheet.appendChild(box);
      panelCleanup = payPanel(order, box);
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

// पहले से दिए गए ऑर्डर का भुगतान वाला QR दोबारा खोलो
export function openPayment(order) {
  const code = order.code || order.id.slice(0, 5).toUpperCase();

  const overlay = el("div", "overlay");
  const sheet = el("div", "sheet");
  overlay.appendChild(sheet);
  document.body.appendChild(overlay);

  let panelCleanup = null;

  function close() {
    if (panelCleanup) { panelCleanup(); panelCleanup = null; }
    overlay.remove();
  }
  overlay.addEventListener("click", function (e) {
    if (e.target === overlay) close();
  });

  sheet.appendChild(el("h3", "", "📱 UPI से भुगतान"));
  sheet.appendChild(el("p", "hint", "ऑर्डर कोड: " + code + " · " +
    order.qty + " × " + order.dishName + " = ₹" + order.total));
  sheet.appendChild(el("p", "hint", "UPI ID: " + order.upiId));

  const box = el("div");
  sheet.appendChild(box);
  panelCleanup = payPanel(order, box);

  const closeBtn = el("button", "secondary-btn", "बंद करें");
  closeBtn.type = "button";
  closeBtn.style.marginTop = "10px";
  closeBtn.addEventListener("click", close);
  sheet.appendChild(closeBtn);
}