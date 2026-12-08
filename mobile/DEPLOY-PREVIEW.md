# SynapseDX mobile preview on Nginx

The permanent QR destination is `https://synapsedx.sbs/android/`. The Expo Web app opens at
`https://synapsedx.sbs/mobile-preview/`. A direct route for smoke testing is
`https://synapsedx.sbs/mobile-preview/#/datasets`.

## Build and artifact

The **Mobile build** workflow uploads `synapsedx-mobile-site`. The artifact extracts
with these paths at its root, which match `mobile/dist/site/` in a local build.

```text
android/index.html
android/qr.svg
android/LICENSE
android/NOTICE
mobile-preview/index.html
mobile-preview/favicon.ico
mobile-preview/_expo/static/js/web/
mobile-preview/assets/
mobile-preview/metadata.json
mobile-preview/register-sw.js
mobile-preview/sw.js
```

Set `JAVA_HOME` to JDK 17 and `ANDROID_HOME` to the Android SDK before building
with Node 22. From `mobile/`, install with `npm ci` and run `npm run build:web`.
Run `npm run build:android` to prebuild the native project and assemble the debug-signed standalone test APK in `mobile/dist/`.

The committed QR source is `mobile/web/android/qr.svg`. Configure the Android
download separately in `mobile/web/android/release.json`. The download is pending until a production-signed APK is published and configured.
To change it, supply the public HTTPS URL, APK SHA-256 and signing certificate
SHA-256 and rebuild the site. The exporter verifies the download, signature,
package and fingerprints before enabling the button. Use `null` for pending.
The landing page never uses a CI artifact as its download URL.

The scoped service worker caches the preview shell and its bundled resources
after the first online visit. Public API responses use the app’s own data cache
and update timestamps.

## Nginx deployment

Extract both directories into `/srv/www/synapsedx-mobile/current/` on the HTTPS
vhost for `https://synapsedx.sbs`. Include the default Nginx MIME types at the HTTP level
(`include /etc/nginx/mime.types;`). Add these locations to the existing
`server` block alongside its current application and API routes.

```nginx
location = /android { return 308 /android/; }
location = /mobile-preview { return 308 /mobile-preview/; }

location = /android/ {
    root /srv/www/synapsedx-mobile/current;
    add_header Cache-Control "no-cache";
    try_files /android/index.html =404;
}
location ^~ /android/ {
    root /srv/www/synapsedx-mobile/current;
    try_files $uri =404;
}
location = /mobile-preview/ {
    root /srv/www/synapsedx-mobile/current;
    add_header Cache-Control "no-cache";
    try_files /mobile-preview/index.html =404;
}
location = /mobile-preview/sw.js {
    root /srv/www/synapsedx-mobile/current;
    add_header Cache-Control "no-cache";
    try_files $uri =404;
}
location ^~ /mobile-preview/ {
    root /srv/www/synapsedx-mobile/current;
    try_files $uri =404;
}
```

The preview uses static hash routes. The browser handles the hash locally.
Missing assets should return 404. The built-in product API remains at its
current URL. The mobile preview reads the public endpoint `https://synapsedx.sbs/v1/capabilities/datasets`
without credentials.

## VPS smoke checks

```bash
curl -fsSI https://synapsedx.sbs/android/
curl -fsSI https://synapsedx.sbs/android/qr.svg
curl -fsSI https://synapsedx.sbs/mobile-preview/
curl -fsSI https://synapsedx.sbs/mobile-preview/sw.js
curl -fsS https://synapsedx.sbs/mobile-preview/ | grep '/mobile-preview/_expo/'
```

Open the landing page and follow **Xem trên web**. Open the direct hash route
above in a fresh tab and reload. Check that JavaScript, fonts and images load
under `/mobile-preview/`, and that DevTools shows successful public GETs.
After the service worker activates, switch DevTools offline, reload, and check
the app shell and saved timestamp. Scan the landing page QR and compare it with
the permanent URL above. Verify that the release button goes to the approved
production APK or is disabled when publication is pending.
