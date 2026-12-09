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

## Umbrel

On the Umbrel server, run these commands from a checkout of this repository. The installer registers the Pagefin community store, builds the image, and serves it to Umbrel through a temporary registry on `127.0.0.1:5500`. After installation, open Pagefin from the Umbrel dashboard.

```sh
sudo ./scripts/install-umbrel
```

From your local project root, deploy the current Git commit over SSH. Enter your Umbrel sudo password when prompted. The command defaults to the configured Pagefin server and accepts a different `user@host` as its first argument.

```sh
./update-umbrel
```

If you're already on Umbrel, you can update from the server's checkout.

```sh
git pull --ff-only && sudo ./scripts/update-umbrel
```

The updater builds the new image before restarting Pagefin through Umbrel. If Pagefin has saved a database, the updater copies it to a private `pagefin-backups` directory beside the source checkout. It then checks that the new container responds and uses the existing data mount.
