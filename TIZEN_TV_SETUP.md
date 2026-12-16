# Installing MyGym TV on Samsung Tizen Smart TV

MyGym TV includes full **Samsung TV Remote D-Pad**, **Back (`10009`)**, and **Color-Button** support so you never have to move a slow browser cursor from 15 feet away.

## TV Remote Controls (No Cursor Needed)
- **D-Pad Up / Down / Left / Right**: Moves focus cleanly between cards, workouts, days, modals, and music dock buttons with a bright gold-ring highlight.
- **Enter / OK**: Selects the highlighted option or button.
- **Back / Return (`10009`)**: Closes any open popup/celebration, returns from **Workout -> Home**, or **Home -> Landing**.
- **Color Keys during Active Workout**:
  - **Green**: Start / Next Set
  - **Blue**: Complete Set / Finish Workout & Log Weights
  - **Yellow**: Pause / Start Rest Timer
  - **Red**: Stop / Reset Set Timer
- **Media Track Next / Previous**: Steps forward/back between today's workouts.

---

## Install Directly on Samsung TV (`.wgt`)

Samsung Smart TVs require `.wgt` apps to be signed with a **Samsung Distributor Certificate** before sideloading over Wi-Fi.

### Recommended: Hosted Tizen App (`tizen/config.hosted.xml`)
Best if you want **Spotify Web Playback SDK & HTTPS OAuth** to work inside the installed TV app icon (Spotify forbids `file://` redirect URIs).

1. Deploy your Cloudflare Worker (`npx wrangler deploy` or via Cloudflare Git auto-deploy) and note your URL, e.g. `https://mygym-tv.<your-subdomain>.workers.dev`.
2. Edit [tizen/config.hosted.xml](file:///c:/Users/Vinod%20Teppala/antigravity/mygym/tizen/config.hosted.xml) and replace `https://mygym.YOUR_SUBDOMAIN.workers.dev` with your live Worker URL.
3. Add `https://mygym-tv.<your-subdomain>.workers.dev/callback` as a Redirect URI in your Spotify Developer Dashboard.
4. Package & sign in **Tizen Studio** (or Samsung TV SDK CLI).

### Option B: Standalone Bundled Tizen App (`dist/mygym-tv.wgt`)
1. Point the static build at your deployed Cloudflare Worker API for household sync:
   ```powershell
   $env:VITE_API_BASE="https://mygym-tv.<your-subdomain>.workers.dev"
   npm.cmd run build:tizen
   ```
2. This creates `dist/tizen-app/` and `dist/mygym-tv.wgt` (unsigned).

---

## Sideloading Steps (Samsung Tizen TV + Tizen Studio)
1. **Install Tizen Studio** on Windows with the **TV Extensions** & **Samsung Certificate Extension** installed via Package Manager.
2. **Create a Samsung Certificate** in Tizen Studio -> **Certificate Manager** (`Samsung` -> `TV`, sign in with your Samsung account, and generate both Author + Distributor certificates using your TV's DUID).
3. **Enable Developer Mode on your Samsung TV**:
   - Open the **Apps** screen on your TV.
   - Press `1` `2` `3` `4` `5` on the remote.
   - Toggle **Developer Mode** to **ON**, enter your PC's local IP address, and restart the TV if prompted.
4. **Connect & Install**:
   - Open Tizen Studio **Device Manager** -> **Remote Device Manager** -> `+` -> enter your TV's local IP -> toggle **Connect** on.
   - Sign and install the `.wgt`:
     ```powershell
     tizen package -t wgt -s <your-cert-profile> -o dist -- dist\tizen-app
     tizen install -n dist\mygym-tv.wgt -t <YOUR_TV_TARGET>
     ```
5. **MyGym TV** now appears directly on your Samsung TV App bar and launches straight into `"Who is training right now?"` controlled cleanly by your TV remote!
