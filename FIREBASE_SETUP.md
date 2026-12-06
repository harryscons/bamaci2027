# Οδηγός Ρύθμισης Firebase & GitHub Pages (BAMACI 2027)

## 1. Δημιουργία νέου Firebase Project (3 λεπτά)

1. Πηγαίνετε στο [Firebase Console](https://console.firebase.google.com/) και πατήστε **Create a project** (π.χ. όνομα `bamaci2027`).
2. **Ενεργοποίηση Google Login**:
   - Από το αριστερό μενού: **Build → Authentication → Get started**
   - Στην καρτέλα **Sign-in method**, επιλέξτε **Google → Enable**, διαλέξτε το email υποστήριξης (`cha.kons@gmail.com`) και πατήστε **Save**.
   - Στην καρτέλα **Settings → Authorized domains**, πατήστε **Add domain** και προσθέστε:
     ```
     harryscons.github.io
     ```
3. **Δημιουργία Realtime Database**:
   - Από το αριστερό μενού: **Build → Realtime Database → Create Database**
   - Επιλέξτε περιοχή **Europe (europe-west1)** και ξεκινήστε σε **Locked mode**.
   - Πηγαίνετε στην καρτέλα **Rules**, αντιγράψτε όλο το περιεχόμενο του αρχείου `database-rules.json` και πατήστε **Publish**.
4. **Αντιγραφή του `firebaseConfig`**:
   - Πηγαίνετε στο **Project Settings (⚙️) → General → Your apps → Web (`</>`)** → δώστε ένα όνομα (π.χ. `bamaci2027-web`) → **Register app**.
   - Αντιγράψτε το `firebaseConfig` (μαζί με το `databaseURL` από το Realtime Database) και επικολλήστε το στο αρχείο `firebase-config.js` (ή στείλτε το εδώ για να το βάλω εγώ!).

## 2. Ενεργοποίηση GitHub Pages

1. Δημιουργήστε το repository `bamaci2027` στον λογαριασμό `harryscons` στο GitHub (https://github.com/new).
2. Ανεβάστε τον κώδικα τρέχοντας `./deploy.sh`.
3. Στο GitHub repository πηγαίνετε **Settings → Pages**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` / `/ (root)` → **Save**.
4. Σε ~1 λεπτό η εφαρμογή θα είναι live στο:
   **https://harryscons.github.io/bamaci2027/**

## 3. Δικαιώματα Χρηστών

- **Super Admin (`cha.kons@gmail.com`)**: Μόνιμος διαχειριστής με πλήρη δικαιώματα (δεν μπορεί να διαγραφεί).
- **Admin**: Επεξεργασία προγράμματος + κουμπί **👥 Χρήστες** για προσθήκη/αλλαγή ρόλου/διαγραφή χρηστών με το Gmail τους.
- **Editor**: Πλήρης επεξεργασία προγράμματος & αποθήκευση εκδόσεων στο Cloud, χωρίς πρόσβαση στη διαχείριση χρηστών.
- **Viewer**: Μόνο προβολή προγράμματος, πίνακα/PDF & εξαγωγή (JSON/CSV), χωρίς δυνατότητα αλλαγών.
- Όποιος κάνει login με Gmail που **δεν** έχει προστεθεί από Admin, βλέπει οθόνη απαγόρευσης πρόσβασης και δεν μπορεί να διαβάσει τη βάση (προστατεύεται και από τους server-side κανόνες του Firebase).
