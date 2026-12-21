export function extraGuides({ mod, alt, mac, windows, browser, firefox, lite, arch, label }) {
  const out = []
  const section =
    (name) =>
    (id, title, steps, keywords = '', action, tips = []) =>
      out.push({ id, title, steps, keywords, section: name, tips, ...(action ? { action } : {}) })
  const add = section('Select and arrange')
  add(
    'selection-start',
    'Select a group with a box',
    [
      'Find an empty spot beside the first clip in the arrangement. Start below or above the row if the space is tight.',
      'Hold the main mouse button and drag diagonally across the clips. The box picks up every clip it touches. Hold near a visible edge to scroll.',
      'Release and check the count on the Select button. Drag from the middle of any highlighted clip to move them together.',
      'Press Esc to clear the group. During a drag, Esc cancels that drag.',
    ],
    'marquee rectangle lasso multi selection all items',
    'pickMenu',
    ['Zoom out with ' + mod + ' and the mouse wheel if there is no empty space in view.'],
  )
  add(
    'selection-toggle',
    'Pick separate clips or notes in any order',
    [
      'Click your first clip, or open Clip and click a note in the piano roll.',
      'Hold ' +
        mod +
        ' and click each extra item. Keep the pointer away from the right edge when selecting a note.',
      'Click an item again with ' +
        mod +
        ' held to take it out of the group. Release the key before moving the group.',
    ],
    'toggle multiselect multiple noncontiguous command control',
  )
  add(
    'selection-range',
    'Select a range from first to last',
    [
      'Click the first clip, then hold Shift and click the last clip on that track. You can work backwards too.',
      'Check which clips start between those two points. Across tracks this includes the rows between your two clicks.',
      'In the piano roll, Shift selects by start time across all pitches, including chords. Use a box to limit the pitch range.',
      'To keep earlier picks as well, hold ' + mod + ' with Shift when you click the last item.',
    ],
    'shift range contiguous consecutive row line',
  )
  add(
    'selection-all',
    'Select all clips on a track or in a project',
    [
      'Click a track header or empty space on that track. Press ' +
        mod +
        '+A for the track. Press again to expand to the arrangement.',
      'After clicking a clip, ' +
        mod +
        '+A selects clips throughout the project. For just one track, use ' +
        mod +
        '+Shift+A.',
      'For the same choices with the mouse, use Select at the bottom. The button shows a count while a group is active.',
      'In a text field the shortcut selects text. Click back in the arrangement first.',
    ],
    'ctrl a cmd a select all tracks keyboard shortcut',
    'pickMenu',
    browser ? ['The browser may take a shortcut first. The Select menu stays available.'] : [],
  )
  add(
    'selection-notes',
    'Select multiple notes in the piano roll',
    [
      'Click a MIDI clip and open Clip. Use the pointer tool so dragging on the grid selects notes.',
      'With the pencil on, hold Shift while dragging across empty space to select instead of drawing. It adds the notes you touch to your existing picks.',
      'Click a note and press ' + mod + '+A for every note in this clip, or use Select → All notes in clip.',
      'Drag a highlighted note to change timing and pitch together. Scale lock can adjust pitches. Keep the notes within the clip.',
    ],
    'piano roll select all midi chord box pencil',
    'tabClip',
  )
  add(
    'selection-move',
    'Move several clips without losing their spacing',
    [
      'Make a group. Unfreeze any frozen tracks in it before changing their clips.',
      'Drag from the middle of a highlighted clip. Each clip stays on its own track. The one you grab follows the snap setting.',
      'Hold ' +
        alt +
        ' as you move to ignore the grid. To allow an overlap, press Shift after starting the drag and hold it through release.',
      'Release the mouse. If you see Occupied, make more room or change the overlap setting. Press ' +
        mod +
        '+Z to undo the whole move.',
    ],
    'horizontal move overlap layer snap together',
  )
  add(
    'selection-paste',
    'Copy selected music to another project',
    [
      'Open both projects as tabs. Select clips across one or more tracks, or select notes inside one clip.',
      'Press ' +
        mod +
        '+C. Switch tabs and put the playhead at the destination. For notes, click the MIDI clip that should receive them.',
      'Press ' +
        mod +
        '+V. Clips go on matching free tracks or on new tracks if the destination is busy. Check the destination track sound and tempo.',
      'For another copy, move the playhead before pasting again. Undo in the destination project.',
    ],
    'copy paste clipboard tracks across tabs transfer',
  )
  add(
    'selection-duplicate',
    'Repeat or remove a group',
    [
      'Check the selected count. Press ' +
        mod +
        '+D or choose Duplicate selection from the count button. The copies start after the span you picked.',
      'The copies are selected. Drag one to adjust the whole repeated section. Repeating a group of notes can extend its clip.',
      'Choose Delete selection to remove a group. Check the count first. Use ' + mod + '+Z to restore it.',
    ],
    'duplicate repeat delete remove undo',
    'pickMenu',
  )
  const help = section('Manual and updates')
  help(
    'guide',
    'Follow a guide while you work',
    [
      'Open Manual at the bottom. Type a few words, such as microphone or scale lock. Choose a result.',
      'Choose Show me to follow the steps. When a shortcut to a panel is available, the guide opens it for you. Confirm if a review appears.',
      'Use Next when you finish each step. You choose when to edit, record or save. Use Manual to return or Close to leave the guide.',
      'In Co-producer type /help and a topic for an offline answer. Try /help select all.',
    ],
    'help coach tour how to f1 manual assistant',
  )
  const steps = browser
    ? [
        'Save a .cure8 download for every open project. Check the files in Downloads before closing the studio tab.',
        'Get the ' +
          (firefox ? 'Firefox' : 'Chromium') +
          ' ZIP. Unpack it and replace the files in the same extension folder. Keep manifest.json at its top level.',
        firefox
          ? 'In about:debugging#/runtime/this-firefox click Reload beside CURE8 Studio. After a restart use Load Temporary Add-on and select manifest.json again.'
          : 'On your extensions page find CURE8 Studio and click Reload. Keep the same browser profile and folder.',
        'Reopen the studio. Check the version in Settings and open a saved project.',
      ]
    : [
        'Save each project and keep a backup copy. Export any custom tools. Quit the app before replacing it.',
        'Choose ' +
          label +
          ' from Downloads. Stay with ' +
          (lite ? 'Lite to keep the smaller install.' : 'Full to keep the bundled model.') +
          ' Check the new version before continuing.',
        ...(windows
          ? [
              'Run the downloaded installer using the same Windows account. Keep the previous location if asked. You do not need to remove the old version first.',
            ]
          : mac
            ? [
                'Open the ' +
                  (arch === 'arm64' ? 'Apple silicon' : 'Intel') +
                  ' disk image. Drag cure8daw into Applications. If Finder asks, choose Replace after checking the existing copy. Eject the image.',
              ]
            : [
                'Mark the downloaded AppImage executable in its file permissions. Launch it and check a project copy before replacing an older file.',
                'If a shortcut points to the old filename, change its target to the new AppImage. Keep one working version until you finish checking.',
              ]),
        'Open Settings to check the installed version. Check the selected audio device and your extensions before a session.',
      ]
  help('update', 'Update ' + label, steps, 'install new version replace upgrade download wizard', 'updates', [
    'Downloading alone does not change the running copy. Use the archive for older releases. Keep a backup made with the older version in case you need to go back.',
  ])
  const ext = section('Extension workshop')
  ext(
    'tool-import',
    'Import a .cure8ext music tool',
    [
      'Open Extensions and choose Import file. Select a .cure8ext package from a source you trust.',
      'Check the name, commands and controls. Export the existing copy before replacing a tool that you customized.',
      'Install the tool and open it from Installed. Choose Preview to check the edits. Apply only when the changes look right.',
      'To stop using it, open the installed tool and choose Disable. You can enable it again later.',
    ],
    'package custom extension install file',
    'extensions',
  )
  ext(
    'tool-build',
    'Create and export a reusable command',
    [
      'Open Extensions → Create. Enter a short name and choose an example or describe an edit.',
      'Choose Local phrases to work offline. Click Create draft and read the proposed commands.',
      'Use Edit JSON to adjust a draft. Check the controls, then export a copy to share or install it locally.',
      'Open the installed copy and preview it on a practice project before applying it.',
    ],
    'build developer macro export json',
    'extensions:create',
  )
  for (const [id, name, setup, job] of [
    [
      'answer-back',
      'Answer Back',
      'Select a MIDI clip with a short phrase.',
      'Set the pitch shift in semitones. The reply reverses the order of the notes.',
    ],
    [
      'break-builder',
      'Break Builder',
      'Move the playhead to the bar where the beat should start.',
      'Set the length and bass level. Check the new drum and bass parts together.',
    ],
    [
      'echo-lane',
      'Echo Lane',
      'Select an audio or MIDI clip and leave room after it.',
      'Set the gap. Use zero for a repeat without a pause.',
    ],
    [
      'glass-steps',
      'Glass Steps',
      'Choose a key and scale. Position the playhead.',
      'Set the release. Shorter releases give the new lead more space between notes.',
    ],
    [
      'midnight-changes',
      'Midnight Changes',
      'Choose a key and scale for the new piano part.',
      'Choose the beats per chord. Listen for the seventh chords on scale degrees 2, 5, 1 and 4.',
    ],
    [
      'pocket-reset',
      'Pocket Reset',
      'Select a MIDI rhythm clip.',
      'Start with small changes. The tool snaps to sixteenth notes and varies timing and velocity.',
    ],
    [
      'side-light',
      'Side Light',
      'Select a supporting track.',
      'Set pan and reduce the level. Try the opposite direction on a second harmony.',
    ],
    [
      'velvet-room',
      'Velvet Room',
      'Select a bright track.',
      'Choose the reverb and filter cutoff. A lower cutoff softens the highs.',
    ],
  ])
    ext(
      'tool-' + id,
      'Use ' + name,
      [
        setup,
        'Open Extensions → Installed and choose ' + name + '. Enable it if necessary.',
        job,
        'Click Preview, check the targets and click Apply. Play the section. Press ' + mod + '+Z to undo.',
      ],
      'included extension music tool',
      'extensions',
    )
  ext(
    'companions',
    'Use CURE8 Companions in a plug-in host',
    [
      'Keep the .cure8ext tools for direct edits inside CURE8. Companion plug-ins are playable versions for compatible desktop hosts.',
      browser
        ? 'Save your project. A browser cannot load a native VST. Open a desktop host to continue.'
        : 'Close the host. Get the Companions ZIP for your host’s operating system and processor from Extensions on cure8.media.',
      'Extract the ZIP. Follow its README to copy the VST3 bundles or VST2-compatible files into a folder the host scans. Rescan in the host.',
      'Load Answer Back, Break Builder, Glass Steps, Midnight Changes or Pocket Reset on an instrument track. Send MIDI notes. Insert Echo Lane, Side Light or Velvet Room on a track carrying audio.',
    ],
    'vst vst2 vst3 plugin daw effect instrument',
    undefined,
    ['These plug-ins make or process sound. They cannot edit the host timeline or write new MIDI clips.'],
  )
  if (browser) return out
  const agent = section('Web and automation')
  agent(
    'web-download',
    'Find and add audio from the web',
    [
      'Choose Web or press ' +
        mod +
        '+L. Enter an HTTPS address or search terms. Check the license before using a sound.',
      'Download a file or right-click a direct link and choose Download audio or MIDI. Wait until the row shows Add.',
      'When available, select Fit to adjust a copy to the project key. Click Add at rest to import near the playhead, or while playing to join at the next available bar.',
      'To choose a specific time, drag the downloaded row to the arrangement. Undo removes the edit and keeps the download.',
    ],
    'browser sample google fit search freesound',
  )
  agent(
    'web-share',
    'Let an assistant work with web results',
    [
      'Ask to find a free loop on Freesound matching the project BPM and key.',
      'In Web → Agent choose Allow for this project only if you want to share the results. Ask for an eight-bar loop from the list.',
      'Check the suggested page, creator and license. Choose a download and verify the name and pitch before adding it.',
      'Turn off sharing when done. Keep private pages out of shared results.',
    ],
    'web agent match loop download',
  )
  agent(
    'send-tab',
    'Send one Chrome or Edge page to CURE8',
    [
      'Choose Web → Connect → Extension folder. In Chrome or Edge open the extensions page. Enable Developer mode and click Load unpacked.',
      'Select the browser-extension folder. Pin Send to cure8daw. This is the connection helper, separate from Browser Studio.',
      'In CURE8 choose Copy pairing code and Done. Open the helper options, paste the code and choose Connect. Keep the code private.',
      'Open the page you want and click the helper. Pair again after restarting either app or reloading the helper.',
    ],
    'connect browser extension pairing tab',
  )
  agent(
    'connect-json',
    'Connect a custom local assistant',
    [
      'Start your trusted local service on 127.0.0.1. Check its port and path.',
      'Open AI connections and select Custom agent · JSON. Enter the port and path, usually /v1/assist. For a chat completions server use OpenAI-compatible.',
      'Choose Use connection. Ask a question first. Check the service’s privacy settings before sharing a project. A local endpoint can still call an online model.',
    ],
    'harness api json endpoint server',
    'connections',
  )
  agent(
    'agent-manual',
    'Read the manual from a connected agent',
    [
      'In AI connections start the bridge. Copy the displayed URL and store the bearer key in your client’s secret field. Close the dialog.',
      'For MCP choose Streamable HTTP and the displayed local /mcp endpoint. Have the client call cure8_state with {"manual":"select all"}.',
      'For REST use GET /v1/state?manual=select%20all with the same bearer authorization. Read the edition and matching steps. This query returns no project tracks.',
      'Use cure8_tools to check supported actions before requesting an edit. Review proposals in the app. Stop the bridge when finished.',
    ],
    'llm agent manual mcp token rest api bridge',
    'connections',
  )
  const exe = windows
    ? '.\\cure8.exe'
    : mac
      ? '/Applications/cure8daw.app/Contents/Resources/cure8'
      : './squashfs-root/resources/cure8'
  agent(
    'cli',
    'Render from the command line',
    [
      windows
        ? 'In PowerShell, use the path to cure8.exe beside cure8daw.exe. The example assumes your current folder contains that launcher. Choose a writable output folder.'
        : mac
          ? 'Install in Applications. Open Terminal in a writable project folder.'
          : 'In a writable folder, run ./your-file.AppImage --appimage-extract using your actual filename. Keep the extracted folder together.',
      'Check the launcher with ' +
        exe +
        ' version. Run ' +
        exe +
        ' tools --pretty to inspect available actions.',
      'Create a test song with ' + exe + ' demo -o start.cure8. Use a new output name each time.',
      'Render eight seconds with ' + exe + ' render start.cure8 --seconds 8 -o preview.wav',
      'Export notes with ' + exe + ' midi start.cure8 -o notes.mid',
    ],
    'cli headless render terminal powershell',
  )
  agent(
    'cli-agent',
    'Run a headless agent without opening the editor',
    [
      'Find the launcher from the command line guide. Set your MCP client to stdio and give it the absolute launcher path.',
      'Supply separate arguments mcp, --demo, -o and a fresh absolute path ending in .cure8. The parent folder must exist.',
      'Ask for the key and tempo, then a preview of a four-bar progression. Check the proposed tracks before asking the agent to apply and save.',
      'For JSON lines instead, use ' +
        exe +
        ' stdio --demo -o draft.cure8 and send one JSON object per line. See docs/cli.md in the source for the message formats.',
    ],
    'stdio mcp headless agent automation cli',
  )
  return out
}
