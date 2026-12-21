import { auth, db } from "./firebase.js";
import { createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const page = document.body.dataset.page;

// Firebase की एरर को हिंदी में बदलने वाला छोटा हिस्सा
function errorMessage(err) {
  switch (err.code) {
    case "auth/email-already-in-use":
      return "ये ईमेल पहले से रजिस्टर है। लॉगिन करें।";
    case "auth/invalid-email":
      return "ईमेल सही नहीं है।";
    case "auth/weak-password":
      return "पासवर्ड कमज़ोर है। कम से कम 6 अक्षर रखें।";
    case "auth/network-request-failed":
      return "इंटरनेट की दिक्कत है। फिर कोशिश करें।";
    default:
      return "कुछ गड़बड़ हो गई (" + err.code + ")। फिर कोशिश करें।";
  }
}

/* ---------- सेलर और कस्टमर का रजिस्ट्रेशन ---------- */
if (page === "seller" || page === "customer") {
  const form = document.getElementById("regForm");
  const locBtn = document.getElementById("locBtn");
  const locStatus = document.getElementById("locStatus");
  const errorBox = document.getElementById("error");
  const submitBtn = form.querySelector('button[type="submit"]');
  let userGeo = null;

  // लोकेशन अब ज़रूरी है, ये नाम में दिखाओ
  const locLabel = locBtn.previousElementSibling;
  if (locLabel) locLabel.textContent = "लोकेशन (Google Map) *";
  locStatus.textContent = "रजिस्टर करने के लिए लोकेशन ज़रूरी है।";

  // "लोकेशन नहीं मिल रही?" वाला डिब्बा (सिर्फ टेस्टिंग के लिए)
  const manual = document.createElement("details");
  manual.className = "hint";
  manual.innerHTML =
    "<summary>लोकेशन नहीं मिल रही? (सिर्फ टेस्टिंग के लिए)</summary>" +
    '<label for="manualLat">अक्षांश (latitude)</label>' +
    '<input type="text" id="manualLat" placeholder="जैसे: 28.4595">' +
    '<label for="manualLng">देशांतर (longitude)</label>' +
    '<input type="text" id="manualLng" placeholder="जैसे: 77.0266">' +
    '<p class="hint">Google Maps पर जगह पर राइट क्लिक करने पर ऊपर दो नंबर दिखते हैं, उन्हें यहाँ भरें।</p>';
  locStatus.parentNode.insertBefore(manual, locStatus.nextSibling);

  // किसी डिब्बे की वैल्यू लेने का छोटा तरीका
  function val(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : "";
  }

  // लोकेशन बटन
  locBtn.addEventListener("click", function () {
    if (!navigator.geolocation) {
      locStatus.textContent = "आपका ब्राउज़र लोकेशन नहीं देता। नीचे हाथ से भरें।";
      return;
    }
    locStatus.textContent = "लोकेशन ढूँढ रहे हैं...";
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        userGeo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const link = "https://www.google.com/maps?q=" + userGeo.lat + "," + userGeo.lng;
        locStatus.innerHTML = '✅ लोकेशन मिल गई। <a href="' + link + '" target="_blank">Google Map पर देखें</a>';
      },
      function () {
        locStatus.textContent = "लोकेशन नहीं मिली। ब्राउज़र में Allow करें, या नीचे हाथ से भरें।";
      }
    );
  });

  // "रजिस्टर करें" दबाने पर
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    errorBox.textContent = "";

    // लोकेशन तय करो: बटन से मिली, या हाथ से भरी
    let geo = userGeo;
    if (!geo) {
      const lat = parseFloat(val("manualLat"));
      const lng = parseFloat(val("manualLng"));
      if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        geo = { lat: lat, lng: lng };
      }
    }

    const data = {
      role: page,
      name: val("name"),
      shopName: val("shopName"),
      dob: val("dob"),
      mobile: val("mobile"),
      email: val("email"),
      address: val("address"),
      gst: val("gst"),
      fssai: val("fssai"),
      geo: geo
    };
    const password = val("password");
    const password2 = val("password2");

    // ज़रूरी चीज़ें खाली तो नहीं
    if (!data.name) return (errorBox.textContent = "अपना नाम भरें।");
    if (page === "seller" && !data.shopName) return (errorBox.textContent = "रसोई / दुकान का नाम भरें।");
    if (!data.dob) return (errorBox.textContent = "जन्म तारीख चुनें।");
    if (!/^[6-9][0-9]{9}$/.test(data.mobile)) return (errorBox.textContent = "सही 10 अंकों का मोबाइल नंबर भरें।");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return (errorBox.textContent = "सही ईमेल भरें।");
    if (password.length < 6) return (errorBox.textContent = "पासवर्ड कम से कम 6 अक्षर का रखें।");
    if (password !== password2) return (errorBox.textContent = "दोनों पासवर्ड एक जैसे नहीं हैं।");
    if (!data.address) return (errorBox.textContent = "पता भरें।");
    if (!data.geo) return (errorBox.textContent = "लोकेशन ज़रूरी है। '📍 मेरी लोकेशन लें' दबाएँ।");

    // उम्र चेक: जन्म तारीख आज से पहले की हो, सेलर 18+ हो
    const dobDate = new Date(data.dob);
    const today = new Date();
    if (dobDate >= today) return (errorBox.textContent = "जन्म तारीख सही नहीं है।");
    let age = today.getFullYear() - dobDate.getFullYear();
    const m = today.getMonth() - dobDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dobDate.getDate())) age--;
    if (page === "seller" && age < 18) return (errorBox.textContent = "सेलर की उम्र कम से कम 18 साल होनी चाहिए।");

    // Firebase में अकाउंट बनाओ और डेटा सेव करो
    submitBtn.disabled = true;
    submitBtn.textContent = "रजिस्टर हो रहा है...";

    try {
      const cred = await createUserWithEmailAndPassword(auth, data.email, password);

      // ध्यान: पासवर्ड डेटाबेस में नहीं रखते, वो Firebase खुद सुरक्षित रखता है
      await setDoc(doc(db, "users", cred.user.uid), {
        ...data,
        createdAt: serverTimestamp()
      });

      window.location.href = page === "seller" ? "seller-home.html" : "customer-home.html";
    } catch (err) {
      errorBox.textContent = errorMessage(err);
      submitBtn.disabled = false;
      submitBtn.textContent = "रजिस्टर करें";
    }
  });
}