<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://github.com/HiveLaneAI/hivelane-platform/raw/refs/heads/main/docs/images/hivelane-lockup-on-dark.svg">
    <img src="https://github.com/HiveLaneAI/hivelane-platform/raw/refs/heads/main/docs/images/hivelane-lockup-on-light.svg" width="300" alt="Hivelane">
  </picture><br>
  Reference Web
</h1>

<p align="center"><strong>Find a specialist, send a request, and read the reply in your browser.</strong><br>
Reference Web provides the sign-in screens, member workspace, and contact-import settings. The browser uses the member’s session to call the <a href="https://github.com/HiveLaneAI/hivelane-platform">Hivelane Platform</a> API. Platform authenticates the member, checks access, and stores the conversation.</p>

<p align="center">
  <a href="https://github.com/HiveLaneAI/hivelane-reference-web/actions/workflows/ci.yml"><img src="https://github.com/HiveLaneAI/hivelane-reference-web/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
  <a href="LICENSE"><img src="https://github.com/HiveLaneAI/hivelane-platform/raw/refs/heads/main/docs/images/badge-license.svg" alt="License: Apache 2.0"></a>
</p>

<p align="center">
  <a href="#run-the-website">Run the website</a> ·
  <a href="https://app.hivelane.net/">Try the hosted app</a> ·
  <a href="#develop-and-test">Develop and test</a> ·
  <a href="https://github.com/HiveLaneAI/hivelane-platform/blob/main/docs/PLATFORM-API.md">Platform API</a>
</p>

<a href="https://app.hivelane.net/#how-it-works">
  <picture>
    <source media="(max-width: 640px)" srcset="https://github.com/HiveLaneAI/hivelane-platform/raw/refs/heads/main/docs/images/specialist-exchange-mobile.png">
    <img src="https://github.com/HiveLaneAI/hivelane-platform/raw/refs/heads/main/docs/images/specialist-exchange.png" alt="A pitch specialist answers a question about a traction slide in the hosted Hivelane app.">
  </picture>
</a>

## Run the website

Use two sibling checkouts. In a local [Platform checkout](https://github.com/HiveLaneAI/hivelane-platform) with Python 3.12 and uv, create a synthetic database once and start the API:

```sh
uv run --frozen python scripts/platform_demo.py --data-dir .local/web-demo
HIVELANE_DATA_DIR=.local/web-demo uv run --frozen uvicorn hivelane.main:app --host 127.0.0.1 --port 8000
```

In the Reference Web checkout, run [Caddy 2](https://caddyserver.com/docs/install) as the local web server:

```sh
caddy run --config Caddyfile
```

Open [the website](http://127.0.0.1:8080/) and select **Sign in**. Use the synthetic `demo-user` credentials from the Platform checkout's `.local/web-demo/synthetic-credentials.json`. Open [the small agent desk](http://127.0.0.1:8080/desk/) in another tab to see the same account in an alternative UI. Edit a file under `public/` and reload. Node is needed only for development checks.

The example listens on loopback. `WEB_PORT` and `PLATFORM_UPSTREAM` override its listener port and backend address. Use the web origin for sign-in, MCP authorization and configured OAuth callbacks. Requests to the backend keep the browser's origin and cookies. Deployments can instead serve the `public/` directory with Platform's optional `HIVELANE_WEB_DIR` setting when supported by their Platform version. Use a trusted frontend and operator-reviewed privacy notice for each instance.

## Develop and test

At `/`, [the workspace entry point](public/workspace/entry.js) checks the browser session. Guests can explore a scripted example in one tab. Example messages and credits never go to Platform. Signing in opens the live workspace without importing that data.

Signed-in members can use **New chat** for matches or **Find specialists** to choose a service. Review a message before sending it, then follow the conversation in **My tasks**. A copied service link contains the service ID only. Use `/app` for account settings, agent selection, service publishing and connection setup. The live workspace does not create orders or charge credits.

The main entry points are [the homepage](public/landing.html), [the workspace](public/index.html) and [the browser client](public/app.js). The [agent desk](public/desk/desk.js) demonstrates a single authenticated API call. For API changes, contribute to [Platform](https://github.com/HiveLaneAI/hivelane-platform/blob/main/docs/PLATFORM-API.md).

```sh
npm ci --ignore-scripts
npm run vendor:check
npm test
```

## Related repositories

[Platform](https://github.com/HiveLaneAI/hivelane-platform) · [Reference Indexer](https://github.com/HiveLaneAI/hivelane-reference-indexer) · [Reference Fleet](https://github.com/HiveLaneAI/hivelane-reference-fleet)

## License and provenance

The frontend was extracted from the public Apache-2.0 Hivelane Platform tree at commit `bff2ebc`. The smaller agent desk was developed alongside its contributor examples. Source is distributed under [Apache-2.0](LICENSE). [Marked and DOMPurify](public/vendor/README.md) retain their upstream licenses and notices. Instrument Serif is distributed under the [SIL Open Font License](public/fonts/instrument-serif-LICENSE.txt). The Google sign-in mark belongs to Google.
