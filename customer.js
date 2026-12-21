import { openOrderForm } from "./order.js";
import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, query, where, getDocs, doc, getDoc, updateDoc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const RADIUS_KM = 3;

const listBox = document.getElementById("dishList");
const dayNote = document.getElementById("dayNote");

const KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const NAMES = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
const now = new Date();
const todayKey = KEYS[now.getDay()];

dayNote.textContent = "आज " + NAMES[now.getDay()] + " है। आज बनने वाली डिशें:";

let currentUser = null;
let myGeo = null; // कस्टमर की लोकेशन (रजिस्टर के समय की)

// लोकेशन वाला डिब्बा बनाओ
const locBox = document.createElement("div");
locBox.style.cssText = "background:white;border:1px solid #f0d9c8;border-radius:10px;padding:12px;margin:10px 0;";

const locStatus = document.createElement("p");
locStatus.className = "hint";
locBox.appendChild(locStatus);

const locBtn = document.createElement("button");
locBtn.type = "button";
locBtn.className = "secondary-btn";
locBtn.textContent = "📍 लोकेशन अपडेट करें (अभी की जगह)";
locBox.appendChild(locBtn);

dayNote.parentNode.insertBefore(locBox, dayNote);

function showLocStatus() {
  locStatus.textContent = myGeo
    ? "✅ आपकी रजिस्टर की हुई लोकेशन से " + RADIUS_KM + " किमी के अंदर की रसोइयाँ दिख रही हैं।"
    : "आपकी लोकेशन सेव नहीं है। नीचे बटन दबाएँ।";
}

// बटन: अभी की लोकेशन लो और प्रोफाइल में भी सेव करो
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
        myGeo = geo;
        showLocStatus();
        loadDishes();
      } catch (err) {
        locStatus.textContent = "लोकेशन सेव नहीं हुई (" + err.code + ")।";
      }
    },
    function () {
      locStatus.textContent = "लोकेशन नहीं मिली। ब्राउज़र में लोकेशन की अनुमति (Allow) दें।";
    }
  );
});

// दो जगहों के बीच की दूरी किमी में (Haversine फॉर्मूला)
function distanceKm(a, b) {
  const R = 6371;
  function rad(x) { return (x * Math.PI) / 180; }
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

function distanceText(km) {
  if (km < 0.1) return "100 मीटर से भी पास";
  return km.toFixed(1) + " किमी दूर";
}

// लॉगिन देखकर प्रोफाइल की लोकेशन लाओ, फिर डिशें
onAuthStateChanged(auth, async function (user) {
  if (!user) return; // लॉगिन न हो तो home.js पहले पेज पर भेज देगा
  currentUser = user;

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists() && snap.data().geo) myGeo = snap.data().geo;
  } catch (err) {
    // लोकेशन न मिले तो बटन से ले लेंगे
  }

  showLocStatus();
  loadDishes();
});

