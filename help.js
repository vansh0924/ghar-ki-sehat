import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, addDoc, query, where, onSnapshot, doc, getDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// ===== यहाँ अपनी जानकारी भरो (खाली छोड़ोगे तो वो बटन नहीं दिखेगा) =====
const CONTACT = {
  whatsapp: "",  // 10 अंकों का नंबर, जैसे "9876543210"
  phone: "",     // 10 अंकों का नंबर
  email: "",     // जैसे "help@example.com"
  hours: "रोज़ सुबह 10 से शाम 6 बजे"
};
// =====================================================================

// ===== EmailJS: नई समस्या आने पर आपको ईमेल (खाली छोड़ोगे तो ईमेल नहीं जाएगी) =====
const MAIL = {
  serviceId: "service_9t86qzb",
  templateId: "template_k8zm7uh",  // EmailJS के टेम्पलेट का Template ID
  publicKey: "agEEhSyIK-NgCkaWP"    // EmailJS में Account → General वाली Public Key
};
// ====================================================================================

const OLD_DAYS = 7; // इतने दिन बाद समस्या "पुरानी" मानी जाएगी

function sendMailToOwner(p) {
  if (!MAIL.serviceId || !MAIL.templateId || !MAIL.publicKey || !window.emailjs) return;
  window.emailjs.send(MAIL.serviceId, MAIL.templateId, {
    category: p.category,
    name: p.name,
    role: p.role === "seller" ? "सेलर" : "कस्टमर",
    mobile: p.mobile,
    email: p.email,
    order_code: p.orderCode || "-",
    message: p.message
  }, { publicKey: MAIL.publicKey }).catch(function (e) {
    console.log("ईमेल नहीं गई:", e);
  });
}

