# aurora

Live aurora monitor for southwest Iceland: https://figtracer.github.io/aurora/

One static `index.html`, no build step. The browser fetches NOAA SWPC real-time solar wind and Kp data and Open-Meteo cloud cover every 60 s. All times are UTC.

Phone alerts: `alert/check.mjs` runs every 5 min in GitHub Actions. It applies the same rules as the page and pushes to an ntfy topic, which is stored in the `NTFY_TOPIC` secret. Run `node alert/check.mjs --selftest`, or `DRY_RUN=1 node alert/check.mjs` to see the current decision.

Hike page for Reykjaborg + Lali above Hafravatn: https://figtracer.github.io/aurora/hike/
