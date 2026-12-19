# Forecast Scoops: website + orders backend

What it does
- Serves your website (public/index.html).
- Receives orders at POST /api/orders, checks them, works out the price on the server, and saves them.
- Sends every order to your WhatsApp automatically (CallMeBot), with the key kept secret on the server.
- Admin page at /admin (password protected): see orders, call or WhatsApp the customer, set status
  (New, Scooping, Out for delivery, Delivered). The customer's "on the way" page shows that status live.
- No npm packages. Needs Node 18 or newer.

Run it on your computer
1. Install Node.js (nodejs.org).
2. Copy .env.example to .env and fill it in.
3. Run:  node server.js
4. Open http://localhost:3000   (admin: http://localhost:3000/admin)

Put it online (easy way: one host runs the site and the backend together)
1. Upload this whole folder to a GitHub repository.
2. On a host that runs Node (Render, Railway, Fly.io and similar), create a new "Web Service" from that repository.
   Build command: leave empty.  Start command: node server.js
3. Add these environment variables on the host (never put them in the code):
   ADMIN_PASSWORD   a long password for /admin
   CALLMEBOT_KEY    your CallMeBot API key (see callmebot.com, free WhatsApp API)
   OWNER_PHONE      919043958064
4. Open your host's address. Your shop is at the main address, your orders at /address/admin.

If you keep the website on GitHub Pages instead
- Host only the backend as above, set ALLOWED_ORIGIN to your Pages address (for example https://yourshop.github.io).
- In public/index.html change   const API='';   to   const API='https://your-backend-address';
  then upload that index.html to GitHub Pages.

Good to know
- Payment is still a demo. Card and UPI orders are saved as "not verified": confirm payment yourself, or add a
  payment provider such as Razorpay later (it needs its own account and keys).
- Orders are stored in data/orders.json. Free hosts may sleep when idle and may erase files when they restart.
  Your WhatsApp copy is the permanent record. For permanent storage, add a database later.
- Each visitor can place 10 orders per hour. Rate limit is in server.js.
- CallMeBot's free API is for personal use and can be unreliable. For heavy use, move to the official WhatsApp
  Business Cloud API or Twilio.
