# Float — credit card "float optimizer" wallet (working prototype)

A runnable prototype of the wallet idea: add your credit cards, and Float tells you
**which card to swipe right now** for the longest interest-free runway — with real
billing-cycle math, real on-device card scanning, and local persistence.

This is a *wedge-testing* prototype, not a product. It deliberately stays "calculator
only" (no bank login, no money movement) so it has no RBI/regulatory surface.

---

## What actually works

- **Card scanning** — live camera (`getUserMedia`) **or** photo upload, run through
  in-browser OCR (Tesseract.js) to read the card number + expiry. You confirm/edit the
  result before saving.
- **Privacy by design** — only the **last 4 digits** are ever stored. The full number
  is read in memory and discarded; nothing is sent to any server.
- **Real float engine** — `app.js` computes, from each card's statement day + due day
  and today's date: interest-free days for a purchase today, the best card to use, the
  current bill's due date, and days-to-due. (Verified: HDFC 18th/8th → 49 free days,
  ICICI 2nd/22nd → 32, Axis 28th/17th → 27, for 20 Jun 2026.)
- **Purchase planner** — enter an amount; see the ranked cards, the honest "₹0 if paid
  by <date>" headline, and the *conditional* interest only if you revolve.
- **Persistence** — cards are saved to `localStorage` (`float.cards.v1`) and survive
  reloads. Remove a card from its detail screen.

## What's mocked / simplified

- **Bank is picked manually.** OCR reads the number/expiry, not the issuer — a real
  build would use a BIN lookup. Network (Visa/MC/RuPay/Amex) *is* auto-detected.
- **Outstanding balance is entered by hand.** Without bank/account-aggregator access
  there's no way to fetch it; the float logic doesn't need it.
- **OCR accuracy is best-effort.** Tesseract reads flat, well-lit, printed cards
  reasonably; embossed numbers and glare will miss — that's why there's a confirm/edit
  step and a manual-entry fallback. A production app would swap in a card-trained model
  (e.g. ML Kit on native, or a hosted card-OCR API).

---

## Run it

Camera + OCR need a **secure context** (https or `localhost`). The simplest way:

```bash
cd float-wallet
python3 -m http.server 8000
# then open http://localhost:8000  in Chrome
```

(Any static server works: `npx serve`, `php -S localhost:8000`, the VS Code Live
Server extension, etc.)

- **Desktop:** the live camera may be a webcam; the "Upload a photo" route is the
  reliable way to test OCR.
- **Phone:** `localhost` won't reach your phone, so deploy the folder to any static
  host (Netlify drop, Vercel, GitHub Pages, Cloudflare Pages) and open the https URL —
  then the rear camera + "scan" flow works properly. On a phone the "Upload a photo"
  button opens the camera directly via `capture="environment"`.
- **Empty wallet?** Open the browser console and run `seedDemo()` to load 3 example
  cards, or just add one.

No build step, no dependencies to install. Tesseract.js loads from a CDN, so the
device running it needs internet the first time.

---

## Files

```
float-wallet/
├─ index.html   structure + screens, loads Tesseract from CDN
├─ styles.css   design system (ink/amber, Space Grotesk · Inter · JetBrains Mono)
├─ app.js       state, billing-cycle math, camera, OCR, rendering
└─ README.md
```

## Taking it further in Claude Code

Good next steps, roughly in order of value:

1. **Better scanning** — replace Tesseract with a card-trained OCR (ML Kit via a thin
   native shell, or a hosted card-OCR endpoint). Keep the "last 4 only" rule.
2. **On-device email import** — the budget-safe path to auto-fill statement/due dates
   and balances: parse statement emails *locally* so you avoid Google's CASA security
   assessment (that assessment is triggered by storing/transmitting Gmail data on a
   server; staying on-device avoids it, though restricted-scope OAuth verification still
   applies). Indian statements are often password-protected PDFs with per-bank formats.
3. **Reminders** — local notifications 3 days before and on due dates.
4. **Rewards layer** — extend "best card" from float to category rewards (the higher-
   value decision users actually care about).

## One honest caveat

The validation still stands: this is one feature CRED could copy, and there's no
monetization model yet. Build this to *test whether anyone changes their swipe based on
it* — not as proof the standalone app is a business. The community-led path remains the
higher-leverage bet.
