import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const page = document.body.dataset.page;
const welcome = document.getElementById("welcome");
const info = document.getElementById("info");
const logoutBtn = document.getElementById("logoutBtn");

// देखो कौन लॉगिन है
onAuthStateChanged(auth, async function (user) {
  // लॉगिन नहीं है तो पहले पेज पर भेजो
  if (!user) {
    window.location.href = "index.html";
    return;
  }

  try {
    // डेटाबेस से इसी यूज़र का डेटा लाओ
    const snap = await getDoc(doc(db, "users", user.uid));

    if (!snap.exists()) {
      welcome.textContent = "आपका डेटा नहीं मिला।";
      return;
    }

    const u = snap.data();

    // सेलर कस्टमर वाले पेज पर आ गया हो (या उल्टा), तो सही पेज पर भेजो
    if (page === "seller-home" && u.role !== "seller") {
      window.location.href = "customer-home.html";
      return;
    }
    if (page === "customer-home" && u.role !== "customer") {
      window.location.href = "seller-home.html";
      return;
    }

    welcome.textContent = "नमस्ते, " + u.name + " 🙏";
    if (u.role === "seller") {
      info.textContent = "आपकी रसोई: " + u.shopName;
    } else {
      info.textContent = "आपका पता: " + u.address;
    }

    // फोटो हो तो नाम के ऊपर दिखाओ
    if (u.photo && !document.getElementById("homeAvatar")) {
      const img = document.createElement("img");
      img.id = "homeAvatar";
      img.src = u.photo;
      img.alt = "फोटो";
      img.style.cssText = "width:80px;height:80px;border-radius:50%;object-fit:cover;display:block;margin:0 auto 8px;";
      welcome.parentNode.insertBefore(img, welcome);
    }

    // प्रोफाइल सुधारने का बटन
    if (!document.getElementById("profileLink")) {
      const a = document.createElement("a");
      a.id = "profileLink";
      a.href = "profile.html";
      a.className = "secondary-btn";
      a.style.cssText = "display:inline-block;text-decoration:none;margin:6px 0 12px;";
      a.textContent = "✏️ प्रोफाइल सुधारें";
      info.parentNode.insertBefore(a, info.nextSibling);
    }

    // मदद का बटन
    if (!document.getElementById("helpLink")) {
      const h = document.createElement("a");
      h.id = "helpLink";
      h.href = "help.html";
      h.className = "secondary-btn";
      h.style.cssText = "display:inline-block;text-decoration:none;margin:6px 0 12px 8px;";
      h.textContent = "🆘 मदद";
      const after = document.getElementById("profileLink");
      after.parentNode.insertBefore(h, after.nextSibling);
    }
  } catch (err) {
    welcome.textContent = "कुछ गड़बड़ हो गई। पेज दोबारा खोलें।";
  }
});

// लॉग आउट बटन
logoutBtn.addEventListener("click", async function () {
  await signOut(auth);
  window.location.href = "index.html";
});