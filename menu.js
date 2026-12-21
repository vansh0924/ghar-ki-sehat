import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, addDoc, query, where, getDocs,
  doc, getDoc, updateDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const DAYS = [
  { key: "mon", label: "सोम" },
  { key: "tue", label: "मंगल" },
  { key: "wed", label: "बुध" },
  { key: "thu", label: "गुरु" },
  { key: "fri", label: "शुक्र" },
  { key: "sat", label: "शनि" },
  { key: "sun", label: "रवि" }
];

const MAX_PHOTOS = 5;
const MAX_TOTAL_CHARS = 850000; // डेटाबेस के एक रिकॉर्ड की सीमा (लगभग 1 MB) से नीचे रहने के लिए

const dishForm = document.getElementById("dishForm");
const dishError = document.getElementById("dishError");
const listBox = document.getElementById("dishList");
const addBtn = dishForm.querySelector('button[type="submit"]');
const daysBox = document.getElementById("daysBox");
const photoInput = document.getElementById("dishPhotos");
const photoInfo = document.getElementById("photoInfo");

const settingsForm = document.getElementById("settingsForm");
const settingsMsg = document.getElementById("settingsMsg");

let currentUser = null;
let sellerInfo = null;

// दिनों के डिब्बे बनाओ (शुरू में सब टिक)
DAYS.forEach(function (d) {
  const label = document.createElement("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = d.key;
  box.checked = true;
  label.appendChild(box);
  label.appendChild(document.createTextNode(d.label));
  daysBox.appendChild(label);
});

// फोटो चुनने पर बताओ कितनी चुनीं
photoInput.addEventListener("change", function () {
  const n = photoInput.files.length;
  if (n === 0) photoInfo.textContent = "";
  else if (n > MAX_PHOTOS) photoInfo.textContent = "सिर्फ " + MAX_PHOTOS + " फोटो चुन सकती हैं। " + n + " चुनीं।";
  else photoInfo.textContent = n + " फोटो चुनी।";
});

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

// देखो कौन लॉगिन है, फिर उसकी सेटिंग और डिशें लाओ
onAuthStateChanged(auth, async function (user) {
  if (!user) return; // लॉगिन न हो तो home.js पहले पेज पर भेज देगा
  currentUser = user;
  const snap = await getDoc(doc(db, "users", user.uid));
  if (snap.exists()) sellerInfo = snap.data();

  // सेटिंग के डिब्बों में पुरानी वैल्यू भरो
  if (sellerInfo) {
    document.getElementById("delivers").value = sellerInfo.delivers3km === false ? "no" : "yes";
    document.getElementById("upiId").value = sellerInfo.upiId || "";
  }
  loadDishes();
});

// सेटिंग सेव करना
settingsForm.addEventListener("submit", async function (e) {
  e.preventDefault();
  settingsMsg.className = "error";
  settingsMsg.textContent = "";

  const delivers = document.getElementById("delivers").value === "yes";
  const upiId = document.getElementById("upiId").value.trim();

  if (upiId && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
    settingsMsg.textContent = "UPI ID सही नहीं लगती (जैसे naam@upi)।";
    return;
  }
  if (!currentUser) return;

  try {
    await updateDoc(doc(db, "users", currentUser.uid), {
      delivers3km: delivers,
      upiId: upiId
    });
    if (sellerInfo) {
      sellerInfo.delivers3km = delivers;
      sellerInfo.upiId = upiId;
    }
    settingsMsg.className = "ok";
    settingsMsg.textContent = "✅ सेटिंग सेव हो गई।";
  } catch (err) {
    settingsMsg.textContent = "सेव नहीं हुई (" + err.code + ")।";
  }
});

// इस सेलर की सारी डिशें डेटाबेस से लाकर दिखाओ
async function loadDishes() {
  listBox.textContent = "लोड हो रहा है...";
  try {
    const q = query(collection(db, "dishes"), where("sellerId", "==", currentUser.uid));
    const snap = await getDocs(q);

    const dishes = [];
    snap.forEach(function (d) {
      dishes.push({ id: d.id, ...d.data() });
    });

    // नई डिश ऊपर
    dishes.sort(function (a, b) {
      const ta = a.createdAt ? a.createdAt.seconds : 0;
      const tb = b.createdAt ? b.createdAt.seconds : 0;
      return tb - ta;
    });

    listBox.textContent = "";
    if (dishes.length === 0) {
      listBox.textContent = "अभी कोई डिश नहीं जुड़ी। ऊपर से पहली डिश जोड़ें।";
      return;
    }
    dishes.forEach(function (dish) {
      listBox.appendChild(makeCard(dish));
    });
  } catch (err) {
    listBox.textContent = "डिशें नहीं आ पाईं (" + err.code + ")।";
  }
}

// दिनों की सूची को हिंदी नाम में बदलो
function daysText(days) {
  if (!days || days.length === 0 || days.length === 7) return "रोज़";
  return DAYS.filter(function (d) { return days.includes(d.key); })
    .map(function (d) { return d.label; })
    .join(", ");
}

// एक डिश का कार्ड बनाओ
function makeCard(dish) {
  const card = document.createElement("div");
  card.className = "dish-card";

  const title = document.createElement("div");
  title.className = "dish-title";
  title.textContent = "🟢 " + dish.name + "  —  ₹" + dish.price;
  card.appendChild(title);

  // फोटो
  if (dish.photos && dish.photos.length > 0) {
    const strip = document.createElement("div");
    strip.className = "dish-photos";
    dish.photos.forEach(function (src) {
      const img = document.createElement("img");
      img.className = "dish-photo";
      img.src = src;
      img.alt = dish.name;
      strip.appendChild(img);
    });
    card.appendChild(strip);
  }

  const meta = document.createElement("div");
  meta.className = "dish-meta";
  let metaText = dish.type;
  if (dish.prepMinutes) metaText += " · " + dish.prepMinutes + " मिनट";
  if (dish.description) metaText += " · " + dish.description;
  meta.textContent = metaText;
  card.appendChild(meta);

  const days = document.createElement("div");
  days.className = "dish-meta";
  days.textContent = "📅 दिन: " + daysText(dish.days);
  card.appendChild(days);

  const status = document.createElement("div");
  status.className = dish.available ? "dish-on" : "dish-off";
  status.textContent = dish.available ? "✅ उपलब्ध है" : "⛔ अभी उपलब्ध नहीं";
  card.appendChild(status);

  const row = document.createElement("div");
  row.className = "dish-actions";

  // उपलब्ध / अनुपलब्ध बदलने का बटन
  const toggleBtn = document.createElement("button");
  toggleBtn.className = "secondary-btn";
  toggleBtn.textContent = dish.available ? "अनुपलब्ध करें" : "उपलब्ध करें";
  toggleBtn.addEventListener("click", async function () {
    toggleBtn.disabled = true;
    await updateDoc(doc(db, "dishes", dish.id), { available: !dish.available });
    loadDishes();
  });
  row.appendChild(toggleBtn);

  // हटाने का बटन
  const delBtn = document.createElement("button");
  delBtn.className = "secondary-btn";
  delBtn.textContent = "हटाएँ";
  delBtn.addEventListener("click", async function () {
    if (!confirm("क्या आप '" + dish.name + "' हटाना चाहती हैं?")) return;
    delBtn.disabled = true;
    await deleteDoc(doc(db, "dishes", dish.id));
    loadDishes();
  });
  row.appendChild(delBtn);

  card.appendChild(row);
  return card;
}

// बटन को पहले जैसा करने का छोटा हिस्सा
function resetAddBtn() {
  addBtn.disabled = false;
  addBtn.textContent = "डिश जोड़ें";
}

// "डिश जोड़ें" दबाने पर
dishForm.addEventListener("submit", async function (e) {
  e.preventDefault();
  dishError.textContent = "";

  const name = document.getElementById("dishName").value.trim();
  const price = Number(document.getElementById("dishPrice").value);
  const type = document.getElementById("dishType").value;
  const prepMinutes = Number(document.getElementById("dishPrep").value);
  const description = document.getElementById("dishDesc").value.trim();
  const isVeg = document.getElementById("dishVeg").checked;
  const files = Array.from(photoInput.files);
  const days = Array.from(daysBox.querySelectorAll("input:checked")).map(function (b) {
    return b.value;
  });

  if (!name) return (dishError.textContent = "डिश का नाम भरें।");
  if (!price || price <= 0) return (dishError.textContent = "सही रेट भरें (जैसे 80)।");
  if (!prepMinutes || prepMinutes <= 0) return (dishError.textContent = "तैयार होने का समय मिनट में भरें।");
  if (days.length === 0) return (dishError.textContent = "कम से कम एक दिन चुनें।");
  if (files.length > MAX_PHOTOS) return (dishError.textContent = "एक डिश पर सिर्फ " + MAX_PHOTOS + " फोटो जुड़ सकती हैं।");
  if (!isVeg) return (dishError.textContent = "सिर्फ शाकाहारी डिश जुड़ सकती है। टिक करके पुष्टि करें।");
  if (!currentUser || !sellerInfo) return (dishError.textContent = "थोड़ा रुककर फिर कोशिश करें।");

  addBtn.disabled = true;
  addBtn.textContent = "जुड़ रही है...";

  // फोटो छोटी करो
  let photos = [];
  if (files.length > 0) {
    addBtn.textContent = "फोटो तैयार हो रही हैं...";
    try {
      photos = await Promise.all(
        files.map(function (f) { return compressImage(f, 700, 0.6); })
      );
    } catch (err) {
      dishError.textContent = "कोई फोटो पढ़ी नहीं जा सकी। दूसरी फोटो चुनें।";
      resetAddBtn();
      return;
    }
    const total = photos.reduce(function (sum, p) { return sum + p.length; }, 0);
    if (total > MAX_TOTAL_CHARS) {
      dishError.textContent = "फोटो बहुत भारी हैं। कम फोटो चुनें।";
      resetAddBtn();
      return;
    }
  }

  try {
    await addDoc(collection(db, "dishes"), {
      sellerId: currentUser.uid,
      sellerName: sellerInfo.name,
      shopName: sellerInfo.shopName || "",
      name: name,
      price: price,
      type: type,
      prepMinutes: prepMinutes,
      days: days,
      isVeg: true,
      photos: photos,
      description: description,
      available: true,
      createdAt: serverTimestamp()
    });
    dishForm.reset();
    photoInfo.textContent = "";
    // reset से दिनों के टिक हट जाते हैं, इसलिए फिर सब टिक करो
    daysBox.querySelectorAll("input").forEach(function (b) { b.checked = true; });
    loadDishes();
  } catch (err) {
    dishError.textContent = "डिश नहीं जुड़ पाई (" + err.code + ")।";
  }

  resetAddBtn();
});