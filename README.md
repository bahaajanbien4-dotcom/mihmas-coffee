# Mihmas Coffee Roasters — website + admin panel

A complete coffee shop website in English and Arabic (RTL):

- **Menu** with categories and search. Calories and caffeine are shown for every item, as SFDA requires on Saudi menus.
- **Order ahead for pickup.** Customers choose a size, milk and extras, pick a branch and a time, and pay at the counter. Each order gets a number (e.g. `M-4821`) and a **live tracking page**.
- **Coffee beans** for sale.
- **Table bookings and private events.**
- **Branch pages** that show opening hours and whether the branch is open now.
- **Admin panel** at `/admin`:
  - live orders board (New → Preparing → Ready → Collected) with a sound alert
  - sales dashboard with CSV export
  - menu and price editing, sold-out switch and photo upload
  - bookings
  - settings: phones, WhatsApp, hours, CR/VAT, and a switch to pause online orders

Built with **Node.js + Express** and **SQLite, which is built into Node.js**, so there are no C++ build tools to install.

---

## 1. Run it in VS Code (Windows)

1. **Install Node.js 22.13 or newer.** Version 24 or 26 LTS is recommended. Get it from <https://nodejs.org> and use the Windows Installer (.msi). Then **restart VS Code**.
2. Open this folder in VS Code (**File → Open Folder…**).
3. Open a terminal (**Terminal → New Terminal**) and run these **one at a time**:

   ```
   npm install
   copy .env.example .env
   npm run dev
   ```
   On macOS or Linux, use `cp .env.example .env`.

4. Open:
   - Website: <http://localhost:3000>
   - Admin: <http://localhost:3000/admin>. Sign in with the username and password from `.env`. The defaults are `admin` / `change-me-please-123`.

`npm run dev` restarts the server by itself whenever you change a file in `server/`. When you change something in `public/`, just refresh the browser.

You can also press **F5** to run with the debugger ("Run Mihmas Coffee (debug)").

## 2. Before going live

- [ ] Set a strong `ADMIN_PASSWORD` in `.env` (12 or more characters) and `NODE_ENV=production`.
- [ ] In **Admin → Settings**, enter your CR and VAT numbers, phones, WhatsApp numbers, map links and real opening hours.
- [ ] In **Admin → Menu & prices**, set your real prices and calorie values, and upload photos. **The sample prices and calorie values are estimates.** Calories must match your recipes, so have a nutrition analysis done.
- [ ] Change the brand name, branches and addresses in `server/defaults.js`, and the texts in `public/index.html` (the `STR` table).
- [ ] Run `npm run photos`, then check every photo. Better still, replace them with photos of **your own** drinks: library photos show similar drinks, not yours.
- [ ] Run `npm run seed:reset` if you want to start again from the sample menu. This keeps orders and bookings.

## 3. Where to change things

| What | Where |
|---|---|
| Prices, menu items, sold-out, photos | Admin → Menu & prices (saved in the database) |
| Phones, WhatsApp, hours, CR/VAT, prep time, pause orders | Admin → Settings |
| Brand name, branches, addresses, categories | `server/defaults.js` |
| Sizes, milk types, extras and their prices | `server/defaults.js` → `options` |
| Website texts (English + Arabic) | `public/index.html` → `STR` |
| Colours and fonts | `public/index.html` → `:root` at the top of the CSS |
| Sample menu loaded on first run | `server/seed-menu.json` |
| Order rules (max value, pickup window, quantities) | `server/validate.js` |

## 4. Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-restart (for working in VS Code) |
| `npm start` | Start normally (for the live server) |
| `npm run check` | Run 37 automatic checks of the API |
| `npm run seed:reset` | Delete all menu items and reload the 42 samples |
| `npm run photos` | Download a real, freely licensed photo for each menu item from Wikimedia Commons. It never replaces photos you uploaded yourself. Credits appear on the **Photo credits** page. Add `-- --redo "Cortado"` to replace one item's photo. The easier way is the **↻ Another photo** button in Admin → Menu & prices |

## 5. How it works

```
public/index.html        Customer website (one page, no build step)
public/admin/index.html  Admin panel
server/index.js          Express server, security headers
server/routes/public.js  /api/config, /api/menu, /api/orders, /api/bookings
server/routes/admin.js   /api/admin/... (login required)
server/validate.js       Checks every order and prices it on the server
server/shop-time.js      Opening hours in Asia/Riyadh time (handles closing after midnight)
server/db.js             SQLite tables: items, orders, bookings, settings
data/                    Database file + uploaded photos (back this folder up!)
```

- **Prices are always calculated on the server** from the database, so a customer can't change a price in the browser. Money is stored in halalas, so there are no rounding errors. Menu prices include 15% VAT, and the VAT part is shown on each order.
- The **tracking link** has a secret token, so nobody can look up other people's orders.
- Admin sessions use an httpOnly cookie. Login is rate-limited, and orders and bookings are limited to 15 requests per 15 minutes from each visitor.
- Optional: set `ORDER_WEBHOOK_URL` in `.env` to send every new order and booking to Zapier, Make, Slack or your POS.

## 6. Deploying

| Host | Notes |
|---|---|
| **Render** / **Railway** | Use Build `npm install` and Start `npm start`. Add a **persistent disk** and set `DATA_DIR` to its path, otherwise orders are lost on every deploy. |
| **VPS** (Ubuntu) | Install Node 24 LTS, run with `pm2 start server/index.js --name mihmas`, and put Nginx in front with HTTPS (Let's Encrypt). |

Back up the `data/` folder regularly. It holds the database and the photos.

## 7. Things this version does not do (yet)

- **Online payment.** Customers pay at the counter. To take payment online, add a Saudi payment gateway such as Moyasar, HyperPay, Tap or PayTabs (mada, Apple Pay, STC Pay).
- **SMS or WhatsApp messages** when an order is ready. Customers watch the tracking page instead. The webhook can be connected to a WhatsApp Business API provider.
- **ZATCA e-invoices** (Fatoora QR code). Your POS issues the tax invoice at the counter.

## 8. Troubleshooting

- **`node` is not recognized**: install Node.js, then close and reopen VS Code.
- **`Cannot find module 'node:sqlite'`**: your Node.js is older than 22.13. Install 24 or 26 LTS.
- **`EADDRINUSE` / port 3000 in use**: another server is running. Stop it with Ctrl + C, or set `PORT=3001` in `.env`.
- **The website says the menu could not be loaded**: you opened the HTML file directly. Run `npm run dev` and use <http://localhost:3000>.
- **"ExperimentalWarning: SQLite"** (on Node 22/24): this is harmless.