// सवाल-जवाब (अपने हिसाब से बदल सकते हो)
const FAQ = [
  {
    roles: ["customer"],
    q: "UPI से पैसे भेजे, पर ऑर्डर में भुगतान की पुष्टि नहीं दिखी। क्या करूँ?",
    a: "भुगतान की पुष्टि सेलर अपने UPI ऐप में पैसा देखकर करती हैं, इसलिए थोड़ा समय लग सकता है।\n" +
       "1. अपने UPI ऐप में लेन-देन का स्क्रीनशॉट रखें (उसमें लेन-देन नंबर और ऑर्डर कोड दिखे)।\n" +
       "2. 'भुगतान कर दिया: सेलर को WhatsApp पर भेजें' बटन से सेलर को स्क्रीनशॉट भेजें।\n" +
       "3. फिर भी हल न हो तो नीचे 'अपनी समस्या बताएँ' में ऑर्डर कोड के साथ लिखें।\n" +
       "अगर पैसे कटे पर सेलर तक नहीं पहुँचे, तो बैंक आम तौर पर कुछ दिनों में खुद लौटा देता है।"
  },
  {
    roles: ["customer"],
    q: "पैसा सीधे सेलर के पास जाता है, तो ऐप क्या करता है?",
    a: "ऐप ऑर्डर को सेलर तक पहुँचाता है और दोनों को स्थिति दिखाता है। UPI या कैश का पैसा सीधे आपके और सेलर के बीच होता है, ऐप उसे अपने पास नहीं रखता। इसलिए पैसे से जुड़ी दिक्कत पहले सेलर से सुलझाएँ, और हल न हो तो हमें बताएँ।"
  },
  {
    roles: ["customer"],
    q: "भुगतान कर दिया, पर सेलर ने ऑर्डर मना कर दिया।",
    a: "सेलर से फोन पर बात करके पैसा वापस माँगें। साथ में UPI का स्क्रीनशॉट और ऑर्डर कोड रखें। ऐप पैसा नहीं रखता, इसलिए वापसी सेलर ही करती हैं। हल न हो तो नीचे 'अपनी समस्या बताएँ' में ऑर्डर कोड के साथ लिखें।"
  },
  {
    roles: ["customer"],
    q: "ऑर्डर भेजा पर सेलर जवाब नहीं दे रही।",
    a: "सेलर के पेज पर ऑर्डर तभी दिखता है जब वो ऐप खोलें। कुछ देर इंतज़ार करें। ऑर्डर कार्ड पर 'सेलर के जवाब का इंतज़ार' दिख रहा हो तो आप उसे रद्द करके दूसरी रसोई से मँगा सकते हैं। अगर आपने UPI से भुगतान कर दिया है तो रद्द करने से पहले सेलर को फोन करें।"
  },
  {
    roles: ["customer"],
    q: "ऑर्डर रद्द कैसे करूँ?",
    a: "'मेरे ऑर्डर' में नया ऑर्डर (जिसे सेलर ने अभी स्वीकार नहीं किया) रद्द किया जा सकता है। स्वीकार होने के बाद रद्द करने के लिए सेलर से सीधे बात करें।"
  },
  {
    roles: ["customer", "seller"],
    q: "मेरा ऑर्डर 'मेरे ऑर्डर' या चालू सूची से गायब क्यों हो गया?",
    a: "जो ऑर्डर 24 घंटे में पूरा नहीं होता, वो चालू सूची से हटकर '📜 पुराने ऑर्डर देखें' में चला जाता है। वहाँ फ़िल्टर में '⌛ समय बीत गए' चुनें। पूरे हुए, मना किए और रद्द किए ऑर्डर भी वहीं मिलते हैं।"
  },
  {
    roles: ["customer"],
    q: "मुझे कोई रसोई नहीं दिख रही।",
    a: "ये तीन वजहें हो सकती हैं:\n" +
       "1. आपके 3 किमी के अंदर आज कोई रसोई नहीं है।\n" +
       "2. आज के दिन किसी ने डिश नहीं रखी।\n" +
       "3. आपकी लोकेशन गलत सेव है। 'प्रोफाइल सुधारें' में जाकर अपनी लोकेशन ठीक करें।"
  },
  {
    roles: ["customer"],
    q: "डिलीवरी करने वाले की लोकेशन नहीं दिख रही।",
    a: "लोकेशन तब दिखती है जब सेलर 'डिलीवरी शुरू करें' दबाएँ। अगर उनके फोन की स्क्रीन बंद हो या ऐप बंद हो, तो लोकेशन रुक सकती है। ऐसे में सेलर को फोन करें।"
  },
  {
    roles: ["customer"],
    q: "खाना कम मिला, गलत मिला या अच्छा नहीं था।",
    a: "पहले सेलर को फोन करके बताएँ। नीचे 'अपनी समस्या बताएँ' में ऑर्डर कोड के साथ लिखेंगे तो हम भी देखेंगे। संभव हो तो खाने की फोटो रखें।"
  },
  {
    roles: ["seller"],
    q: "नया ऑर्डर आने पर बीप या सूचना नहीं मिलती।",
    a: "अभी बीप तभी बजती है जब आपका सेलर पेज खुला हो और आपने 'आवाज़ चालू करें' बटन दबाया हो। फोन लॉक होने या ऐप बंद होने पर सूचना देने वाला हिस्सा बाद में जुड़ेगा। तब तक दिन में ऐप खुला रखें।"
  },
  {
    roles: ["seller"],
    q: "ग्राहक ने UPI से पैसे भेजे बताए, पर मुझे नहीं दिखे।",
    a: "'भुगतान मिल गया' तभी दबाएँ जब आपके UPI ऐप में रकम और नोट में ऑर्डर कोड दिख जाए। पैसा न दिखे तो ग्राहक से लेन-देन का स्क्रीनशॉट माँगें। भुगतान की पुष्टि करने से पहले ऑर्डर मना न करें, क्योंकि पुष्टि के बाद ऑर्डर मना नहीं हो सकता।"
  },
  {
    roles: ["seller"],
    q: "मेरी रसोई ग्राहकों को नहीं दिख रही।",
    a: "जाँचें:\n" +
       "1. आपकी रसोई की लोकेशन सेव है ('प्रोफाइल सुधारें' में देखें)।\n" +
       "2. डिश 'उपलब्ध है' है।\n" +
       "3. डिश आज के दिन के लिए चुनी गई है।\n" +
       "4. ग्राहक आपसे 3 किमी के अंदर है।"
  },
  {
    roles: ["seller"],
    q: "डिलीवरी की लाइव लोकेशन कैसे चालू करूँ?",
    a: "ऑर्डर स्वीकार करने के बाद कार्ड पर '🛵 डिलीवरी शुरू करें (लाइव लोकेशन)' दबाएँ और लोकेशन की अनुमति दें। फिर पेज खुला और फोन की स्क्रीन चालू रखें। डिलीवरी पूरी होने पर 'दे दिया, पूरा हुआ' दबाते ही लोकेशन साझा करना बंद हो जाता है।"
  },
  {
    roles: ["customer", "seller"],
    q: "पासवर्ड भूल गया/गई।",
    a: "पहले पेज पर 'लॉगिन करें' खोलें, ईमेल भरें और 'पासवर्ड भूल गए?' दबाएँ। आपके ईमेल पर लिंक आएगा (स्पैम फ़ोल्डर भी देखें)।"
  },
  {
    roles: ["customer", "seller"],
    q: "अपना नाम, पता, लोकेशन या फोन नंबर कैसे बदलूँ?",
    a: "होम पेज पर '✏️ प्रोफाइल सुधारें' दबाएँ। वहाँ सब बदलकर 'सेव करें' दबाएँ। ईमेल बदली नहीं जा सकती।"
  }
];