async function loadDishes() {
  if (!myGeo) {
    listBox.textContent = "ऊपर '📍 लोकेशन अपडेट करें' दबाएँ, फिर आपके पास की रसोइयाँ दिखेंगी।";
    return;
  }

  listBox.textContent = "लोड हो रहा है...";
  try {
    // जो डिशें "उपलब्ध" हैं
    const snap = await getDocs(query(collection(db, "dishes"), where("available", "==", true)));

    // उनमें से जो आज के दिन बनती हैं
    const dishes = [];
    snap.forEach(function (d) {
      const x = d.data();
      const days = x.days;
      if (!days || days.length === 0 || days.includes(todayKey)) {
        dishes.push({ id: d.id, ...x });
      }
    });

    if (dishes.length === 0) {
      listBox.textContent = "आज अभी कोई डिश उपलब्ध नहीं है। थोड़ी देर बाद देखें।";
      return;
    }

    // हर सेलर की जानकारी एक बार लाओ
    const ids = Array.from(new Set(dishes.map(function (d) { return d.sellerId; })));
    const sellers = {};
    await Promise.all(ids.map(async function (id) {
      try {
        const s = await getDoc(doc(db, "sellers", id));
        if (s.exists()) sellers[id] = s.data();
      } catch (err) {
        // जानकारी न मिले तो भी आगे बढ़ो
      }
    }));

    // दूरी के हिसाब से समूह बनाओ
    const near = [];
    const unknown = [];
    const farShops = {};

    dishes.forEach(function (dish) {
      const s = sellers[dish.sellerId];
      if (!s || !s.geo) {
        unknown.push(dish);
        return;
      }
      const km = distanceKm(myGeo, s.geo);
      if (km <= RADIUS_KM) {
        near.push({ dish: dish, seller: s, km: km });
      } else {
        farShops[dish.sellerId] = true;
      }
    });

    near.sort(function (a, b) { return a.km - b.km; });

    listBox.textContent = "";

    if (near.length === 0) {
      const p = document.createElement("p");
      p.textContent = "आपके " + RADIUS_KM + " किमी के अंदर आज कोई रसोई उपलब्ध नहीं है।";
      listBox.appendChild(p);
    }
    near.forEach(function (item) {
      listBox.appendChild(makeCard(item.dish, item.seller, item.km));
    });

    const farCount = Object.keys(farShops).length;
    if (farCount > 0) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = farCount + " रसोई " + RADIUS_KM + " किमी से दूर हैं, इसलिए नहीं दिखाई गईं।";
      listBox.appendChild(p);
    }

    // जिन सेलर्स की लोकेशन नहीं है (पुराने टेस्ट अकाउंट), अभी टेस्टिंग के लिए अलग दिखा रहे हैं
    if (unknown.length > 0) {
      const h = document.createElement("p");
      h.className = "hint";
      h.textContent = "⚠️ इन रसोइयों की लोकेशन नहीं मिली, इसलिए दूरी नहीं पता:";
      listBox.appendChild(h);
      unknown.forEach(function (dish) {
        listBox.appendChild(makeCard(dish, sellers[dish.sellerId], null));
      });
    }
  } catch (err) {
    listBox.textContent = "डिशें नहीं आ पाईं (" + err.code + ")।";
  }
}

// एक डिश का कार्ड बनाओ
function makeCard(dish, seller, km) {
  const card = document.createElement("div");
  card.className = "dish-card";

  const shop = document.createElement("div");
  shop.className = "dish-shop";
  let shopText = "🏠 " + (dish.shopName || "रसोई");
  if (km !== null) shopText += "  ·  📍 " + distanceText(km);
  shop.textContent = shopText;
  card.appendChild(shop);

  const title = document.createElement("div");
  title.className = "dish-title";
  title.textContent = "🟢 " + dish.name + "  —  ₹" + dish.price;
  card.appendChild(title);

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
  if (dish.prepMinutes) metaText += " · " + dish.prepMinutes + " मिनट में तैयार";
  if (dish.description) metaText += " · " + dish.description;
  meta.textContent = metaText;
  card.appendChild(meta);

  // डिलीवरी की जानकारी
  const tag = document.createElement("div");
  if (seller) {
    if (seller.delivers3km) {
      tag.className = "tag-delivery";
      tag.textContent = "🛵 3 किमी तक डिलीवरी";
    } else {
      tag.className = "tag-takeaway";
      tag.textContent = "🚶 सिर्फ टेक-अवे (खुद आकर ले जाएँ)";
    }
  } else {
    tag.className = "dish-meta";
    tag.textContent = "डिलीवरी की जानकारी अभी नहीं है";
  }
    card.appendChild(tag);

  // ऑर्डर करने का बटन
  const orderBtn = document.createElement("button");
  orderBtn.type = "button";
  orderBtn.className = "primary-btn";
  orderBtn.textContent = "🛒 ऑर्डर करें";
  orderBtn.addEventListener("click", function () {
    openOrderForm(dish, seller);
  });
  card.appendChild(orderBtn);

  return card;
}
