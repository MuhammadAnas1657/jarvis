# Jarvis 24/7 Buddy — Mobile App (1-Click PWA & Standalone Android APK)

Jarvis connects to your **Python FastAPI Backend + Native PostgreSQL 16 Server** while caching your entire schedule, Fixed Weekly Routine, and Proof-of-Wake alarms locally in `IndexedDB` and `localStorage` so your phone keeps working even when internet drops completely.

---

## Option 1: 1-Click Mobile App Install (Recommended — Zero Build Tools Required)

1. Start your Jarvis Python backend on your PC or Cloud VPS:
   ```powershell
   py -3.11 setup_postgres.py
   py -3.11 -m jarvis.main web
   ```
2. Open the Jarvis dashboard on your computer and click **📲 Install Mobile App**, or open `http://<YOUR-LAN-OR-VPS-IP>:8000` in **Chrome** (Android) or **Safari** (iOS) on your phone.
3. Tap **Install Mobile AppNow (1-Click)** or choose **Add to Home Screen** from the browser menu.
4. Once installed, Jarvis runs full-screen, caches `/api/sync` locally, runs the 5-second due-reminder watchdog, and fires the 15-second repeating **"Anas, wake up!"** voice loop offline.

---

## Option 2: Build the Native Android `.apk`

The APK wraps the React build (`frontend/dist`, see `capacitor.config.json` `webDir`).
Build it with the GitHub Actions workflow **Build JARVIS Android APK** (`.github/workflows/build-apk.yml`):
run it from the Actions tab and download the `jarvis-android-apk` artifact.

Locally (needs Node 20, JDK 17, Android SDK):
```powershell
cd frontend; npm ci; npm run build
cd ..\mobile; npm install; npx cap add android; npx cap sync android
cd android; .\gradlew assembleDebug
```
The old `build_apk.ps1` (based on the legacy `static/` UI) is in `legacy/`.
