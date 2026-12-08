# Pagefin

Pagefin is a self-hosted ebook library and reader for Umbrel. It pulls books from Jellyfin and gives each Pagefin account its own reading shelf and saved place. The frontend uses React, TypeScript, and plain CSS. Go serves the API and the built frontend.

## Local development

Install Go 1.26+ and Node.js 24+. From the repository root:

```sh
npm --prefix web ci
make dev
```

Open [http://localhost:5173](http://localhost:5173). Vite provides hot reload and forwards API requests to Go on port 8080. Go changes take effect after restarting `make dev`. Run `make backend` and `make frontend` in separate terminals if you want to restart the backend independently.

Run `make test` for the Go integration tests. Run `make build` then `make run` to serve the production build at [http://localhost:8080](http://localhost:8080). You can also use `docker compose up --build` for a local production-style run.

## Connect Jellyfin and invite a reader

1. On first launch, enter the Jellyfin URL and sign-in credentials for a Jellyfin account with access to the Books library and permission to download media. The Pagefin server needs direct network access to that URL. For a Tailscale address, verify that the host or container running Pagefin can resolve and reach it.
2. Create the first Pagefin account. It can manage the shared Jellyfin connection and invite other readers.
3. In **Settings → Invite a reader**, create an invite code. Share it with the other reader, who selects **Create an account with an invite** on the Pagefin sign-in screen. Codes are single-use and expire after 24 hours.

Open an EPUB or PDF to save your position automatically as you read. You can also change the reading status or enter a percentage from any book's details. Other ebook formats can be downloaded and tracked manually. Reading data stays in Pagefin and is separate from Jellyfin's playback data. Rate books from their details using one to five stars. Your rating belongs to your Pagefin account.

Use **Search online** in the sidebar or a book's details to search [Open Library](https://openlibrary.org/) inside Pagefin. The Pagefin server contacts Open Library for results. Each result links to its catalog entry.

Pagefin stores its data in `data/pagefin.json` by default, or under the Umbrel app's data directory when deployed there. Back up the entire data directory, which includes the Jellyfin access token, account hashes, invites, and progress. Jellyfin passwords are used for setup only.

## Install Pagefin as an app

Open Pagefin over HTTPS or from localhost. Use your browser's **Install Pagefin** option, or **Share → Add to Home Screen** in Safari on iPhone or iPad. Pagefin opens in a standalone window. The offline screen helps you reconnect when the server is unreachable. Books, account data, and progress stay on the server.

The reader offers ten EPUB font choices, font size, and light, sepia, or dark mode. Bookerly uses the installed font when available and falls back to Source Serif 4. PDF reading uses page zoom and color mode. Preferences are saved per reader in the current browser. The reader footer shows chapter progress and the percentage of the whole book.

## Install on Umbrel

The repository includes an [Umbrel community app store](https://github.com/getumbrel/umbrel-community-app-store) definition and the `pagefin-reader` app manifest. The app uses Pagefin's own reader sign-in so each person can open it independently.

1. Publish a fork of this repository so Umbrel can add it as a community app store.
2. Build the image locally on the Umbrel host from a checkout of the same version:

   ```sh
   docker build -t pagefin:0.1.0 .
   ```

   If you build on another machine, build for your Umbrel's architecture and load the tagged image on Umbrel with `docker save` and `docker load`. The shipped manifest uses the locally loaded image.
3. Add your fork's Git URL to Umbrel's **Community App Stores**, then install **Pagefin** from that store and open it to finish setup. The manifest uses app port 8765.

For a store others can install from without preloading an image, push a multi-architecture image to your registry, set the app's image to the published tag or digest, and remove `pull_policy: never`.

## License

MIT. See [LICENSE](LICENSE).
