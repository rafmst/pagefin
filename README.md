<p align="center">
  <img src="web/public/icons/pagefin-192.png" width="80" height="80" alt="Pagefin icon">
</p>

# Pagefin

Pagefin is an installable book catalog and reader for Jellyfin. It runs as a static React and TypeScript PWA and connects directly to your Jellyfin server.

## Screenshots

The screenshots use a sample library.

![Pagefin’s table view with book covers, library filters, and read status](docs/pagefin-library.png)

![Pagefin’s cover grid showing the same sample library](docs/pagefin-cover-grid.png)

<img src="docs/pagefin-book-details.png" width="320" alt="Pagefin book details on a phone, with Read, Download, and Mark as read buttons">

## Features

- Browse books in a cover grid or a table with Normal, Spacious, and Compact row sizes.
- Search by title or author, and filter by read status, author, or genre.
- Add or remove Jellyfin favorites with the star action, filter the library to favorites, and see the total in Statistics.
- Open a book’s detail page for its description, publication details, genres, community rating, and ISBN when Jellyfin supplies them.
- Download the original file or read EPUB and PDF books in the app. Adjust EPUB fonts, PDF zoom, and the reader’s Light, Sepia, or Dark mode.
- See chapter progress and whole-book percentage while reading. PDFs show chapter progress when chapter bookmarks are available.
- Mark books as read or unread through Jellyfin’s played state. Pagefin saves reader preferences in the browser. Reading positions reset each time a book opens.

## Run locally

Use Node.js 22.13 or later.

```sh
cd web
npm ci
npm run dev
```

Open the local URL printed by Vite and enter your Jellyfin server URL, username, and password. Include the server’s base path if it has one.

## Build and install

```sh
cd web
npm run build
npm run preview
```

Deploy the contents of `web/dist` to a static HTTPS host. Then use your browser’s install action or **Add to Home Screen**. The service worker caches the app shell. Browsing and in-app reading require access to Jellyfin, and downloads are saved through the browser.

## Deploy to Netlify

Import the repository in Netlify for automatic builds. The root `netlify.toml` sets `web` as the base directory, `npm run build` as the build command, and `web/dist` as the publish output. For a manual deploy, build locally and upload the contents of `web/dist` to Netlify.

## Jellyfin connection

- Use an HTTPS Jellyfin URL when Pagefin is deployed over HTTPS.
- If a reverse proxy restricts cross-origin requests, allow the Pagefin origin and the `Authorization` and `Content-Type` request headers. You can also serve Pagefin on the same origin as Jellyfin if their routes are configured separately.
- Enable the Jellyfin account’s media download permission for downloads and in-app reading.

Pagefin keeps the Jellyfin server address and access token in browser local storage so you can return without signing in again. Signing out clears the saved session and keeps the server address prefilled. Pagefin sends the password to Jellyfin during sign-in and never stores it.