const faqBox = document.getElementById("faqBox");
const faqSearch = document.getElementById("faqSearch");
const contactBox = document.getElementById("contactBox");
const form = document.getElementById("helpForm");
const errBox = document.getElementById("hErr");
const okBox = document.getElementById("hOk");
const myReqs = document.getElementById("myReqs");
const backLink = document.getElementById("backLink");
const sendBtn = form.querySelector('button[type="submit"]');

let currentUser = null;
let profile = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// संपर्क के बटन
function showContact() {
  contactBox.textContent = "";
  contactBox.appendChild(el("div", "", "सीधे बात करना चाहें तो:"));

  const row = el("div", "btn-row");
  let any = false;

  if (CONTACT.whatsapp) {
    const text = "नमस्ते, मुझे 'घर की सेहत' ऐप में मदद चाहिए। मेरा नाम " +
      (profile ? profile.name : "") + " है।";
    const a = el("a", "wa-btn", "💬 WhatsApp");
    a.href = "https://wa.me/91" + CONTACT.whatsapp + "?text=" + encodeURIComponent(text);
    a.target = "_blank";
    row.appendChild(a);
    any = true;
  }
  if (CONTACT.phone) {
    const a = el("a", "secondary-btn", "📞 फोन करें");
    a.href = "tel:" + CONTACT.phone;
    a.style.cssText = "display:inline-block;text-decoration:none;";
    row.appendChild(a);
    any = true;
  }
  if (CONTACT.email) {
    const a = el("a", "secondary-btn", "✉️ ईमेल");
    a.href = "mailto:" + CONTACT.email;
    a.style.cssText = "display:inline-block;text-decoration:none;";
    row.appendChild(a);
    any = true;
  }

  if (any) {
    contactBox.appendChild(row);
    if (CONTACT.hours) contactBox.appendChild(el("p", "hint", "समय: " + CONTACT.hours));
  } else {
    contactBox.appendChild(el("p", "hint", "नीचे फॉर्म में अपनी समस्या लिखें, हम जवाब देंगे।"));
  }
}

// सवाल-जवाब दिखाओ (खोज के हिसाब से)
function showFaq() {
  const role = profile ? profile.role : "customer";
  const word = faqSearch.value.trim().toLowerCase();

  faqBox.textContent = "";
  let count = 0;

  FAQ.forEach(function (item) {
    if (!item.roles.includes(role)) return;
    if (word && !(item.q + " " + item.a).toLowerCase().includes(word)) return;

    const d = document.createElement("details");
    d.appendChild(el("summary", "", item.q));
    d.appendChild(el("div", "faq-a", item.a));
    faqBox.appendChild(d);
    count++;
  });

  if (count === 0) {
    faqBox.appendChild(el("p", "hint", "इस नाम का कोई सवाल नहीं मिला। नीचे फॉर्म में अपनी समस्या लिखें।"));
  }
}
faqSearch.addEventListener("input", showFaq);

// भेजी हुई समस्याओं की स्थिति
function statusInfo(r) {
  if (r.status === "closed") return ["✅ हल हुआ", "good"];
  if (r.status === "answered") return ["💬 जवाब आ गया", "good"];
  return ["⏳ आपकी समस्या के लिए हमें खेद है। हमारी टीम जल्द ही आपसे संपर्क करेगी।", ""];
}

// समस्या हल हुई या 7 दिन से पुरानी हो गई?
function isOld(r) {
  if (r.status === "closed") return true;
  return !!(r.createdAt && r.createdAt.seconds &&
    Date.now() / 1000 - r.createdAt.seconds > OLD_DAYS * 86400);
}

