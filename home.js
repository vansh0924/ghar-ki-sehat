import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const page = document.body.dataset.page;
const welcome = document.getElementById("welcome");
const info = document.getElementById("info");
const logoutBtn = document.getElementById("logoutBtn");

onAuthStateChanged(auth, async function (user) {
  // लॉगिन नहीं है तो पहले पेज पर भेजो
  if (!user) {
    window.location.href = "index.html";
    return;
  }

  try {
    const snap = await getDoc(doc(db, "users", user.uid));

    if (!snap.exists()) {
      welcome.textContent = "डेटा नहीं मिला";
      return;
    }

    const u = snap.data();

    // गलत पेज पर आ गए हों तो सही पेज पर भेजो
    if (page === "seller-home" && u.role !== "seller") {
      window.location.href = "customer-home.html";
      return;
    }
    if (page === "customer-home" && u.role !== "customer") {
      window.location.href = "seller-home.html";
      return;
    }

    welcome.textContent = "नमस्ते, " + u.name + " 🙏";
    info.textContent = u.role === "seller"
      ? "🏠 आपकी रसोई: " + u.shopName
      : "📍 आपका पता: " + u.address;

    // फोटो हो तो "मेरा खाता" में दिखाओ
    if (u.photo && !document.getElementById("homeAvatar")) {
      const img = document.createElement("img");
      img.id = "homeAvatar";
      img.src = u.photo;
      img.alt = "फोटो";
      img.style.cssText = "width:80px;height:80px;border-radius:50%;object-fit:cover;display:block;margin:0 auto 8px;";
      info.parentNode.insertBefore(img, info);
    }
  } catch (err) {
    welcome.textContent = "कुछ गड़बड़ हुई";
  }
});

// लॉग आउट बटन
logoutBtn.addEventListener("click", async function () {
  await signOut(auth);
  window.location.href = "index.html";
});