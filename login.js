import { auth, db } from "./firebase.js";
import { signInWithEmailAndPassword, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const form = document.getElementById("loginForm");
const errorBox = document.getElementById("error");
const infoBox = document.getElementById("info");
const submitBtn = form.querySelector('button[type="submit"]');
const resetBtn = document.getElementById("resetBtn");

// Firebase की एरर को हिंदी में बदलने वाला हिस्सा
function errorMessage(err) {
  switch (err.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "ईमेल या पासवर्ड गलत है।";
    case "auth/invalid-email":
      return "ईमेल सही नहीं है।";
    case "auth/too-many-requests":
      return "बहुत ज़्यादा कोशिशें हो गईं। थोड़ी देर बाद फिर करें।";
    case "auth/network-request-failed":
      return "इंटरनेट की दिक्कत है। फिर कोशिश करें।";
    default:
      return "कुछ गड़बड़ हो गई (" + err.code + ")। फिर कोशिश करें।";
  }
}

// "लॉगिन करें" दबाने पर
form.addEventListener("submit", async function (e) {
  e.preventDefault();
  errorBox.textContent = "";
  infoBox.textContent = "";

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  if (!email || !password) {
    errorBox.textContent = "ईमेल और पासवर्ड दोनों भरें।";
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "लॉगिन हो रहा है...";

  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);

    // डेटाबेस से देखो कि ये सेलर है या कस्टमर
    const snap = await getDoc(doc(db, "users", cred.user.uid));
    const role = snap.exists() ? snap.data().role : null;

    window.location.href = role === "seller" ? "seller-home.html" : "customer-home.html";
  } catch (err) {
    errorBox.textContent = errorMessage(err);
    submitBtn.disabled = false;
    submitBtn.textContent = "लॉगिन करें";
  }
});

// "पासवर्ड भूल गए?" दबाने पर
resetBtn.addEventListener("click", async function () {
  errorBox.textContent = "";
  infoBox.textContent = "";

  const email = document.getElementById("email").value.trim();
  if (!email) {
    errorBox.textContent = "ऊपर अपना ईमेल भरें, फिर ये बटन दबाएँ।";
    return;
  }

  try {
    await sendPasswordResetEmail(auth, email);
    infoBox.textContent = "पासवर्ड बदलने का लिंक आपके ईमेल पर भेज दिया है। स्पैम फ़ोल्डर भी देखें।";
  } catch (err) {
    errorBox.textContent = errorMessage(err);
  }
});