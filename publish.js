import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, getDoc, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

let currentUser = null;
let locStatus = null;

// लोकेशन को लगभग 100 मीटर तक मोटा करो (प्राइवेसी के लिए)
function roughGeo(geo) {
  if (!geo) return null;
  return {
    lat: Math.round(geo.lat * 1000) / 1000,
    lng: Math.round(geo.lng * 1000) / 1000
  };
}

// सेटिंग फॉर्म के नीचे "रसोई की लोकेशन" वाला डिब्बा बनाओ
const settingsForm = document.getElementById("settingsForm");
if (settingsForm) {
  const box = document.createElement("div");
  box.className = "box";

  const title = document.createElement("div");
  title.style.fontWeight = "bold";
  title.textContent = "रसोई की लोकेशन";
  box.appendChild(title);

  locStatus = document.createElement("p");
  locStatus.className = "hint";
  locStatus.textContent = "जाँच हो रही है...";
  box.appendChild(locStatus);

  const locBtn = document.createElement("button");
  locBtn.type = "button";
  locBtn.className = "secondary-btn";
  locBtn.textContent = "📍 अभी की जगह को रसोई की लोकेशन बनाएँ";
  box.appendChild(locBtn);

  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "ये बटन तभी दबाएँ जब आप अपनी रसोई में हों।";
  box.appendChild(note);

  settingsForm.parentNode.insertBefore(box, settingsForm.nextSibling);

  locBtn.addEventListener("click", function () {
    if (!currentUser) return;
    if (!navigator.geolocation) {
      locStatus.textContent = "आपका ब्राउज़र लोकेशन नहीं देता।";
      return;
    }
    locStatus.textContent = "लोकेशन ढूँढ रहे हैं...";
    navigator.geolocation.getCurrentPosition(
      async function (pos) {
        const geo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        try {
          await updateDoc(doc(db, "users", currentUser.uid), { geo: geo });
          await setDoc(doc(db, "sellers", currentUser.uid), { geo: roughGeo(geo) }, { merge: true });
          const link = "https://www.google.com/maps?q=" + geo.lat + "," + geo.lng;
          locStatus.innerHTML = '✅ लोकेशन सेव हो गई। <a href="' + link + '" target="_blank">Google Map पर देखें</a>';
        } catch (err) {
          locStatus.textContent = "सेव नहीं हुई (" + err.code + ")।";
        }
      },
      function () {
        locStatus.textContent = "लोकेशन नहीं मिली। ब्राउज़र में लोकेशन की अनुमति (Allow) दें।";
      }
    );
  });

  // सेटिंग सेव होने पर भी वहाँ बदलाव पहुँचाओ
  settingsForm.addEventListener("submit", async function () {
    if (!currentUser) return;
    const delivers = document.getElementById("delivers").value === "yes";
    const upiId = document.getElementById("upiId").value.trim();
    if (upiId && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) return;

    try {
      await setDoc(doc(db, "sellers", currentUser.uid), {
        delivers3km: delivers,
        upiId: upiId
      }, { merge: true });
    } catch (err) {
      console.log("सेटिंग पब्लिक में नहीं पहुँची:", err.code);
    }
  });
}

// सेलर खुलते ही उसकी पब्लिक जानकारी "sellers" डिब्बे में रखो
onAuthStateChanged(auth, async function (user) {
  if (!user) return;
  currentUser = user;

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (!snap.exists()) return;
    const u = snap.data();
    if (u.role !== "seller") return;

    await setDoc(doc(db, "sellers", user.uid), {
      shopName: u.shopName || "",
      sellerName: u.name || "",
      delivers3km: u.delivers3km === false ? false : true,
      upiId: u.upiId || "",
            mobile: u.mobile || "",
      geo: roughGeo(u.geo)
    }, { merge: true });

    if (locStatus) {
      locStatus.textContent = u.geo
        ? "✅ आपकी रसोई की लोकेशन सेव है।"
        : "⚠️ लोकेशन सेव नहीं है। इसके बिना कस्टमर को आपकी रसोई नहीं दिखेगी।";
    }
  } catch (err) {
    console.log("पब्लिक जानकारी सेव नहीं हुई:", err.code);
  }
});