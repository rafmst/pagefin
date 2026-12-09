# Pagefin

Pagefin is an installable React and TypeScript web app for Jellyfin book libraries. Enter your Jellyfin server URL and credentials to browse, download, and open EPUB or PDF books. All formats supplied by Jellyfin can be downloaded. The Read badge comes from Jellyfin's played state. **Mark as read** and **Mark as unread** update that state on Jellyfin. The reader starts at the beginning every time.

## Run locally

Use Node.js 22.13 or later.

```sh
cd web
npm ci
npm run dev
```

## Build and install

```sh
cd web
npm run build
npm run preview
```

Deploy the contents of `web/dist` to a static HTTPS host. Use your browser's install action or Add to Home Screen. The service worker caches the app shell. Browsing and opening books require access to Jellyfin. Downloaded files are saved through the browser.

Pagefin connects directly to Jellyfin from the browser. Use an HTTPS Jellyfin URL with an HTTPS deployment and include any configured base path. If your Jellyfin reverse proxy restricts cross-origin requests, allow the Pagefin origin and the `Authorization` and `Content-Type` request headers. Serving Pagefin on the same origin as Jellyfin also works if their routes are configured separately. The Jellyfin account needs permission to download media for both downloads and in-app reading.

The browser keeps the access token in session storage. Pagefin does not store the password or persist reading positions.
