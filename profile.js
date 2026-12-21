import { auth, db } from "./firebase.js";
import { onAuthStateChanged, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  doc, getDoc, updateDoc, setDoc, collection, query, where, getDocs
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const form = document.getElementById("profileForm");
const errorBox = document.getElementById("error");
const okBox = document.getElementById("okMsg");
const saveBtn = form.querySelector('button[type="submit"]');
const avatar = document.getElementById("avatar");
const photoInput = document.getElementById("photoInput");
const removePhotoBtn = document.getElementById("removePhoto");
const locStatus = document.getElementById("locStatus");
const locBtn = document.getElementById("locBtn");
const manualBtn = document.getElementById("manualBtn");
const resetPwBtn = document.getElementById("resetPwBtn");
const pwMsg = document.getElementById("pwMsg");
const backLink = document.getElementById("backLink");

let currentUser = null;
let profile = null;
let geo = null;
let photo = "";

function val(id) {
  return document.getElementById(id).value.trim();
}

// लोकेशन को लगभग 100 मीटर तक मोटा करो (सेलर की पब्लिक जानकारी के लिए)
function roughGeo(g) {
  if (!g) return null;
  return {
    lat: Math.round(g.lat * 1000) / 1000,
    lng: Math.round(g.lng * 1000) / 1000
  };
}

// लोकेशन की हालत दिखाओ
function showGeo() {
  if (!geo) {
    locStatus.textContent = "⚠️ लोकेशन अभी सेव नहीं है।";
    return;
  }
  const link = "https://www.google.com/maps?q=" + geo.lat + "," + geo.lng;
  locStatus.innerHTML =
    "📍 लोकेशन: " + geo.lat.toFixed(5) + ", " + geo.lng.toFixed(5) +
    ' — <a href="' + link + '" target="_blank">Google Map पर देखें</a>';
}

// फोटो दिखाओ या छिपाओ
function showPhoto() {
  if (photo) {
    avatar.src = photo;
    avatar.style.display = "block";
    removePhotoBtn.style.display = "inline-block";
  } else {
    avatar.style.display = "none";
    removePhotoBtn.style.display = "none";
  }
}

// फोटो को छोटा करने वाला हिस्सा
function compressImage(file, maxSize, quality) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = function () {
      const img = new Image();
      img.onerror = reject;
      img.onload = function () {
        let w = img.width;
        let h = img.height;
        if (w >= h && w > maxSize) {
          h = Math.round((h * maxSize) / w);
          w = maxSize;
        } else if (h > w && h > maxSize) {
          w = Math.round((w * maxSize) / h);
          h = maxSize;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// लॉगिन देखकर प्रोफाइल भरो
onAuthStateChanged(auth, async function (user) {
  if (!user) {
    window.location.href = "index.html";
    return;
  }
  currentUser = user;

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (!snap.exists()) {
      errorBox.textContent = "आपका डेटा नहीं मिला।";
      return;
    }
    profile = snap.data();

    backLink.href = profile.role === "seller" ? "seller-home.html" : "customer-home.html";

    // सेलर वाले डिब्बे सिर्फ सेलर को दिखाओ
    document.querySelectorAll('[data-role="seller"]').forEach(function (el) {
      el.style.display = profile.role === "seller" ? "" : "none";
    });

    document.getElementById("name").value = profile.name || "";
    document.getElementById("shopName").value = profile.shopName || "";
    document.getElementById("dob").value = profile.dob || "";
    document.getElementById("mobile").value = profile.mobile || "";
    document.getElementById("email").value = profile.email || user.email || "";
    document.getElementById("address").value = profile.address || "";
    document.getElementById("gst").value = profile.gst || "";
    document.getElementById("fssai").value = profile.fssai || "";

    geo = profile.geo || null;
    photo = profile.photo || "";
    showGeo();
    showPhoto();
  } catch (err) {
    errorBox.textContent = "प्रोफाइल नहीं आ पाई (" + err.code + ")।";
  }
});

// अभी की जगह लेना
locBtn.addEventListener("click", function () {
  if (!navigator.geolocation) {
    locStatus.textContent = "आपका ब्राउज़र लोकेशन नहीं देता। नीचे हाथ से भरें।";
    return;
  }
  locStatus.textContent = "लोकेशन ढूँढ रहे हैं...";
  navigator.geolocation.getCurrentPosition(
    function (pos) {
      geo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      showGeo();
      okBox.textContent = "लोकेशन चुन ली। नीचे 'सेव करें' दबाएँ।";
    },
    function () {
      locStatus.textContent = "लोकेशन नहीं मिली। ब्राउज़र में Allow करें, या नीचे हाथ से भरें।";
    }
  );
});

// हाथ से लोकेशन लगाना (सिर्फ टेस्टिंग)
manualBtn.addEventListener("click", function () {
  const lat = parseFloat(val("manualLat"));
  const lng = parseFloat(val("manualLng"));
  if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    locStatus.textContent = "अक्षांश और देशांतर सही भरें (जैसे 28.4595 और 77.0266)।";
    return;
  }
  geo = { lat: lat, lng: lng };
  showGeo();
  okBox.textContent = "लोकेशन चुन ली। नीचे 'सेव करें' दबाएँ।";
});

// फोटो चुनना
photoInput.addEventListener("change", async function () {
  const file = photoInput.files[0];
  if (!file) return;
  try {
    photo = await compressImage(file, 400, 0.65);
    showPhoto();
    okBox.textContent = "फोटो चुन ली। नीचे 'सेव करें' दबाएँ।";
  } catch (err) {
    errorBox.textContent = "ये फोटो पढ़ी नहीं जा सकी। दूसरी चुनें।";
  }
});

removePhotoBtn.addEventListener("click", function () {
  photo = "";
  photoInput.value = "";
  showPhoto();
  okBox.textContent = "फोटो हटा दी। नीचे 'सेव करें' दबाएँ।";
});

// पासवर्ड बदलने का लिंक
resetPwBtn.addEventListener("click", async function () {
  pwMsg.textContent = "";
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    pwMsg.textContent = "लिंक आपके ईमेल पर भेज दिया है। स्पैम फ़ोल्डर भी देखें।";
  } catch (err) {
    pwMsg.textContent = "लिंक नहीं भेज पाए (" + err.code + ")।";
  }
});

// सेव करना
form.addEventListener("submit", async function (e) {
  e.preventDefault();
  errorBox.textContent = "";
  okBox.textContent = "";
  if (!currentUser || !profile) return;

  const isSeller = profile.role === "seller";
  const data = {
    name: val("name"),
    dob: val("dob"),
    mobile: val("mobile"),
    address: val("address"),
    geo: geo,
    photo: photo
  };
  if (isSeller) {
    data.shopName = val("shopName");
    data.gst = val("gst");
    data.fssai = val("fssai");
  }

  if (!data.name) return (errorBox.textContent = "अपना नाम भरें।");
  if (isSeller && !data.shopName) return (errorBox.textContent = "रसोई / दुकान का नाम भरें।");
  if (!data.dob) return (errorBox.textContent = "जन्म तारीख चुनें।");
  if (!/^[6-9][0-9]{9}$/.test(data.mobile)) return (errorBox.textContent = "सही 10 अंकों का मोबाइल नंबर भरें।");
  if (!data.address) return (errorBox.textContent = "पता भरें।");
  if (!data.geo) return (errorBox.textContent = "लोकेशन ज़रूरी है।");

  const dobDate = new Date(data.dob);
  const today = new Date();
  if (dobDate >= today) return (errorBox.textContent = "जन्म तारीख सही नहीं है।");
  let age = today.getFullYear() - dobDate.getFullYear();
  const m = today.getMonth() - dobDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dobDate.getDate())) age--;
  if (isSeller && age < 18) return (errorBox.textContent = "सेलर की उम्र कम से कम 18 साल होनी चाहिए।");

  saveBtn.disabled = true;
  saveBtn.textContent = "सेव हो रहा है...";

  try {
    await updateDoc(doc(db, "users", currentUser.uid), data);

    if (isSeller) {
      // कस्टमर को दिखने वाली पब्लिक जानकारी भी बदलो
      await setDoc(doc(db, "sellers", currentUser.uid), {
        shopName: data.shopName,
        sellerName: data.name,
        geo: roughGeo(data.geo),
        photo: data.photo
      }, { merge: true });

      // नाम बदला हो तो पुरानी डिशों में भी नया नाम डालो
      if (data.shopName !== (profile.shopName || "") || data.name !== (profile.name || "")) {
        const dishSnap = await getDocs(query(collection(db, "dishes"), where("sellerId", "==", currentUser.uid)));
        await Promise.all(dishSnap.docs.map(function (d) {
          return updateDoc(d.ref, { shopName: data.shopName, sellerName: data.name });
        }));
      }
    }

    profile = { ...profile, ...data };
    okBox.textContent = "✅ प्रोफाइल सेव हो गई।";
  } catch (err) {
    errorBox.textContent = "सेव नहीं हुई (" + err.code + ")।";
  }

  saveBtn.disabled = false;
  saveBtn.textContent = "सेव करें";
});