function showRequests(snap) {
  const list = [];
  snap.forEach(function (d) {
    const r = { id: d.id, ...d.data() };
    if (r.hiddenByUser) return;  // यूज़र ने हटा दी
    if (isOld(r)) return;        // पुरानी समस्याएँ अलग पेज पर दिखती हैं
    list.push(r);
  });

  list.sort(function (a, b) {
    const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.now();
    const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.now();
    return tb - ta;
  });

  myReqs.textContent = "";
  if (list.length === 0) {
    myReqs.textContent = "कोई चालू समस्या नहीं। पुरानी समस्याएँ नीचे के बटन में हैं।";
    return;
  }

  list.slice(0, 20).forEach(function (r) {
    const card = el("div", "order-card");

    // हटाने का बटन
    const xBtn = el("button", "secondary-btn", "✖ हटाएँ");
    xBtn.type = "button";
    xBtn.style.cssText = "float:right;padding:4px 10px;font-size:13px;";
    xBtn.addEventListener("click", async function () {
      if (!confirm("ये समस्या हटानी है? हटाने के बाद ये आपको नहीं दिखेगी।")) return;
      xBtn.disabled = true;
      try {
        await updateDoc(doc(db, "helpRequests", r.id), { status: "cancelled", hiddenByUser: true });
      } catch (err) {
        alert("हट नहीं पाई (" + err.code + ")");
        xBtn.disabled = false;
      }
    });
    card.appendChild(xBtn);

    card.appendChild(el("div", "dish-title", r.category + (r.orderCode ? " · ऑर्डर " + r.orderCode : "")));

    const st = statusInfo(r);
    const row = el("div", "row");
    row.appendChild(el("span", "pill " + st[1], st[0]));
    card.appendChild(row);

    card.appendChild(el("div", "row", r.message));

    if (r.reply) {
      card.appendChild(el("div", "reply-box", "💬 हमारा जवाब:\n" + r.reply));
    }
    if (r.createdAt && r.createdAt.toDate) {
      card.appendChild(el("div", "hint", r.createdAt.toDate().toLocaleString("hi-IN")));
    }
    myReqs.appendChild(card);
  });
}

// लॉगिन देखकर सब तैयार करो
onAuthStateChanged(auth, async function (user) {
  if (!user) {
    window.location.href = "index.html";
    return;
  }
  currentUser = user;

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) profile = snap.data();
  } catch (err) {
    // प्रोफाइल न मिले तो भी पेज चलेगा
  }

  backLink.href = profile && profile.role === "seller" ? "seller-home.html" : "customer-home.html";
  showContact();
  showFaq();

  const q = query(collection(db, "helpRequests"), where("userId", "==", user.uid));
  onSnapshot(q, showRequests, function (err) {
    myReqs.textContent = "समस्याएँ नहीं आ पाईं (" + err.code + ")।";
  });
});

// समस्या भेजना
form.addEventListener("submit", async function (e) {
  e.preventDefault();
  errBox.textContent = "";
  okBox.textContent = "";
  if (!currentUser || !profile) return;

  const message = document.getElementById("hMsg").value.trim();
  if (message.length < 10) {
    errBox.textContent = "समस्या थोड़ी विस्तार से लिखें (कम से कम 10 अक्षर)।";
    return;
  }
  if (message.length > 1000) {
    errBox.textContent = "समस्या बहुत लंबी है। छोटा करके लिखें।";
    return;
  }

  sendBtn.disabled = true;
  sendBtn.textContent = "भेज रहे हैं...";

  const category = document.getElementById("hCat").value;
  const orderCode = document.getElementById("hOrder").value.trim().toUpperCase();

  try {
    await addDoc(collection(db, "helpRequests"), {
      userId: currentUser.uid,
      role: profile.role || "",
      name: profile.name || "",
      mobile: profile.mobile || "",
      email: profile.email || currentUser.email || "",
      category: category,
      orderCode: orderCode,
      message: message,
      status: "open",
      reply: "",
      createdAt: serverTimestamp()
    });

    // आपको ईमेल से सूचना (अगर EmailJS भरा हो)
    sendMailToOwner({
      name: profile.name || "",
      role: profile.role || "",
      mobile: profile.mobile || "",
      email: profile.email || currentUser.email || "",
      category: category,
      orderCode: orderCode,
      message: message
    });

    form.reset();
    okBox.textContent = "✅ आपकी समस्या हमें मिल गई। जवाब नीचे 'आपकी भेजी हुई समस्याएँ' में दिखेगा।";
  } catch (err) {
    errBox.textContent = "भेज नहीं पाए (" + err.code + ")।";
  }

  sendBtn.disabled = false;
  sendBtn.textContent = "भेजें";
});