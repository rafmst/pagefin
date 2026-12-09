# Pagefin

<img src="web/public/icons/pagefin-192.png" width="96" height="96" alt="Pagefin app icon">

Pagefin is a self-hosted ebook library and reader for Umbrel. Browse your Jellyfin books, read EPUBs and PDFs in your browser, and pick up where you left off.

![Pagefin library open in Firefox, showing a grid of book covers](docs/pagefin-library.png)

- **Make reading comfortable.** Customize EPUB fonts and text size, zoom in on PDF pages, and choose a light, sepia, or dark reading mode.
- **Share your library.** Invite other readers and give each person their own shelf, reading progress, and star ratings.
- **Keep track of every book.** Pagefin saves your place automatically in EPUBs and PDFs. You can also download other ebook formats and track your progress manually.
- **Find your next read.** Search the Hardcover catalog from within Pagefin.
- **Open Pagefin like an app.** Install it from a supported browser for a dedicated reading window or add it to your home screen.

## Hardcover catalog

Pagefin uses Hardcover for online search, book details, ratings, series and recommendations. Create a personal access token with **read:catalog:data** and **read:catalog:search** on the [Hardcover API settings page](https://hardcover.app/account/api). Set `HARDCOVER_API_TOKEN` in the Pagefin server environment, or put the token in a private file beside the Pagefin data file, appending `.hardcover-token` to its name. With the default data path, that file is `data/pagefin.json.hardcover-token`. Restart Pagefin to load a new token.

## Technology

Pagefin uses Go for the backend and React, TypeScript, and CSS for the frontend. Vite builds the web app, and EPUB.js and PDF.js power the reader.
