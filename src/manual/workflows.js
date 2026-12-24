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
  const stock = section('Instruments and dynamics')
  stock('drum-pattern', 'Build a beat in Drums', [
    'Move the playhead to the bar where you want the beat. Open Drums and choose New pattern.',
    'Each row is a pad. Each square is one sixteenth note. Click the kick on steps 1, 5, 9 and 13. Add a snare on 5 and 13.',
    'Click Loop bar. Drag across a row to paint or clear steps. For a softer hit, lower Velocity and Shift-click its square.',
    'Use Fill bar for a starting point or Undo to take back a change. Pick Repeat for 1, 2, 4 or 8 bars.',
    'Click Add MIDI track. Play the song and select the new clip to adjust individual notes.',
  ], 'drum machine rack patterns step sequencer pads beat kick hats', 'drumMachine')
  stock('drum-edit', 'Revise one bar of a drum clip', [
    'Select the drum clip and open Drums. Select the pattern by name and use the arrows to find the bar.',
    'Use the arrow keys to move between squares. Space switches one hit on or off. Click a pad name to hear it.',
    'Choose Apply to clip. Notes outside the pad pitches are preserved. To try another version, use Copy to new before making edits.',
  ], 'edit drum machine pattern page copy', 'drumMachine')
  stock('sample-pads', 'Play your own sounds on drum pads', [
    'Open Drums. Choose New pattern or Copy to new. Press + beside a pad or drop a short audio file onto it.',
    'Click its name to preview it. Add at least one active step on that row. Restore pad returns to the built-in sound.',
    'Choose Add MIDI + WAV. Play the stereo audio track. The matching MIDI starts muted so the two sounds do not double.',
    'Save the project to keep both tracks. Keep the original samples if you want to rebuild the kit.',
  ], 'drum sampler sample pads load files', 'drumMachine', ['Pad assignments last until the panel closes. The MIDI stores the hits. The WAV keeps the sound.'])
  stock('sample-edit', 'Trim and tune a recording in Sampler', [
    'Select a timeline recording and open Sampler. Click Use selected audio for its first 15 seconds, or drop a mono or stereo file up to 15 seconds long.',
    'Drag near either edge of the waveform. Use Start and End to fine-tune the cut. Full region restores the whole loaded portion.',
    'Choose the root note that plays the recording at its original pitch. Try the preview keys.',
    'Reverse plays backward. Normalize adjusts the peak of the selected region. Neither changes the original recording.',
  ], 'sample editor root pitch tuning start end wave slice', 'sampler')
  stock('sample-print', 'Play a sample with your MIDI notes', [
    'Write some notes on a MIDI track. Open Sampler and load a sound.',
    'Choose Follow note length to stop on note release, One shot to play through a hit, or Loop while held to repeat the region.',
    'Increase Attack for a softer entrance. Increase Release for a longer tail. Select the MIDI source and choose Audition.',
    'Pick Render quality, then Render to track. Keep the printed audio and the source notes. Reopen the source sample to try another setting.',
  ], 'sampler envelope gate loop one shot MIDI render', 'sampler')
  stock('voice-sampler', 'Play a sample with your voice', [
    'Open Sampler. Drop in a sound up to 15 seconds long, or select a recording on the timeline first and click Use selected audio. Trim the sound, then choose Play it with your voice.',
    'For one pitched sound, set Slices to 1 and Play to Loop. Use Find root to estimate a steady pitch or choose the recorded note yourself. For a drum break, try four slices. Click the numbered pads to hear them. Drag a divider to move a cut.',
    'Choose Open guide for a local voice file, Project guide for a timeline clip or Record to sing, hum or beatbox for up to 30 seconds. Use headphones and choose Live before recording to hear short sample hits as you go. Finish take measures the whole performance again.',
    'Try Hear guide and Preview. Use Melody if words trigger too many drum hits. Use Beatbox for mouth drums. Voice + hits follows both. Timing starts at As sung. Changing Follow or Timing retraces the pattern. Undo takes you back.',
    'Try Match sound with at least two slices to pair attacks with similar sounds. Click a trigger to change its slice, pitch, start beat, length, level or direction. Use Add bass + drums to build a backing part and Repeat to extend the pattern.',
    'Choose Keep voice to save the guide. Align with guide starts at the project clip or where you recorded during playback. Otherwise Add audio + MIDI places the part at the playhead. Trigger notes, saved source and guide start muted. '+mod+'+Z removes the group.',
  ], 'voice sampler sing lyrics mouth drums beatbox mimic cut chop live sample recording', 'sampler', [
    'A single clear vocal line works best. Try Clean noise and Retrace on a noisy guide. Listen for missed notes and extra hits before adding tracks.',
    'Each new guide replaces the current draft. Closing the sampler discards unprinted work.',
  ])
  stock('voice-sampler-revise', 'Reuse a voice sampler pattern', [
    'Leave Keep sound on before you add the tracks. Edit the notes on the muted Voice cuts track with the piano roll.',
    'Select the Sampler · Sound clip and open Sampler. Choose Use selected audio, or load another sound to use with the pattern.',
    'Open Play it with your voice. Use Load edited MIDI to pick your pattern. Check Root if you changed the sound. Preview and print again. Mute the older print if you only want the new one.',
  ], 'edit replay MIDI voice sampler pattern restore notes', 'sampler')
  if (!browser) stock('voice-sampler-agent', 'Ask for a voice sampler edit', [
    'Choose a model in AI connections before opening Sampler. Make a voice pattern, type Reverse the last cut and choose Suggest edit. Only your direction, music settings and a short note excerpt go to the model.',
    ...(windows ? ['Dictate writes a spoken instruction using Windows speech recognition. Finish & dictate ends recording first. Check the words before sending. Singing lyrics during Record only makes notes.'] : []),
    'For an automatic suggestion, type a direction and turn on Suggest after take before recording or opening a guide. Cancel stops a request. Preview and Hear original compare the two patterns. Use suggestion keeps the edit in the sampler. Discard leaves your draft alone.',
    'For a separate agent, start the bridge in AI connections first. Enable Share pattern with MCP / HTTP on a draft to let it read the notes and suggest changes. You still choose what to keep and when to add tracks.',
  ], 'sampler model suggest edit voice sampler directions AI MCP HTTP', 'sampler')
  stock('compress-track', 'Even out a track with compression', [
    'Select a track and open Dynamics. Turn on Track compressor. Leave Sidechain on This track.',
    'Start with a ratio of 2 to 1. Lower Threshold until louder notes become more even. A longer Attack lets more of the initial hit through.',
    'Raise Release if the level jumps back too quickly. Use Makeup to match the original volume and Mix to blend in some dry signal.',
    'Choose Apply. Play the passage and reopen Dynamics to see gain reduction and preview changes to active controls.',
  ], 'compressor threshold attack release parallel compression makeup', 'dynamics')
  stock('sidechain-bass', 'Make room for the kick with a sidechain', [
    'Place a kick and bass on separate tracks. Open Dynamics on the bass track and enable Track compressor.',
    'In Sidechain, choose the track with the kick. Apply and play both tracks. Listen for the bass dipping with each kick.',
    'Lower Threshold for more movement. Adjust Release until the bass returns in time. Apply again.',
    'Choose This track and Apply to disconnect the kick.',
  ], 'sidechain side chain duck pumping detector', 'dynamics', ['The trigger is taken before the source fader. Muting the kick keeps it available as a silent trigger.'])
  stock('limit-mix', 'Set a peak ceiling for the mix', [
    'Open Dynamics on any track. Turn on Master limiter. This affects every track in the mix.',
    'Set Ceiling in dB. Start at −1 dB and choose Apply. Play the loudest passage, reopen Dynamics and watch the reduction meter.',
    'Adjust Release for a smoother return to normal volume. Compare at the same loudness. Apply before exporting.',
  ], 'master limiter sample peaks clipping volume', 'dynamics', ['This limits sample peaks. It cannot repair a clipped recording or guarantee a true-peak level. Turn it off to use the original master compressor.'])
  if (windows && !browser) stock('scan-drives', 'Look for VSTs on other drives', [
    'Open Plug-ins. Scan defaults checks common install locations. For other local drives choose Scan drives and confirm the search.',
    'Wait for the results. Check each path before you trust a file. A search result alone does not establish that a plug-in is safe.',
    'For a custom install location use Folder or Select file. For a VST2 choose its DLL. For a VST3 select the installed plug-in.',
    'Choose a playable MIDI source for an instrument, or Effect source for an effect. Choose Render range and render the result to audio.',
  ], 'VST2 VST3 plugins detector scan drives missing track', 'plugins', ['The drive search checks standard locations and saved folders, up to 25,000 entries and 12 levels. Use Folder for locations outside that search.'])
  const critique = section('Critiquing Wizard')
  critique('listen-mix', 'Check the mix or one track', [
    'Move the playhead to the passage. Open Critiquing Wizard from File or type /critique in Co-producer.',
    'Choose Current mix to respect mute and solo. To isolate one instrument, choose its track instead.',
    'Choose four or eight bars from the current bar, or the first minute of the song. Click Analyze.',
    'Read the peak and average signal level (RMS). A sample above 0 dBFS can clip on export. Check the indicated bar, lower the level if appropriate and analyze again.',
    'Grid percentage describes the timing of MIDI drum hits. A high number can be exactly right for your groove.',
  ], 'clipping mix analysis peak headroom loudness grid timing feedback', 'critique', ['Analysis runs locally on a temporary render. Tails at later bars are approximate. Sample peaks cannot prove audible distortion.'])
  critique('critique-style', 'Set your genre and remember creative choices', [
    'A genre starter sets an initial style. In any song open Critiquing Wizard and select a genre or type your own, including hybrids.',
    'Choose how the rhythm should feel, the amount of contrast and how dense the arrangement should be. Leave an answer on Ask me if you are still deciding.',
    'Describe what you want to keep, such as intentional distortion. Choose Save preferences to project, then save the song. Anyone receiving the project can read these answers.',
    'To reuse choices on this device, check Remember before saving preferences. In a different song, enter the same genre and choose Load saved taste. Review it before saving.',
    'Forget genre removes that device copy. Existing project files keep their own settings.',
  ], 'genre taste intent experimental profile preferences memory', 'critique')
  critique('critique-part', 'Get a suggestion without changing the song', [
    'Open Critiquing Wizard. Choose the source and range. Set your style and click Analyze.',
    'Read the observations. If a choice was intentional, change the timing or dynamics answer and check how the advice changes.',
    `${browser ? 'Choose Suggest a part for an offline idea based on the passage and your choices.' : 'Use Suggest a part offline. With a model connected, type a question and click Ask. Only your question, preferences and analysis context go to the model. No audio file is attached.'}`,
    'Try the idea on a new track. The wizard does not apply edits. Analyze again after you change the song.',
  ], 'track suggestions critique idea feedback co-producer', 'critique')
  critique('mascot-settings','Choose a mascot and its personality',[
    'Open Mascot next to Critiquing Wizard in Co-producer. Turn on Show the mascot. The default character is a little synth with headphones.',
    'Choose a Tone. Reserved keeps it short. Light roast can tease the arrangement. Choose Writing style separately for standard English, casual slang, AAVE, Jamaican Patwa or your own wording.',
    'Choose a side, the center or Floating. Drag the character to move it or focus it and use arrow keys. Select Pause motion for a still character.',
    'Choose Done. Open Critiquing Wizard and click Analyze. The mascot shows when the passage is being checked, then gives feedback. Close the bubble to hide it or choose Turn off.',
  ], 'assistant personality jokes English dialect style position mascot animation', 'mascot',[
    browser ? 'Offline lines use short phrases. Custom instructions require a connected desktop model.' : 'Ask sends the selected style with the question. Custom text is shared only in Custom mode. Do not put personal details in it. Style quality depends on your connected model.',
  ])
  critique('mascot-image','Use your own mascot picture',[
    'Open Mascot. Choose My image under Character. Select a PNG, JPG, GIF or WebP stored on your device.',
    'Choose a file up to 512 KB, no more than 2,048 pixels wide or tall. Preview the character before closing settings.',
    'Switch back to Studio synth to keep the image for later. Choose Forget image to remove the copy from this device.',
    'Reset all restores the original mascot settings, removes the local image and turns the mascot and preview playback off.',
  ], 'mascot upload image photo animated avatar PNG GIF JPEG WebP', 'mascot',['The picture stays out of project files and model requests.'])
  critique('listen-together','Hear the passage during a review',[
    'Open Critiquing Wizard and choose a track or the mix. Set a range. Turn on Play the passage while reviewing.',
    'Choose Analyze. After the local render, the passage plays once alongside the feedback. It leaves the playhead where it was.',
    'Select Stop preview or close the wizard to stop it. If the song is already playing, the wizard leaves it running without adding a second copy.',
    'To set a default for future reviews, open Mascot and change Play the passage during review. The character can stay off.',
  ], 'listen playback play along feedback monitoring critique', 'critique',['Playback is off by default. A loud preview is turned down for listening. Measurements still use the original signal.'])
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
  help('setup-remove', 'Remove an older copy safely', [
    'Open File → Install, update or remove. Confirm the platform and version at the top. If an earlier launch appears, it refers to this profile only.',
    'Choose Uninstall and follow the steps. Save and verify a backup before removing software.',
    browser
      ? 'Remove the intended browser extension only. Browser recovery copies can disappear with the extension.'
      : 'Quit CURE8 before removing the application. Keep projects and samples outside the installation folder. Use Update instead if you want to keep using CURE8.',
  ], 'uninstall remove wizard setup', 'updates')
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
