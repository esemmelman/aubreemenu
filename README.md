# Aubree's Learning Menu

The centered main menu opens one subject at a time. Each item opens in the current tab. Use the Back arrow in the title row to return to the previous page.

Admin unlocks controls to add, rename, and delete menus from the main screen and to add, edit, and delete links inside each menu. Deleting a menu also deletes its links after confirmation. Select Admin again to change the passcode or lock editing. Locking or reloading hides editing controls. The same browser can reopen Admin without a prompt for 90 days after a successful passcode login.

In Admin, drag a reorder handle to move a menu or link. You can also focus the handle and press Up or Down. The order is saved for everyone.

## Deployment

Frontend: https://esemmelman.github.io/aubreemenu/

Backend: Supabase project `fgomaujsdblpzxhnnqrg` (`bnaimitzvah`). This app uses its own `aubreemenu_*` tables and database functions and the `aubreemenu-api` Edge Function.

The Edge Function verifies passcodes using a salted PBKDF2-SHA256 hash with 210,000 iterations. Thirty failed passcode attempts per IP in fifteen minutes are allowed. A successful login issues a random token stored in that browser. The database stores only the token hash and enforces a fixed 90-day expiry. Changing the passcode keeps the current browser's session and revokes other remembered sessions. Database tables have RLS enabled and are accessed by the Edge Function's service role. Listing is public, and writes require admin authentication. The Edge Function handles authentication with platform JWT verification disabled.

The migrations create the tables and seed the default subject menus. When deploying to a new backend, provision a separate random salt and PBKDF2 hash in `aubreemenu_admin_v1` through trusted server tooling. Never put the plaintext passcode or service role key in frontend code or source control.

## Local development

Run `npm ci`, then `npm run dev`. The local frontend connects to the deployed backend. Run `npx playwright install chromium`, then `npm test` for browser tests using a mocked API; these do not change live data. Static hosting only needs `index.html`, `style.css`, and `app.js`.
