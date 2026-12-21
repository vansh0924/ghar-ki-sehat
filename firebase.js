import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDaMUmZ_MS9NnN1E9UNMoRQkYObaa1bMzU",
  authDomain: "ghar-ki-sehat.firebaseapp.com",
  projectId: "ghar-ki-sehat",
  storageBucket: "ghar-ki-sehat.firebasestorage.app",
  messagingSenderId: "891858590755",
  appId: "1:891858590755:web:a4ef450bcc7fa53fc32596"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);