# Sri Rangam Traders — Tile Shop Billing, Stock & Analytics PWA

A mobile-first Progressive Web App (PWA) for **Sri Rangam Traders** featuring tile/skirting estimation, customer billing with printable invoices, returns & credit ledger management, stock inventory, payroll & expenses, and Firebase real-time sync with Owner vs. Employee RBAC.

## Features
- **Pure Firebase Firestore Persistence** with `persistentLocalCache` (multi-tab IndexedDB cache) to minimize Firestore reads on the Spark free tier.
- **Zero-Duplicate Concurrency:** Atomic `runTransaction` for invoice serial generation (`meta/counters`), live stock validation/deduction, returns, and credit payments.
- **Role-Based Access Control (Owner vs. Employee):**
  - **Owner:** Full access to pricing, factory rates, net profit, analytics, expenses, payroll, backups, and bill/return edits/deletions.
  - **Employee (Shop Floor Mode):** Restricted to Tile Calculator, Customer Billing (rates/totals/margins hidden), Returns logging, and Stock box-count checking.
- **Mobile-First PWA & Instant Owner Push Notifications:** Installable on Android/iOS (`manifest.json` + `sw.js`), sticky mobile bottom navigation, and instant FCM push alerts via Cloud Functions (`functions/index.js`) when bills or returns are created.

## Local Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your Firebase project values:
   ```bash
   cp .env.example .env
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Run tests and production build:
   ```bash
   npm test
   npm run build
   ```

## Firebase Provisioning & Deployment
1. **Authentication & Roles:**
   - Enable **Email/Password** sign-in in Firebase Console.
   - Create user accounts in Firebase Auth, then create corresponding Firestore documents at `users/{uid}`:
     ```json
     {
       "role": "owner",
       "displayName": "Owner"
     }
     ```
     or `"role": "employee"`.
2. **Firestore Rules & Indexes:**
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
3. **Cloud Functions (Owner Push Notifications):**
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```
4. **GitHub Actions Auto-Deploy:**
   Add the `VITE_FIREBASE_*` keys and `FIREBASE_SERVICE_ACCOUNT` JSON secret to your GitHub repository secrets. Pushes to `main` automatically run tests, build, and deploy to Firebase Hosting.
