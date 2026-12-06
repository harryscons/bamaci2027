// =========================================================================
// Firebase Configuration — BAMACI 2027 Program
// =========================================================================
// Αντικαταστήστε τις παρακάτω τιμές με το firebaseConfig από το νέο σας
// Firebase project (Project Settings -> Your apps -> Web app -> Config)
// και βεβαιωθείτε ότι υπάρχει και το databaseURL (από Realtime Database).
// =========================================================================

window.BAMACI_FIREBASE_CONFIG = {
  apiKey: "PASTE_YOUR_API_KEY_HERE",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Αρχικός Super Admin (δεν μπορεί να διαγραφεί ή να υποβιβαστεί)
window.BAMACI_SUPER_ADMIN_EMAIL = "cha.kons@gmail.com";
