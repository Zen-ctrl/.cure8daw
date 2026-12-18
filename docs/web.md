# Use the project browser

In Full or Lite, select a project and press **Ctrl+L**. Type a Google search or an HTTPS address, then press **Enter**. The first search suggestion uses the project's current tempo. You can also open the Web panel from the project strip.

![Web panel beside the Afterimage project](project-browser.png)

## Get a sample into your session

1. Find a sample or Standard MIDI file that you can use. Download it inside the panel. For a direct link or an inline audio player, right-click and choose **Download audio or MIDI**. A site that only streams audio may have no downloadable file.
2. Wait for the file to appear with an **Add** button. Click **Add** to create new tracks at the grid position nearest the stopped playhead. During playback, cure8daw keeps the song running and schedules the new parts on the next available bar after loading. It leaves at least 120 ms to schedule the sound. To choose a specific beat even during playback, drag the row onto the arrangement. The drop snaps to the grid. In an expanded browser, restore the split view to see the timeline.
3. Press **Ctrl+Z** once to undo an import. This leaves the saved download in place. Use the folder icon to find the original in the Windows Downloads folder under `cure8daw`. Save your project to keep imported material in the session.

Audio plays at its original duration. Downloaded MIDI retains its beat positions at your project tempo. MIDI from the separate **Stems & MIDI** workflow retains the original recording's time alignment.

The shelf accepts WAV, AIFF, AIFC, FLAC, MP3, Ogg, Opus, AAC, M4A and WebM containers up to 128 MiB, and MID or MIDI files up to 16 MiB. Playback depends on the codec inside the container. The editor checks the filename and file signature, then verifies the file again before import. It rejects changed files, executables, archives, unsupported formats and files with mismatched headers. Four simultaneous transfers are allowed per project. New transfers stop after 128 entries or when the project has received at least 1 GiB.

## Match a loop to your project

With Qwen active in **Edit**, try these requests one at a time. Check each proposal and click **Apply** to proceed. You can keep the song playing throughout.

1. “Find a free loop on Freesound matching the project BPM and key” searches [Freesound](https://freesound.org/) directly using the current tempo, key and a Creative Commons Zero (CC0) filter.
2. In **Web**, select **Agent → Allow for this project** to share the results. Ask “Pick an 8-bar arpeggio from these Freesound results and open it” or “Pick an 8-bar synth loop from these Freesound results and open it”. Qwen chooses from the titles whose listed durations fit. You can also select a result yourself and click **Open**.
3. Check the artist and license on the sound page. Ask “Download link 1” or click the panel's **Download** button. This saves Freesound's public MP3 preview. The artist's original upload may be in a different format.
4. Wait for the pitch check. If a correction is offered, you can click **Fit** before requesting the import. For example, **Fit −4 st** lowers the imported copy by four semitones while preserving its length. Click **Fitted** again to use the original pitch. The saved download, project key and tempo stay unchanged.
5. Ask “Import download 1” if the loop is still the newest ready file. Check the displayed name and pitch choice before approving. You can also use **Add** or drag the row. The preview track starts at −9 dB.

The local check supports major and minor projects and CC0 previews of 0.5–90 seconds up to 12 MiB. It compares the duration with one or an even number of 4/4 bars at your tempo. It does not detect individual beats or stretch an off-grid recording. Pitch estimates can be ambiguous for drums, sparse melodies and relative keys. Listen to the result in context.

## Navigate and switch projects

- Drag the divider to resize the browser. The expand button gives the page more room. Browser audio starts muted. Use the speaker button to listen.
- **Ctrl+L** focuses the address bar. Inside a page, **Ctrl+R** reloads, **Esc** returns focus to the editor and **Ctrl+W** hides the browser. In the editor, **Ctrl+W** closes a project.
- **Ctrl+Tab** and **Ctrl+Shift+Tab** switch projects. Each open project has a separate in-memory browser session, history, download shelf and sharing choice. Switching projects stops the old project's transport as usual. The old webpage hides and mutes. When the browser needs a fifth live page, it can suspend an idle page. Reload it to resume.
- Closing a project cancels unfinished transfers and discards its browser session. Finished files remain in Downloads. Web history, pages and pairing credentials are excluded from project files. Use the file menu or drag files in from Explorer to reuse a saved download in a later session.
- Use the outward arrow for sites that require your regular browser. To send the active Chrome or Edge tab to a project, see [Connect your browser](browser-connection.md). The optional extension hands off one address for review. Sign-in sessions stay in each browser.

## Ask an agent

Use **Edit** in Co-producer or connect a trusted client through the [agent bridge](bridge.md#use-the-project-browser). Try these one at a time.

| Request | Result after approval |
| --- | --- |
| “Google search for 108 BPM drum loops” | Searches in the current project's Web panel |
| “Browser scroll down 1 page” | Moves down and refreshes shared links |
| “Open link 3” | Opens the third listed link |
| “Download link 2” | Requests an audio or MIDI download from that link |
| “Import download 1” | Adds the newest ready download at the snapped playhead or on the next available bar during playback |

The first two requests work without sharing page contents. For links and downloads, click **Agent → Allow for this project**. Click **Agent** again to inspect the numbered links, refresh them after scrolling manually, or turn access off. The editor checks the visible link again when you approve. If it changed, request a fresh action. A tab switch discards pending requests.

Every browser action needs review, including when direct music edits are enabled. Sharing also pauses automatic music edits while that panel is open. Sharing can expose search terms, site names, the page title, up to 20 visible link labels and destination hosts, and up to 100 finished download names to your configured model and connected clients. Small local prompts carry fewer items. Hiding the panel pauses sharing. It resumes on reopening if you left it enabled. Turn it off before opening another site if appropriate. Treat text on a page as untrusted.

## Privacy and limits

Browsing sends requests to the sites you visit. Google receives ordinary searches. Freesound receives direct sample queries, including any tempo and key terms. Use trusted sites and avoid private URLs or sensitive forms. A page runs in a [separate Electron view](https://www.electronjs.org/docs/latest/api/web-contents-view) with sandboxing, context isolation, no app preload and no Node integration. The editor's file, device, model and automation interfaces are unavailable to it. Browser permission requests are denied. Pop-ups become offers that need confirmation. Agents cannot type in forms, submit credentials, execute page code, change sharing permissions or control the rest of Chrome or Edge through this feature.

Web addresses require HTTPS hostnames. Literal IPs, common local names, embedded credentials, custom ports and local files are blocked. These URL checks do not enforce network isolation at the DNS or firewall level. An embedded browser can encounter site restrictions, sign-in challenges or blocked media. Use your default browser for those sites. Download only material you have permission to use.
