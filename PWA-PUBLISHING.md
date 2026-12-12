# Install BookPOS from Chrome

## Live site address

After GitHub Pages is enabled and the first deployment succeeds, BookPOS will be available at:

https://brainsparkbyzm-ai.github.io/BookPOS/

The site is intended to be installed as a Progressive Web App (PWA), not uploaded into the Chrome browser itself.

## One-time GitHub Pages setup

1. Open https://github.com/brainsparkbyzm-ai/BookPOS/settings/pages
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Save if GitHub displays a Save button.
4. Open the repository **Actions** tab and choose **Publish BookPOS to Chrome (GitHub Pages)**. The workflow should run automatically after website source changes, or can be started with **Run workflow**.

If the first workflow stops at **Configure GitHub Pages**, check that Source is set to GitHub Actions and run the workflow again.

## Install on Android Chrome

1. Open the live URL in Chrome.
2. Open Chrome's three-dot menu.
3. Choose **Install app** or **Add to Home screen**.
4. Confirm the install prompt.

## Install on desktop Chrome

1. Open the live URL in Chrome.
2. Select the Install icon in the address bar, or open **More → Cast, save, and share → Install page as app**.
3. Confirm.

## Future app updates

Push updated website code to the repository's `main` branch. GitHub Actions rebuilds and republishes the site. The service worker uses versioned caches and activates the new code. When a new version takes control of an already-open BookPOS tab, the app displays **Update BookPOS**; the user can reload at a convenient time. Reopening the installed app also fetches the current website version.

## Important data note

The IndexedDB database is origin-specific. The current localhost/browser copy and the new GitHub Pages site do not share the same database. Before using the hosted site for shop operations, export a full backup from the old BookPOS instance and restore it into the new hosted instance using **Settings → Backup & restore**. Keep the original data until the new hosted copy is verified.

Each device still has its own local store data unless the separately hosted BookPOS Cloud Sync server is configured. Website/code updates automatically reach the installed PWA; customer, sales and stock data are not automatically shared between devices by a static website alone.