# Guida Deploy Online — FastScanAI (GitHub + Vercel + Firestore + Cloudflare Tunnel)

## Architettura
- **Frontend Web**: deployato su **Vercel** (collegato a **GitHub**).
- **Login + Database**: **Firebase Auth (Google)** + **Cloud Firestore** (accesso riservato al team, regole sicure in `firestore.rules`).
- **Motore AI (OCR, LaMa, Gemini, Rendering)**: gira sul tuo **PC locale** tramite `Avvia_FastScanAI_Online.bat`, esposto in HTTPS con **Cloudflare Tunnel** gratuito.

---

## Step 1 — Configura Firebase (Auth + Firestore)
1. Apri la [Firebase Console](https://console.firebase.google.com/) e seleziona il tuo progetto.
2. **Authentication**:
   - Vai su **Authentication → Sign-in method** e attiva **Google**.
   - Vai su **Authentication → Settings → Authorized domains** e aggiungi `localhost` (e poi il dominio Vercel es. `fastscanai.vercel.app`).
3. **Cloud Firestore**:
   - Crea un database **Firestore (Standard Edition)** in Europa (es. `eur3` o `europe-west1`).
   - Vai nella scheda **Rules** di Firestore, incolla il contenuto di `firestore.rules` e clicca **Pubblica** (oppure esegui `npx firebase-tools deploy --only firestore:rules`).
   - Nella scheda **Data**, crea la collection `allowedUsers`:
     - **Document ID**: la tua email Google **tutta in minuscolo** (es. `tuaemail@gmail.com`)
     - **Campo**: `role` (string) = `"admin"`
     - *(Per aggiungere altri membri del team: crea un altro documento con la loro email minuscola e `role: "member"`).*
4. **Copia la configurazione Web**:
   - **Impostazioni Progetto → Le tue app → App Web** → copia `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.

---

## Step 2 — Carica su GitHub
*(Il `.gitignore` è già configurato per escludere `.env`, modelli AI, `node_modules` e cache, quindi nessuna chiave API verrà mai pubblicata!)*

Apri PowerShell dentro `D:\Desktop\Progetti Antigravity\FastScanAI Project\manga-image-translator\front` (oppure crea un repo dedicato al frontend + file Firebase):
```powershell
git init
git add .
git commit -m "FastScanAI Cloud Ready (Vercel + Firebase Auth + Firestore)"
git branch -M main
git remote add origin https://github.com/TUO_UTENTE/fastscanai.git
git push -u origin main
```

---

## Step 3 — Deploy su Vercel
1. Vai su [vercel.com/new](https://vercel.com/new) e importa il repository GitHub.
2. Imposta **Root Directory**:
   - se hai pushato solo `front/` → lascia `./`
   - se hai pushato l'intera cartella → imposta `manga-image-translator/front`
3. In **Environment Variables**, aggiungi le chiavi da `front/.env.example`:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_ALLOWED_EMAILS` *(es. `tuaemail@gmail.com`)*
   - *(Opzionale)* `VITE_BACKEND_TOKEN` *(se vuoi proteggere il tunnel con un token uguale a `FASTSCAN_ACCESS_TOKEN` nel `.env` del PC)*
4. Clicca **Deploy**!
5. Una volta online, copia il dominio (es. `fastscanai.vercel.app`) e aggiungilo su **Firebase Console → Authentication → Settings → Authorized domains**.

---

## Step 4 — Avvia il Motore AI sul tuo PC
1. Fai doppio clic su **`Avvia_FastScanAI_Online.bat`** (scarica automaticamente `cloudflared.exe` la prima volta).
2. Copia l'URL `https://xxxxx.trycloudflare.com` che compare nel terminale.
3. Apri la tua app su **Vercel**, fai login con Google, clicca **"Motore AI"** in alto a destra, incolla l'URL e clicca **Salva & Connetti**:
   - L'URL viene salvato su **Firestore (`settings/backend`)** e sincronizzato in tempo reale per tutti i membri del tuo team!
   - Il pallino diventa **🟢 Motore AI: Online (Tunnel HTTPS)**.
