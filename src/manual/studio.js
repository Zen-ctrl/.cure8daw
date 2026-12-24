// This text is bundled with the editor. Keep platform-specific instructions
// attached to the edition that actually provides the command.
export function studioGuides({ mod, alt, mac, windows, browser, firefox, full, lite, arch }) {
  const guides = []
  const section =
    (name) =>
    (id, title, steps, tips = [], keywords = '', action) => {
      guides.push({
        id: 'studio-' + id,
        section: name,
        title,
        steps,
        tips,
        keywords,
        ...(action ? { action } : {}),
      })
    }
  const find = mod + (browser ? '+F' : '+K')
  const redo = mac ? 'Cmd+Shift+Z' : 'Ctrl+Y'
  const edition = browser ? 'Browser Studio' : lite ? 'Lite' : 'Full'
  const machine = mac ? (arch === 'arm64' ? 'Apple silicon' : 'Intel') : ''
  const files = mac ? 'Finder' : windows ? 'File Explorer' : 'your file manager'
  const saveCopy = browser
    ? 'Choose Save and check the new .cure8 file in your downloads.'
    : 'Choose Save as… and use a new filename.'
  const start = section('First steps')
  start(
    'orientation',
    'Find your way around ' + edition,
    [
      'Click the CURE8 logo to open the File menu. Use it to open music, save your work or find Settings.',
      'Look at the project tabs above the arrangement. Click the name of the project you want to edit.',
      'Read the arrangement from left to right. Each row is a track. Each block is a clip, a stretch of recorded audio or a group of notes.',
      'Click a clip. Open Clip for detailed editing, Mix to balance tracks, or Score to see the notes on a staff.',
      'Use the panel button beside the logo to show or hide Co-producer. Switch to Theory for help with keys and chords.',
      `Press ${find} to find a command by name. Close the current dialog first.`,
    ],
    [
      'MIDI stores instructions for playing notes. Audio stores the sound you hear. Keep a project file when you want to edit both later.',
    ],
    'beginner tour start workspace panels logo menu',
  )
  start(
    'demo',
    'Explore a song before starting your own',
    [
      'Open the File menu and choose Open demo. A separate tab opens.',
      'Turn the listening level down before pressing Space. Watch the line move over the clips. Press Space again to pause.',
      'Select one clip and open Clip. Try moving a note. Press ' + mod + '+Z to undo your edit.',
      'Click + beside the project tabs when you want an empty song. Your demo stays open until you close its tab.',
    ],
    [],
    'example arrangement first song tutorial',
  )
  start(
    'edition',
    'Check your edition and version',
    [
      'Open File menu → Settings. Look near the bottom for the CURE8 version and operating system.',
      browser
        ? 'In Browser Studio, the browser manages your files and permissions. The music editor works offline. Save downloads a file.'
        : `Look beside Manage connections for ${edition}. Full comes with an engine and a small local model. Lite starts with connection tools and leaves that download optional.`,
      browser
        ? 'For native plug-ins, desktop model connections, or project folders, save a .cure8 copy and open it in a compatible desktop edition.'
        : 'Both desktop editions include recording, editing, notation, instruments, music tools and project export. Use Lite if disk space is tight.',
      'Choose Install, update or remove. Select Update and use Next for each step. Online guide opens the matching download page.',
    ],
    ['Save a separate project copy before testing another version.'],
    'version about beta updates build',
    'settings',
  )
  if (browser) {
    if (firefox) {
      start(
        'firefox',
        'Load Browser Studio in Firefox',
        [
          'Download the Firefox ZIP for Browser Studio from cure8.media/downloads. Use desktop Firefox 140 or later.',
          `In ${files}, extract the ZIP. Open the extracted folder and locate manifest.json.`,
          'In a new Firefox tab enter about:debugging#/runtime/this-firefox. Choose Load Temporary Add-on.',
          'Select manifest.json. Click CURE8 Studio in the extensions menu to open the editor.',
          'Save each project as a .cure8 file before quitting Firefox. After a restart, load the temporary add-on again.',
        ],
        [
          'This beta is unsigned. Temporary add-ons last only until Firefox restarts. Keep your downloaded project files outside the extension folder.',
        ],
        'mozilla install unpacked addon manifest reload',
      )
    } else {
      start(
        'chromium',
        'Load Browser Studio in Chrome, Brave or Edge',
        [
          'Use a desktop Chromium browser based on version 140 or later. Download the Chromium ZIP for Browser Studio from cure8.media/downloads.',
          `In ${files}, extract the ZIP to a folder you plan to keep. Locate the folder that directly contains manifest.json.`,
          'Open chrome://extensions in Chrome, brave://extensions in Brave or edge://extensions in Edge.',
          'Turn on Developer mode. Choose Load unpacked and select the extracted folder containing manifest.json.',
          'Open the extensions menu, pin CURE8 Studio if you like and click its icon. Click it again to return to the existing studio tab.',
        ],
        [
          'Keep the extracted folder in place. The separate browser connection for the desktop app serves a different purpose.',
        ],
        'install extension unpacked manifest toolbar launch',
      )
    }
    start(
      'browser-update',
      'Update the extension without losing a song',
      [
        'In each project tab, click Save. Verify the .cure8 file in your browser downloads. Export custom themes and tools separately.',
        'Close the editor after confirming your downloads. Get the newest ' +
          (firefox ? 'Firefox' : 'Chromium') +
          ' Browser Studio ZIP. Keep a backup of the older version.',
        firefox
          ? 'Restart Firefox. Extract the new ZIP. Load its manifest.json with Load Temporary Add-on in about:debugging#/runtime/this-firefox.'
          : 'Replace the contents of the existing extension folder with the new unpacked files. Use Reload for CURE8 Studio on your browser’s extensions page.',
        'Open the editor and check the version in Settings. Open a downloaded project and check the tracks before making changes.',
      ],
      [
        'A different folder or browser profile may have a separate library. Clearing extension storage or removing the extension can erase local recovery copies and settings.',
      ],
      'upgrade backup lost storage profile',
    )
  } else {
    start(
      'install',
      windows
        ? 'Install CURE8 on Windows'
        : mac
          ? 'Install CURE8 on a Mac with ' + machine
          : 'Start the Linux AppImage',
      [
        `At cure8.media/downloads choose ${edition} for ${windows ? 'Windows x64' : mac ? 'Mac with ' + machine : 'Linux x64'}.`,
        ...(windows
          ? [
              'Use the installer ending in ' +
                (lite
                  ? 'Lite-Setup.exe.'
                  : 'Setup.exe for Full. Avoid the Lite-Setup.exe file if you want Full.'),
              'Check the file against the published SHA-256 list. Windows beta installers are unsigned. Stop if you cannot verify the source.',
              'Open the installer from File Explorer and follow the prompts. Launch CURE8 from the installed shortcut.',
            ]
          : mac
            ? [
                'In About This Mac look for Chip or Processor. A Mac with an Apple M-series chip uses arm64. A Mac with an Intel processor uses x64.',
                `Check that the disk image name ends in macOS-${arch === 'arm64' ? 'arm64' : 'x64'}-${edition}.dmg. Open the disk image in Finder.`,
                'Copy CURE8 into Applications. Once the copy finishes, eject the disk image and launch the app from Applications.',
                'These beta builds have no Apple notarization. If macOS blocks the app, check the download and your organization’s software policy. Browser Studio is another way to open a saved project.',
              ]
            : [
                'Keep the .AppImage in a permanent folder on a 64-bit Intel or AMD Linux desktop. Check the downloaded file against the published SHA-256 list.',
                'Open its file properties. In Permissions, allow execution as a program. Alternatively, run chmod +x followed by the quoted AppImage filename in that folder.',
                'Launch the AppImage. If startup reports a sandbox problem, check that unshare and sandboxed user namespaces are available. Ask the system administrator about an app-specific rule.',
                'For missing library errors check GTK 3, OpenSSL 3 and libgomp. Offline command-line audio also needs ALSA and a recent PipeWire library.',
              ]),
        'Check the version in File menu → Settings. Choose Open demo in the File menu to try the editor.',
      ],
      ['Before updating, save your project tabs and close CURE8. Keep backups of projects and custom tools.'],
      'setup upgrade architecture processor installer',
    )
    start(
      'verify',
      'Check a downloaded installer',
      [
        'Download the checksum list for the same version from the release page. Locate the line with the exact installer filename.',
        `Open ${windows ? 'PowerShell' : 'a terminal'} in the download folder.`,
        `Enter ${windows ? 'Get-FileHash -Algorithm SHA256' : mac ? 'shasum -a 256' : 'sha256sum'} followed by a space and the filename in quotes. Run the command.`,
        'Compare all 64 characters of the result with the list. Uppercase and lowercase letters mean the same thing. If the values differ, stop and get a fresh copy from the release page.',
      ],
      ['Matching checksums help detect an incomplete or changed download. Use a trusted release source.'],
      'integrity sha256sum hash installer',
    )
  }
  const project = section('Projects and tabs')
  project(
    'blank',
    'Create and name an empty project',
    [
      'Click + in the project strip or choose File menu → New project tab.' +
        (browser ? '' : ' You can also press ' + mod + '+N.'),
      'The new tab contains a piano track. Open File menu → Rename project.',
      'Type a name and press Enter or click Save. This changes the name shown in the workspace.',
      'Set the tempo before adding a loop. Choose File menu → Save to keep a project file.',
    ],
    ['Use Genre starters if you want an example backing part and tempo.'],
    'new empty piano rename title',
  )
  project(
    'save',
    browser ? 'Download a project you can reopen' : 'Save a project or make a new version',
    [
      'Check the name in the active tab. The dot beside a project name marks unsaved edits.',
      `Choose Save in the File menu or press ${mod}+S.`,
      ...(browser
        ? [
            'Let the browser finish downloading the .cure8 file. Check the download list and file size before closing.',
            'Save again after more edits. Your browser decides the filename and destination and may add a number for another copy.',
            'Open the downloaded .cure8 file to verify it. If the browser asks whether the download finished, confirm only after you check.',
          ]
        : [
            'For a new project choose a folder and filename. Later saves update the current file.',
            `For a separate version, choose Save as… or press ${mod}+Shift+S. Choose a different name. Future saves use that destination.`,
            'After renaming a project in the editor, use Save as… if you want its filename to change too.',
          ]),
    ],
    [
      'A .cure8 file keeps tracks, notes, edits and available audio. Undo history ends when the project closes. Keep the original sample files and a separate backup.',
    ],
    'archive version copy backup preserve save as',
  )
  project(
    'switch',
    'Switch and reorder project tabs',
    [
      'Open two projects. Click the project name in the tab strip to activate it. Switching pauses playback.',
      browser
        ? 'Use the project names inside Studio. Browser shortcuts for new, next and closed tabs may operate on the whole web page.'
        : mac
          ? 'Press Cmd+Shift+] for the next project or Cmd+Shift+[ for the previous one.'
          : 'Press Ctrl+Tab for the next project or Ctrl+Shift+Tab for the previous one.',
      'Drag a project tab onto another tab to change their order.',
      'Use the × on the project tab to close that project.' +
        (browser
          ? ' Keep the surrounding browser tab open to continue working.'
          : ' You can also press ' + mod + '+W.'),
      'If you have unsaved edits, save or cancel before discarding anything.',
    ],
    ['Each tab remembers its own arrangement, undo history, playback position and conversation.'],
    'next previous close unsaved',
  )
  project(
    'split',
    'Compare two songs side by side',
    [
      'Open both projects. Put their tabs next to each other. Activate the first one.',
      `Click Split projects or press ${mod}+\\. The next tab appears beside the active project. With only one project open, CURE8 creates a blank second one.`,
      'Use the double-arrow button above the other arrangement to activate it. Check the highlighted project tab before you edit.',
      'Click the × marked Leave split view above the second arrangement to return to one pane. Both projects remain open.',
    ],
    ['The two panes are for comparing and copying. Playback follows the active project.'],
    'split screen peer pair compare',
  )
  project(
    'transfer',
    'Copy a clip or track to another song',
    [
      'Choose a clip on the source track. To copy one clip, start with only that clip selected.',
      `Press ${mod}+C for the clip or ${mod}+Shift+C for the whole track.`,
      'Switch to the receiving project. Select a compatible track and place its playhead at the point where the copied material should start.',
      `Press ${mod}+V. Check the alignment. Use ${mod}+Z in the receiving project if you want to try again.`,
      'You can also drag a clip to the other project tab or across split view. Use the drop preview to check the position.',
    ],
    [
      'MIDI follows the destination tempo. Recorded audio keeps its length in seconds. A whole track or a clip without a free compatible lane can create a new track.',
      'Copying a frozen track transfers the editable MIDI source. Use a rendered recording if you need the exact frozen sound.',
    ],
    'clipboard paste cross project duplicate track',
  )
  project(
    'recover',
    'Recover work after an interruption',
    [
      'Open File menu → Open recovery. Check the dates, times and file sizes.',
      'Choose a likely copy. It opens in a separate tab, leaving the current projects available.',
      'Check the end of the arrangement and the most recent changes. Inspect any offline audio clips.',
      saveCopy,
    ],
    [
      browser
        ? 'Recovery lives in this browser profile. To remove those copies, go to Settings → Clear recovery copies and confirm. Downloaded files stay in place.'
        : 'Recovery may lag behind the latest edit. Use Save regularly and keep backups elsewhere.',
    ],
    'autosave crash restore missing session',
  )
  project(
    'capacity',
    'Make space when a project will not save',
    [
      'Keep the project open. Check free space on the destination drive' +
        (browser ? ' and the space allowed for browser downloads and storage.' : '.'),
      'A .cure8 file is limited to 512 MiB. A minute of 24-bit stereo at 44.1 kHz adds about 15 MiB before any other tracks.',
      'If saving fails just after adding a recording or instrument print, undo that change. Try a shorter part, or switch an Atelier or Circuit sampler render to 16-bit PCM.',
      'Save a new version, then reopen it to check the result. Keep your previous working version until the copy is verified.',
    ],
    ['The memory budget for Undo controls edit history. Increasing it does not raise the file limit.'],
    'disk space 512 MB large session error WAV',
  )
  const imports = section('Import and file library')
  imports(
    'open',
    'Open music and read the import report',
    [
      `Press ${mod}+O or choose File menu → Open or import. Choose a .cure8 project or a supported song file.`,
      'For other DAW formats, check the Import report. Compare the track, clip, note, bar and tempo counts with the original.',
      'Read the warnings. Choose Continue to inspect the arrangement, or Save as .cure8… to make a separate project.',
      'Play a short section. Compare timing and sounds. If a part depends on effects or a particular instrument, render it as audio in the source DAW.',
    ],
    [
      'Conversion recovers editable music where possible. CURE8 uses a single project tempo and a 4/4 grid. Keep the source project.',
      'External project files can be up to 128 MiB. Very large arrangements, uncommon file layouts and unsupported features may need a smaller export.',
    ],
    'convert DAW open file import report',
  )
  imports(
    'live',
    'Bring in an Ableton Live set or clip',
    [
      'In Live, collect the project media into the project folder. Export any heavily warped parts or essential plug-in sounds as audio.',
      'Choose Open or import. Select an .als set or .alc clip.',
      'Compare the recovered arrangement. Arrangement View has priority. For a Session-only set, look for consecutive scenes.',
      browser
        ? 'Use Relink to supply external recordings one at a time.'
        : 'Check that local samples played. Use Relink for any file still marked offline.',
    ],
    [
      'Disabled clips and take lanes are skipped. Imported audio plays at source speed. Check loops and warp timing.',
    ],
    'Ableton Live session als alc warp',
  )
  imports(
    'fl',
    'Bring in an FL Studio playlist or score',
    [
      'Keep samples beside your project. Export parts that rely on slides, automation or mixer effects as audio.',
      'Open an .flp song or .fsc piano roll score from Open or import.' +
        (browser ? ' Extract any ZIP first.' : ' You can also open a project ZIP.'),
      'Check the selected playlist. CURE8 prefers the active nonempty arrangement. With no playable playlist it places patterns in order.',
      'Compare the pattern notes and audio trims. Relink missing samples, then save a .cure8 version.',
    ],
    ['Sampler programs and mixer effects can change the sound considerably.'],
    'FL Studio fruity loops flp fsc patterns',
  )
  if (!browser) {
    imports(
      'logic',
      'Open Logic Pro packages and project folders',
      [
        `Choose File menu → Open Logic or project folder or press ${mod}+Shift+O.`,
        'Choose the project folder or .logicx package. For recognized .logic and .lso files, use Open or import.',
        'Check which arrangement and audio regions came through. CURE8 imports one project alternative. If the arrangement cannot be read, you may see only the available recordings.',
        'Compare the result with the original. Render Audio Units, Flex edits, take folders and automation to audio in Logic if you rely on them.',
      ],
      ['Keep the package and its media together. Work in a new .cure8 file.'],
      'Logic Pro alternatives lso Apple macOS',
    )
    imports(
      'zip',
      'Open a project archive',
      [
        'Keep one project and its linked media together in an unencrypted ZIP. Preserve the relative folder paths.',
        'Choose File menu → Open or import. Select the ZIP directly.',
        'Read the report. If several projects are present, the importer favors a project over loose clips and uses the shortest matching entry name. Extract and open the desired project separately if needed.',
        'Relink offline files. Verify the clips before saving a new .cure8 copy.',
      ],
      [
        'The archive reader limits entries to 10,000, individual samples to 128 MiB and cached audio to 256 MiB per archive.',
      ],
      'zip archive compressed projects',
    )
  } else {
    imports(
      'browser-formats',
      'Open a project that needs the desktop app',
      [
        'If a Logic package is marked Indexed in Library, use the desktop edition to open it. For an archive containing a supported project, extract it before opening the song.',
        'In desktop CURE8, read the import report, relink missing files and render any required native plug-in tracks to audio.',
        'Save a .cure8 file. In Browser Studio choose Open or import and select that copy.',
      ],
      ['Browser Studio cannot open native plug-in code, Logic packages or whole project archives directly.'],
      'logicx zip desktop conversion',
    )
  }
  imports(
    'lmms',
    'Move a project from LMMS',
    [
      'Choose Open or import and select an .mmp, .mmpz or .mpt file.',
      browser
        ? 'Keep the resources folder nearby for manual relinking.'
        : 'Keep the resources folder beside the project for local sample references.',
      'Check notes, beat and bassline repetitions, sample lanes and initial mixer settings. Replace missing recordings and compare drum sounds.',
    ],
    [
      'Instrument sounds are approximate. Embedded samples, effects and reversed playback may need a separate audio export.',
    ],
    'LMMS template mmp mmpz mpt',
  )
  imports(
    'midi',
    'Open a MIDI file as editable notes',
    [
      'Choose Open or import. Select .mid, .midi, .kar or .rmi.',
      'Check the instrument on each track. MIDI describes when and how to play notes. The receiving instrument supplies the sound.',
      'Check the tempo and any held notes. Adjust tracks and save a .cure8 project if you add sound recordings.',
    ],
    [
      'MIDI types 0, 1 and 2 can be read. Type 2 sequences follow each other. Later tempo events, bends, lyrics and most controllers do not transfer.',
    ],
    'kar rmi mid karaoke sustain',
  )
  imports(
    'add-audio',
    'Add a sound file to the current project',
    [
      'Select the project and position the playhead where the recording should start.',
      'Choose File menu → Import audio. Pick a file, or drop a single recording onto the arrangement.',
      'Check the new audio clip against the ruler. Listen to the start and end before continuing.',
      'If the file will not decode, make a standard PCM WAV copy in the original audio app and import that copy.',
    ],
    [
      'The file picker includes WAV, AIFF, AIFC, CAF, MP3, FLAC, Ogg, Opus, WebM, M4A and AAC. Actual decoding depends on how the audio was encoded and on the platform.',
    ],
    'sample mp3 FLAC aiff conversion file',
  )
  imports(
    'relink',
    'Restore an offline recording',
    [
      'Select the missing audio clip. Open Clip to see its waveform panel.',
      'Choose Relink. Pick the original recording using the filename as a guide.',
      'Check the waveform and listen at the clip boundaries. If the wrong file plays, undo and try another.',
      'Repeat for other offline clips. Save a new project copy. To render without a missing part, mute its track first.',
    ],
    [
      browser
        ? 'Browser Studio cannot follow file paths stored in another DAW’s project.'
        : 'If a file was stored outside the original project folder, collect the media in the source DAW before trying the import again.',
    ],
    'silent missing samples audio reconnect',
  )
  imports(
    'library',
    'Search folders for songs and sounds',
    [
      'Click Library. Choose Add folder for a collection or Add files for individual items. You can also drop a folder into the studio.',
      'Choose Projects, Audio, MIDI or Plug-ins. Narrow All formats to one format, then type part of a name or folder.',
      'Sort By type, Name, Most recent or Largest. Use Next and Previous for longer lists.',
      'Choose Open for a project or MIDI file. Choose Add audio to put a recording into the active project.',
      'Choose Clear to remove the index from this session. The original files stay where they are.',
    ],
    [
      browser
        ? 'A scan stops at 10,000 matches or 50,000 entries. It skips hidden paths and stops below 24 levels. The list is lost on reload.'
        : 'If the list reaches 5,000 matches, 25,000 visited entries or 20 folder levels, clear it and choose a smaller folder.',
    ],
    'file library scan disk search directories',
    'library',
  )
  imports(
    'plugins',
    'Identify plug-in files in Library',
    [
      browser
        ? 'Use Add folder in Library to select a plug-in location.'
        : 'Choose Library → Scan VST folders for common locations. For another drive or folder use Add folder.',
      'Filter by Plug-ins. Search the candidate names. A question mark means CURE8 has not verified the file.',
      browser || (!windows && !mac)
        ? 'Indexed files are references. To use the sound here, render it on a computer with a compatible native host and bring over the recording.'
        : `For a trusted ${mac ? 'VST3 bundle matching your Mac' : '.dll or .vst3 file'}, click Review. Confirm the actual location before you allow the plug-in to run.`,
    ],
    [
      'Identifying a file by its extension does not prove it is usable or safe. Organize copies skips plug-ins.',
    ],
    'dll vst2 vst3 indexed',
    'library',
  )
  imports(
    'organize',
    'Organize copies and leave the originals in place',
    [
      'Filter the Library until only the files you want are listed. Every page of results counts.',
      'Choose Organize copies… and read the total size, groups and excluded items. Choose Cancel to change the filter.',
      browser
        ? 'Choose Download ZIP. Check your downloads and extract the ZIP into a fresh folder.'
        : 'Click Choose destination. Pick a location with enough free space for a new grouped folder.',
      'Check the copied, skipped and failed counts. Open a few files to verify them before relying on the copies.',
    ],
    [
      browser ? 'Choose up to 512 nonempty files totaling 256 MiB or less.' : 'Choose up to 4 GiB at a time.',
      'Folder packages and plug-ins are excluded. Linked samples are not gathered automatically. Keep original folder structures for projects with external files.',
    ],
    'organize sort archive backup',
    'library',
  )
  const settings = section('Search and settings')
  settings(
    'find',
    'Find a command, note or open project',
    [
      `Close open dialogs. Click Find or press ${find}.`,
      'Type a command, track name, clip title or pitch such as C4. Choose Projects, Tracks, Clips, Notes, Tools, Files or Chat to narrow the list.',
      'Move with Up and Down. Page Up and Page Down move six results. Press Enter or click a match to use it. Press Esc to leave without choosing.',
      'Read the result type first. A command can run an edit. A result in another tab switches projects and pauses playback.',
    ],
    [
      'For more than 80 matches, add another word. To find files outside your open projects, add them to Library first.',
    ],
    'global search filter keyboard command palette',
  )
  settings(
    'audio',
    'Select speakers and a recording input',
    [
      'Connect your interface first. Open File menu → Settings. Look at the sample rate and any reported output delay.',
      'Choose Refresh. If names are missing, click Detect devices and allow microphone access. Detection opens and releases the input.',
      'Under Recording input choose the microphone or interface. Under Output choose the device that feeds your speakers or headphones.',
      'If Output is disabled, change the default device in your system sound settings. Choose Done.',
    ],
    [
      'A disconnected label means the saved choice is unavailable. Reconnect it and refresh, or choose Reset devices to return to defaults.',
    ],
    'sound interface device driver latency headphones',
    'settings',
  )
  settings(
    'level',
    'Check the microphone without making a recording',
    [
      'Open Settings. Choose the correct Recording input.',
      'Click Check mic level and grant access if asked. Speak or play at your usual performance volume for five seconds.',
      'Watch the meter. If it stays near zero dBFS, lower the hardware input gain. If there is no movement, check the mute switch and input.',
      'Repeat until the loudest sounds leave some room below zero. Close the panel with Done.',
    ],
    ['The level check saves no recording and sends no input to your speakers.'],
    'audio meter input test mic clipping',
    'settings',
  )
  settings(
    'keyboard',
    'Use a MIDI controller',
    [
      'Connect and power the keyboard. Open Settings and click Refresh.',
      'If Connect MIDI keyboard appears, click it and approve the request. If MIDI is unavailable, check permissions' +
        (browser ? ' or try a browser with Web MIDI support.' : ' and the device connection.'),
      'Under MIDI keyboard choose All inputs or one device. Choose All channels first. For a split controller, narrow MIDI channel to the number it transmits.',
      'Choose Done, select an instrument track and press a key. If it is silent, check the channel and track volume.',
    ],
    ['Expand MIDI outputs to inspect detected ports. The input controls choose what CURE8 listens to.'],
    'midi keyboard ports hardware channel',
    'settings',
  )
  settings(
    'language',
    'Change the interface language',
    [
      'Open File menu → Settings or Writing tools. Find Language.',
      'Choose English, Spanish, French, German, Brazilian Portuguese, Simplified Chinese, Japanese, Korean or Italian.',
      'Check the new labels, then click Done. Use the same menu to return to English.',
    ],
    ['Project names, personal text and some dialogs remain in their original language.'],
    'locale translation idioma langue',
    'writing',
  )
  settings(
    'undo',
    'Return to an earlier edit',
    [
      `Activate the project you want to change. Press ${mod}+Z to undo or ${redo} to redo.`,
      'For a longer jump, open Find and choose Session changes. Read the edit names and the counts at the top.',
      'Use Undo or Redo for a single step. Use an arrow beside a change to move through several edits. Check the arrangement before adding anything new.',
      'Click the × beside Changes to return to the assistant.',
    ],
    [
      'A new edit clears redo in this project. Closing a project ends its undo history. Save alternate versions if you want to compare them later.',
    ],
    'history changes restore redo',
  )
  settings(
    'history',
    'Set the history memory budget',
    [
      'Open Settings → History settings. Read how many edits are available and the estimated space used.',
      'Set Undo steps between 10 and 2,000. Set Memory per project between 16 and 2,048 MB. Undo and redo share the space.',
      'Start with 240 steps and 128 MB. Increase either if you run out of history often. Lower the budget if many open tabs make the device sluggish.',
      'Choose Apply limits. To return to the starting values, choose Restore defaults and then Apply limits.',
    ],
    [
      'No memory is reserved in advance. Audio sits outside this estimate. One large edit can exceed the estimate and still keep one undo.',
      'Lowering a limit applies to each open tab and can discard older steps immediately.',
    ],
    'memory RAM storage history limit',
    'historySettings',
  )
  settings(
    'reset',
    'Restore studio defaults',
    [
      'Save any work you want to keep. Export a favorite theme if needed.',
      'Open Writing tools → Reset studio settings. Read the changes before continuing.',
      'Choose Reset settings to restore English, Studio appearance, audio devices, render choices, suggestions and history limits. Choose Cancel to keep your settings.',
      browser
        ? 'Check the audio and language settings again before the next session.'
        : 'Reconnect any external agents you wish to use. Review is back on. ' +
          (full ? 'Full returns to its bundled model when available.' : 'Lite remains offline.'),
    ],
    [
      'Reset forgets the learned style and clears pending proposals. Older undo steps may be lost. Saved music, themes and installed models remain.',
    ],
    'default preferences factory clear',
    'writing',
  )
  const looks = section('Appearance')
  looks(
    'layout',
    'Preview a layout and palette',
    [
      `Click the palette icon next to Find${browser ? '' : ' or press ' + mod + '+Shift+T'}.`,
      'Choose Colors → Preset or select a card in Library. Use Layout to change the position of panels independently.',
      'Try Studio for a left dock, Broadcast for a right dock and meter, Sleeve for a vinyl deck, Index for a graphic grid or Foundry for an editor above the tracks.',
      'Move the theme panel with its side button to see what is behind it. Click Apply to keep the preview across tabs, or Cancel to restore the previous look.',
    ],
    ['Default followed by Apply returns to Studio. Theme undo and redo are independent of your music.'],
    'appearance skins layout preset dark light',
    'themes',
  )
  looks(
    'color',
    'Edit a single color or the whole palette',
    [
      'Open Theme studio → Colors. Choose One color and click a named field such as the playhead.',
      'Drag in the wheel and adjust brightness. For an exact match, enter a hex code such as #79D6FF or enter RGB values.',
      'Lock fields you want to protect. Switch to All colors and choose an accent. Try Use light, Use dark or Randomize.',
      'Use Track color for notes or waveforms to follow each track again. Adjust Corner radius for sharper or rounder edges. Apply when ready.',
    ],
    [
      'Randomize affects the selected field or the unlocked palette according to the current mode. Locks last during this editing session.',
    ],
    'hex RGB color wheel accent randomize',
    'themes',
  )
  looks(
    'wallpaper',
    'Use an image or GIF as a background',
    [
      'In Theme studio open Wallpaper. Choose Browse or drop a PNG, JPG, WebP or GIF onto the image area.',
      'Choose Show behind and pick Whole studio, Timeline, Co-producer or Editor.',
      'Choose Fill to cover the space, Fit to show the whole image or Tile to repeat it. Adjust Position, Visibility and Blur.',
      'For a busy arrangement try Use a still frame for animated images. Click Apply to keep the appearance. Use Remove then Apply to clear the picture.',
    ],
    [
      'Use images up to 8 MiB, 8,192 pixels per side and 24 megapixels. An exported theme includes the image.',
    ],
    'background image gif performance',
    'themes',
  )
  looks(
    'theme-files',
    'Save, export and import themes',
    [
      'Enter a Theme name and click Save. Confirm only if you want to replace an existing theme with that name.',
      'Open Library → My themes. Choose a saved card, then Export theme to create a .cure8theme file.',
      'On another device, open Theme studio → Library → Import file. Select that file, or drop one .cure8theme into the studio.',
      'Preview it. Use Save to add it to My themes and Apply to use it. The trash button removes a saved copy after confirmation.',
    ],
    [
      'The local library holds up to 256 named themes within 40 MiB. Individual theme files can be up to 12 MiB.',
    ],
    'share export import theme library',
    'themes',
  )
  const writing = section('Writing and practice')
  writing(
    'genre',
    'Start with a genre and tempo',
    [
      'Open the File menu and choose Genre starters. Select one of the twelve starting points.',
      'Read the suggested key and tempo. Change Tempo if you want a different pace.',
      'Leave Include a backing loop checked to hear a starting pattern. Clear it if you want to write your own backing.',
      'Choose Start in a new tab. Your previous project stays open. Rename the new song and save a copy.',
    ],
    [],
    'genre template presets BPM starter',
    'completion:genres',
  )
  writing(
    'suggest',
    'Preview a continuation while writing',
    [
      'Open a MIDI clip and add a few notes in Clip. Look for faded notes after the phrase.',
      'Click Suggest to request a phrase manually. Choose the circular arrow for Another, or × to dismiss the preview.',
      'Click Accept to add the preview as one edit. Undo removes the whole suggestion.',
      'Open Writing tools → Music suggestions to turn Suggest as I write on or off. Choose Auto, Melody or Harmony. Drum parts use kit notes.',
    ],
    [
      'Faded notes stay outside the song until accepted. If you change the musical context, request a fresh preview.',
    ],
    'autocomplete predictions ghost notes drums',
    'completion:settings',
  )
  writing(
    'style',
    'Teach suggestions from your projects',
    [
      'Open the projects you want CURE8 to learn from. Convert recorded audio to MIDI first if it contains the patterns you want to use.',
      'Choose Writing tools → Music suggestions. Under Learn my style tick the tabs you want to include. Check project names and BPM.',
      'Choose Learn from selected tabs. Check the project and note counts. Return to a MIDI clip and choose Suggest.',
      'To replace the style, repeat with another selection. Choose Forget style to clear it.',
    ],
    [
      'Learning saves a summary of note, timing and drum patterns on this device. Learning again replaces that summary.',
    ],
    'train style learn project statistics',
    'completion:settings',
  )
  writing(
    'model',
    'Ask a model to suggest MIDI',
    [
      'Select a MIDI clip. Open Music suggestions and choose Ask model.',
      ...(browser
        ? [
            'Read the Request. Copy it to a model you trust if you want to share those details. Browser Studio sends nothing automatically.',
            'Paste the JSON response into Model reply. Click Preview notes. A response must contain a single suggestNotes proposal.',
          ]
        : [
            'Use a provider you trust in AI connections. The request shares recent MIDI notes, timing and saved style statistics with that provider.',
            'Keep the clip selected while waiting. If the clip has changed, request another suggestion.',
          ]),
      'Review the faded notes. Click Accept to add them, or dismiss the preview to keep your original phrase.',
    ],
    ['The preview accepts up to 24 notes with times in beats relative to the clip.'],
    'AI LLM MIDI model JSON',
    'completion:settings',
  )
  writing(
    'practice',
    'Follow a guided lesson on a copy',
    [
      'Choose Writing tools → Guided lessons. Pick Write a melody, Build a harmony, Program drums, Balance a mix or Read a score.',
      'Click Start lesson. A practice tab opens with an example track. Follow the pointer inside the editor and try the suggested change.',
      'Use Next step to change views. To compare with the original, choose Back to project. Choose Practice copy to return.',
      'Choose Finish. Save copy to keep the practice song, Keep editing to work without the guide, or Close copy to leave the practice project.',
    ],
    [
      'Starting a lesson leaves the original song intact. The guide points inside the editor. It does not take over your computer.',
    ],
    'tutorial teacher walkthrough practice',
    'lessons',
  )
  const agents = section('Co-producer')
  agents(
    'request',
    'Ask a question or propose an edit',
    [
      'Show the Co-producer panel beside the logo. Check which project tab is active.',
      'Select Ask for advice. Try “What chords are in F minor?”',
      'Choose Edit for a change. Type “Set tempo to 110 BPM” and press Enter.',
      'Read the proposed change and check the target. Apply it if it matches your intention. Use Undo to reverse an applied edit.',
    ],
    ['Use short requests with a track name or number. Check the result before asking for another edit.'],
    'assistant chat prompt commands',
  )
  if (!browser) {
    agents(
      'provider',
      'Connect a model or custom agent',
      [
        'Open Settings → Manage connections. Choose OpenAI-compatible for a model server or Custom agent · JSON for a harness.',
        'Enter the address supplied by your service. For a compatible model server, enter its Model ID. Enter a bearer token only when required.',
        'Choose Use connection. In Music controls select Review every request. Try a simple edit on a practice copy.',
      ],
      [
        'The token lasts for this session. Use a provider you trust with your requests and project information.',
      ],
      'AI Qwen harness model provider',
      'connections',
    )
    agents(
      'freefall',
      'Add a second review with Freefall',
      [
        'Install Python 3.12' +
          (windows ? ' x64 in the standard Windows location' : '') +
          ' and reopen CURE8.',
        'Click the shield in Co-producer. Under Decision engine choose Freefall · offline rules.',
        'Choose Test decisions. Check the status, then choose Done. Return to Standard approval settings to switch off the extra review.',
      ],
      ['Freefall can flag a request for review. It cannot override an approval or move your system pointer.'],
      'safety decisions shield approval',
    )
    if (windows) {
      agents(
        'dictation',
        'Dictate a request on Windows',
        [
          'Choose your recording input in Settings. Open Co-producer and choose Ask or Edit.',
          'Click the microphone beside the prompt or press Ctrl+Shift+Space. Speak one short request and click again to finish. Esc cancels.',
          'Read the Windows transcription. Correct the draft before pressing Enter.',
        ],
        [
          'Dictation stops after 30 seconds. It needs a compatible Windows speech recognizer and language pack. Use the recording controls for musical takes.',
        ],
        'voice speech recognition',
      )
      agents(
        'laya',
        'Use Laya for extra local review',
        [
          'Install Windows x64 Python 3.12 in its default location. Allow about 3 GB of disk space and reopen CURE8.',
          'Click the shield in Co-producer. Choose Install Laya. Keep the app open for the download of about 1 GB.',
          'Choose Freefall + Laya under Decision engine. Click Test decisions and wait for the model to load.',
        ],
        ['The English model helps flag unclear proposals. Keep Review every request on for direct control.'],
        'Laya decisions local CPU',
      )
    }
  }
  const tools = section('Music tools')
  tools(
    'extensions',
    'Try an included music tool',
    [
      'Open Extensions. Choose one of the installed tools. Try Glass Steps or Midnight Changes for writing, or Pocket Reset for MIDI edits.',
      'Read what the tool needs. Select a suitable project part and adjust the controls. Choose Preview.',
      'Check the proposed changes and choose Apply only if you want them. Undo removes the applied edit in one step.',
      'Disable tools you want to hide. If you remove a bundled tool, use Restore included tools to bring missing ones back.',
    ],
    [
      'CURE8 includes eight offline tools. Existing custom tools and disabled settings are preserved when missing tools are restored.',
    ],
    'extensions installed offline tools',
    'extensions',
  )
  return guides
}
