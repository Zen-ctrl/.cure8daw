# Send one Chrome or Edge tab to a project

The Web panel and Google search work without this extension. **Send to cure8daw** adds a toolbar button in Chrome or Edge on the same PC. Click it to offer the current page address to a project. You choose whether to open the link in cure8daw. The page loads in that project's own browser session.

## Set up the toolbar button

1. In either edition of cure8daw, click **Web → Connect → Extension folder**. Keep that folder open. If working from a source checkout, use the [extension directory](../extension) containing `manifest.json`.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge. Turn on **Developer mode**, click **Load unpacked** and select the `browser-extension` folder from step 1. Pin **Send to cure8daw** to the browser toolbar. See the [Chrome instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) or [Edge instructions](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading) if necessary.
3. Back in cure8daw, select **Copy pairing code**, then **Done**. This starts the local connection. Keep the code private and out of prompts, screenshots and chats. If your computer stores clipboard history, it may retain a copy.
4. Click the extension icon to open its setup page, or right-click it and select **Options**. Paste the code and click **Connect**. The connection uses a [session storage area](https://developer.chrome.com/docs/extensions/reference/api/storage) in your browser. Pair again after a browser or DAW restart, or after reloading the extension.

## Send a page

Try a public HTTPS page about a piano scale. In Chrome or Edge, click the cure8daw icon. An **OK** badge means the address reached the DAW. Return to cure8daw, select the intended project and click **Web**. Check the host and full address, then click **Open link** or dismiss the offer. The project active when you confirm gets the page. Only one offer can wait at a time.

- The extension reads the URL on an explicit [toolbar click](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab). There is no automatic tab synchronization. Agent access to a project's Web panel is a separate setting. This connection cannot control Chrome or Edge, read their history, copy a login or import existing browser downloads.
- The URL may include query strings, search terms or sensitive values. Avoid private links, sign-in pages, meeting invitations and payment pages. The extension drops the fragment after `#` and rejects embedded credentials and common authentication parameters. These checks cannot identify every secret.
- Browser-internal pages, files, private windows, HTTP pages, custom ports, IP addresses and local hostnames are unsupported. Some sites require signing in again or running in the external browser.

## Disconnect or troubleshoot

- Choose **Web → Connect → Disconnect** in cure8daw to stop the listener and invalidate its code. Choose **Forget pairing** on the extension's options page to erase the browser's in-memory copy. Removing the extension through the extensions page also disables the toolbar button.
- If clicking the button returns to setup, copy the current code again. Choose **Forget pairing** first if an older code is present. If the service cannot start, close a competing instance using `127.0.0.1:38928` before trying again. No public port or network permission is needed.
- A **!** badge indicates an unsupported address. A **…** badge means a link is pending or too many requests arrived. Review any outstanding offer, then wait ten seconds before retrying. If a managed browser disallows unpacked extensions, paste the address directly into the Web panel with **Ctrl+L**.

## Local protocol and checks

The listener starts only on request. The extension has [host permission](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) for the local port. It has no content scripts. A fresh challenge lets the extension verify the DAW using a session key before sending an address. A one-use HMAC bearer proof binds the accepted address to the extension origin and the challenge. The challenge expires after ten seconds. The pairing code itself stays off the wire. The listener has no file, model or editor command endpoints.

Run `node --test tests/web-connect.test.js` for the protocol tests. Separate checks in isolated headless Microsoft Edge and Chrome for Testing profiles used a synthetic tab URL. They verified pairing, the extension worker's link handling, a single local callback and forgetting the code. A physical toolbar click in a regular desktop browser remains unverified.
