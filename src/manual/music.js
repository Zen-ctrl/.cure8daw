// Offline procedures use the same actions as the editor. Platform-specific
// steps are chosen before search or an assistant sees the guide.
export function musicGuides({ mod, alt, mac, windows, browser, firefox, lite, arch }) {
  const list = []
  const section =
    (name, defaultAction) =>
    (id, title, keywords, steps, tips = [], action = defaultAction) => {
      list.push({ id, section: name, title, keywords, steps, tips, ...(action ? { action } : {}) })
    }
  const right = mac ? 'Secondary-click' : 'Right-click'
  const undo = `Press ${mod}+Z to undo the last edit.`
  const mouse = mac
    ? 'On a trackpad, use your secondary click gesture to open a clip menu.'
    : 'Right-click the body of a clip to open its menu.'
  const transport = section('Playback and timing')
  transport(
    'play-stop',
    'Start, pause and return to the beginning',
    'transport play stop rewind hear space home',
    [
      'Open a project with music on the timeline. The numbers along the top are bar numbers. Each bar contains four beats.',
      'Click the right-facing Play triangle or press Space. The vertical line marks the part you hear.',
      'Press Space again to pause at that point. Press it again to continue.',
      'Click the square Stop button to stop and return to bar 1. The Return to start button takes forward playback back to bar 1 while it keeps playing.',
    ],
    [
      browser
        ? 'Use the on-screen transport if the browser or a focused button handles the key.'
        : 'Click outside text fields and close dialogs if a shortcut has no effect.',
      'During recording, Space ends the take.',
    ],
  )
  transport(
    'playhead-seek',
    'Move the playhead to an exact beat',
    'seek drag tracker ruler scrub line position rewind',
    [
      'Find the marker above the track lanes. Click the ruler to jump, or hold the marker and drag left or right.',
      'Watch the time and bar readout. Keep dragging past the left or right edge to scroll.',
      `For a position between grid lines, start on the ruler and hold ${alt} while you drag.`,
      'Release to continue in the same direction, or press Esc before releasing to cancel.',
    ],
    [
      'Playback goes quiet during a drag. If you started paused, it stays paused.',
      'The piano roll and waveform also have rulers. They move the same song position.',
    ],
  )
  transport(
    'zoom-timeline',
    'Zoom a timeline, piano roll or recording',
    'magnify zoom wheel fit horizontal waveform trackpad',
    [
      `Point to the beat you want to keep in view. Hold ${mod} and turn the wheel over that editor.`,
      'For the entire arrangement, use the magnifying glass buttons beside the editor tabs.',
      'For notes, open Clip on a MIDI clip and use the minus and plus controls in the note toolbar.',
      'For a recording, open Clip on the waveform. Choose Fit to see the whole recording region again.',
    ],
    [
      browser
        ? 'If the browser zooms the whole page, use the buttons in the editor.'
        : 'Each editor remembers its own zoom while you work.',
    ],
  )
  transport(
    'tempo-loop',
    'Set the tempo, count beats and repeat playback',
    'BPM bpm tempo metronome click loop time signature',
    [
      'Click the number beside BPM at the top. Enter a tempo from 20 to 999 and press Enter or click outside the field.',
      'Click the Metronome button beside Loop to hear a reference beat during forward playback.',
      'Click Loop or press L to repeat the project. Start playback and listen past the end.',
      'Click Loop or press L again to switch repetition off. Click Metronome again to switch the click off.',
    ],
    [
      'The project uses 4/4. At 120 BPM, one beat lasts half a second.',
      'Check recordings against the beat after a tempo change. A new tempo alone does not stretch a recorded performance to match.',
    ],
  )
  transport(
    'reverse-mix',
    'Listen to the whole song backwards',
    'reverse backward play left arrow scratch',
    [
      'Click Stop to start from the end of the music, or move the playhead to a point inside the song.',
      'Click the left-facing triangle or press Shift+Space. Wait for the stereo preview. Click again to cancel preparation.',
      'Use Space to pause and resume. Click the forward Play triangle to switch direction.',
    ],
    [
      'The preview supports up to ten minutes at 44.1 kHz. Track meters and the click are unavailable during reverse playback. Music edits require a fresh preview.',
      'WAV export follows the arrangement. Reverse an individual audio clip to include that change in an export.',
    ],
  )
  transport(
    'editor-space',
    'Make more room for tracks or notes',
    'resize divider dock editor hide panel tabs sidebar expand',
    [
      'Drag the divider above the lower editor up for more room to edit notes or down for more track lanes.',
      browser
        ? 'Click the chevron beside the zoom controls to hide or show the editor.'
        : 'Click the chevron beside the zoom controls or press Tab to hide or show the editor.',
      'Drag the vertical divider beside the assistant to adjust its width. Use the sidebar button next to the CURE8 menu to hide or restore it.',
    ],
  )
  transport(
    'performance-keys',
    'Follow a part on the animated piano keyboard',
    'F11 performance falling notes piano display',
    [
      'Solo a MIDI track with its S button if you want to follow one part.',
      'Click the piano button in the top bar to enter Performance view. Start playback.',
      'Watch the colored notes approach the keys. Match the lit keys to your part.',
      'Press Esc to close the display. Switch off Solo to hear the other tracks again.',
    ],
    [
      browser
        ? 'The browser may reserve F11 for full screen. Use the piano button.'
        : 'F11 also toggles Performance view when the app receives the key.',
      'This view follows audible MIDI in the 88-key piano range. Convert a recording to MIDI to see its notes.',
    ],
  )

  const arrange = section('Tracks and clips', 'tabClip')
  arrange(
    'add-lane',
    'Create a track and a four-bar MIDI clip',
    'new track lane synth piano pad drum clip phrase',
    [
      browser
        ? 'Click New track at the upper left of the timeline.'
        : `Click New track at the upper left of the timeline or press ${mod}+T.`,
      'Choose an instrument. Try Felt piano for chords, Velvet strings for a pad, Round sub for bass, Glass bells for short tones, Silk lead for melody or Studio kit for drums.',
      'Double-click an empty spot in the new lane at the bar where you want to begin. This creates a clip 16 beats long.',
      'Click Clip below the timeline to see its notes. Drag the right edge of the clip on the timeline to change its length.',
    ],
    [
      'Choose Audio for a recording. Adding a MIDI clip while an audio lane is active creates an instrument track.',
    ],
  )
  arrange(
    'track-menu',
    'Rename, color and reorder tracks',
    'track menu header arrange order labels color delete duplicate',
    [
      'Click a track name on the left to open its menu. Choose Rename or recolor.',
      'Type a short name, choose a track color and click Save.',
      'Open the track name again and choose Move up or Move down. Repeat to move farther.',
      'For a second version with the same clips, choose Duplicate track. To discard an entire lane and its contents, choose Delete track.',
    ],
    [undo],
  )
  arrange(
    'place-clip',
    'Move or trim a clip',
    'arrange drag drop shorten resize length trim cut head tail',
    [
      'Stop playback. Drag the middle of one clip to the left or right. Watch the label for its new start.',
      'To change tracks, drag vertically to a suitable lane. Check the instrument on the destination track.',
      'To change length, drag only the right edge. The label now shows the end. A recording stops at its source boundary.',
      'To remove the beginning, place the playhead where the part should start. Split it, then delete only the unwanted piece.',
    ],
    ['Esc cancels an unfinished drag. Unfreeze a frozen track before editing it.', mouse],
  )
  arrange(
    'edit-clip-menu',
    'Split, rename, repeat or delete a clip',
    'cut splice scissors duplicate repeat phrase remove menu',
    [
      'Click a clip and move the playhead inside it. A split exactly at an edge has no effect.',
      `${right} the clip and choose Split at playhead, or press ${mod}+E. Listen across the cut.`,
      `${right} one piece and choose Rename to give it its own name.`,
      `Choose Duplicate in its menu or press ${mod}+D with the clip active to place a copy immediately after it. Check for an overlap.`,
      'To remove a whole block, choose Delete clip in its menu. Check the clip title before deleting.',
    ],
    [
      'A MIDI note crossing a split becomes a note on each side. Splitting a recording leaves the original file intact.',
      undo,
    ],
  )
  arrange(
    'timing-grid',
    'Choose Grid, Smart or Free timing',
    'magnet snap grid triplet bars beat precision placement off',
    [
      'Open the timing menu above the arrangement. Choose Grid to align starts and ends to a division, Smart for a gentle pull toward nearby beats or edges, or Free to move without snapping.',
      'Choose a spacing. Try 1 bar for sections, 1/4 for beats or 1/16 for a drum pattern. For three equal notes per beat use 1/8 T.',
      'Drag the body to align the start or the right edge to align the end. In Smart mode, move within seven screen pixels of the target.',
      `Hold ${alt} during one drag to move freely. Use ${mod}+G to turn timing snap off and back on.`,
    ],
    [
      'The piano roll and timeline share timing settings. Picking a division turns snap back on. Changing the grid leaves existing notes in place.',
      'Zooming out can hide some lines. The selected timing still applies. Scale lock affects pitch separately.',
    ],
  )
  arrange(
    'overlap-clips',
    'Blend two takes or let them play together',
    'overlap crossfade transition layer avoid linear equal power covered select hidden',
    [
      'Put two clips in the same lane. In Overlap above the timeline, choose Crossfade for equal power or Linear fade for two similar takes.',
      'Drag one end a little way over the other. Watch for the two curves and listen across the join.',
      'Drag farther for a longer blend. Separate the clips to remove an automatic blend.',
      'Choose Layer to hear both at once. Choose Avoid to reject a new collision. Hold Shift during a single clip move to layer for that move.',
    ],
    [
      'A fully covered clip or a three-way overlap can stay layered. Open the top clip’s menu and choose the entry named Select followed by the covered clip’s name.',
      'The menu sets new transitions. Use Fades to change an existing one.',
    ],
  )
  arrange(
    'shape-fades',
    'Control a fade-in, fade-out or linked transition',
    'envelope curve gain volume fade in out trim handles crossfade',
    [
      'Point to a clip. Drag a small square below its title toward the middle to lengthen a fade. Double-click the square to reset that end.',
      `Click Fades above the timeline or press ${mod}+Shift+F. Use a slider, type a length in beats or choose a preset.`,
      'Choose Equal power for a fuller middle or Linear for a straight change in level. Use the Crossfade row to link eligible overlapping ends.',
      'Click Listen to preview the transition. Click Apply to keep the change in one undo step, or Cancel to leave it as it was.',
    ],
    [
      'Editing one linked edge by hand makes the two fades independent. Clear fades also clears the matching side of any still-linked transition.',
      'Fades happen before track effects. Delay and reverb can ring beyond the clip. Use WAV to preserve the audible result.',
    ],
  )
  arrange(
    'reverse-audio',
    'Reverse one recording or just one section',
    'backward reverse audio sample waveform chop restore REV',
    [
      'Select an audio clip. For just one section, split the recording at both ends of that section first.',
      'Click the section you want. Open Clip and click Reverse by the waveform, or choose Reverse audio clip in the clip menu.',
      'Check for REV in the title. Play across the edges and adjust the fades if needed.',
      'Click Reversed or choose Restore forward audio to undo the direction change.',
    ],
    [
      browser
        ? 'Use the on-screen button to avoid the browser reload shortcut.'
        : `${mod}+R toggles the selected recording’s direction.`,
      'Only the trimmed region changes. Your original file stays intact.',
    ],
  )
  arrange(
    'transcribe-audio',
    'Turn an audio clip into editable MIDI',
    'convert audio to MIDI tune song pitch chord drums melody harmony transcription',
    [
      'Select a recording with an available waveform. Trim or split out the clearest section.',
      `${right} the clip and choose Convert audio to MIDI. For straight timing, check Snap notes to the current grid before choosing a mode.`,
      'Choose Melody for one voice, an instrument or bass. Choose Harmony for held chords. Choose Drums for kick, snare and hi-hat patterns.',
      'Wait for the new muted MIDI track at the same position. Mute the source, unmute the new lane with M and compare.',
      'Open Clip to fix pitches and timing. Restore the original track’s mute state when you finish.',
    ],
    [
      'Overlapping sounds can create extra or missing notes. Use one isolated part where possible. Cancel stops the analysis.',
    ],
  )
  arrange(
    'freeze-instrument',
    'Freeze a MIDI track and bring it back',
    'CPU freeze thaw render unfreeze lock notes save performance',
    [
      'Choose a MIDI instrument track containing notes. Check the instrument and the Attack and Release settings in Device.',
      'Click Freeze beside the editor tabs. Wait for Frozen to appear in the track header.',
      'Play the project. You can still adjust the level, pan, filter and time effects on the frozen recording.',
      'Click Unfreeze to restore the original instrument and MIDI clips before changing their notes, timing or fades.',
    ],
    [
      'Freeze uses a recording for playback and takes more project space. The render must fit within 30 minutes and 256 MiB.',
      'This is a whole-track operation. A track containing independent audio clips cannot be frozen this way.',
    ],
  )

  const roll = section('Piano roll and drums', 'tabClip')
  roll(
    'roll-pencil',
    'Draw a melody or chord in the piano roll',
    'MIDI piano roll pencil draw add pitch note chord',
    [
      'Select a MIDI clip and open Clip below the timeline. Click a key on the left to hear its pitch.',
      'Set Grid to 1/8 and click the pencil. Click an empty cell to add a note. Higher rows mean higher pitches. Moving right means later in the clip.',
      'Add another note farther right to continue the melody. Place notes above one another at the same time to build a chord.',
      'Switch to the pointer when you finish drawing. Click a note to hear it or start playback from the clip.',
    ],
    [
      'A new note normally spans two grid spaces. It stops at the end of the clip.',
      'If you see a waveform, choose a MIDI clip or convert the recording first.',
    ],
  )
  roll(
    'roll-note',
    'Change the pitch, start or length of a note',
    'MIDI piano roll edit move resize duration erase delete pitch',
    [
      'In Clip, choose the pointer beside the pencil. Click the body of an existing note.',
      'Drag up or down to change pitch. Drag sideways to change when the note starts.',
      `Drag the right edge to change the end. Hold ${alt} to bypass timing snap. Press Esc during a drag to cancel.`,
      `${right} an unwanted note to erase it. Use ${mod}+Z if you removed the wrong one.`,
    ],
    [
      'If a pitch is hard to reach, check Scale lock. For very short notes, zoom in before grabbing the edge.',
    ],
  )
  roll(
    'roll-velocity',
    'Make one note louder or softer',
    'velocity accent dynamics attack force humanize piano roll',
    [
      'Open a MIDI clip in Clip. Find the Velocity bars directly under the notes.',
      'Find the bar aligned with the start of the note. Point to it to check its velocity.',
      'Drag up for a stronger attack or down for a softer one. Listen to the notes before and after it.',
      'For a more varied beat, keep strong hits high and lower the notes between them.',
    ],
    ['Velocity belongs to one note. Use Mix to change the whole track.'],
  )
  roll(
    'roll-quantize',
    'Tighten the timing of a recorded phrase',
    'quantize rhythm align note starts fix timing MIDI',
    [
      'Select the MIDI clip. Play it once and listen for the shortest deliberate notes.',
      'Open Clip and choose Grid. Use 1/16 for four equal steps per beat or 1/8 T for three.',
      'Click Quantize all. This moves the starts of all notes in the active clip to the grid.',
      `Listen again. If the rhythm feels too rigid, press ${mod}+Z, choose a finer grid or move only the late notes yourself.`,
    ],
    ['Quantizing affects note starts. Adjust lengths and velocities separately.'],
  )
  roll(
    'roll-stacked',
    'Line up two parts in Stacked view',
    'ghost faint reference notes layers stacked alignment harmonies',
    [
      'Select the MIDI clip you want to edit. Make sure another MIDI part plays at the same time.',
      'Open Stacked. Use the faint notes from other parts as a timing and pitch reference.',
      'Edit the foreground notes. To change a reference part, click that part’s clip in the timeline instead.',
      'Return to Clip to see just the current phrase.',
    ],
    [
      'Reference notes are for comparison. A recording needs MIDI transcription before you can use its pitches this way.',
    ],
    'tabStacked',
  )
  roll(
    'kit-first-beat',
    'Program a one-bar drum beat',
    'drum machine pattern kick snare hat Studio kit percussion',
    [
      'Click New track and choose Studio kit. Double-click the lane at the start of a bar. Shorten the clip to one bar by dragging its right edge.',
      'Open Clip. Select Grid 1/8 and the pencil. Find C2, MIDI note 36. Click on beats 1 and 3 for the kick.',
      'Find D2, note 38. Add a snare on beats 2 and 4.',
      'On F♯2, note 42, add a closed hi-hat every eighth note. Try A♯2, note 46, in place of the final hit.',
      'Use Velocity to soften alternate hits. Play the bar. Open the clip menu and choose Duplicate to repeat it.',
    ],
    ['Click the keys to check each drum. Drum numbers keep their kit assignments when Scale lock is on.'],
  )
  roll(
    'keyboard-play',
    'Play an instrument with the typing keyboard',
    'qwerty keyboard notes keys computer piano audition',
    [
      'Choose a pitched instrument track. Check which track has the R button lit. An armed track gets keyboard notes first.',
      'Close any dialog and click away from text fields. Press A S D F G H J K for the white keys from middle C to the next C.',
      'Use W E T Y U for the black keys between them. Hold several keys together for a chord.',
      'Turn off Scale lock to hear every chromatic pitch. Use recording to keep a performance.',
    ],
  )
  roll(
    'keyboard-record',
    'Record a MIDI keyboard take',
    'record arm keyboard MIDI R notes input live take',
    [
      'Choose a MIDI instrument track and click R next to its name. Only one lane can be armed at a time.',
      'Place the playhead where you want the take to start. Set the tempo and click Metronome if needed.',
      'Press R on the typing keyboard or click the round Record button in the top transport. Play your controller or the computer keys.',
      'Release the notes. Press Space or the recording stop button. Select the MIDI take on the lane and open Clip.',
      'Listen back. Adjust timing with the pointer or Quantize all. Turn off the track’s R button when you finish.',
    ],
    [
      'With no armed track, Record offers a new MIDI track or a microphone take.',
      'If the take is empty, confirm the input and channel in Studio settings. Unfreeze a frozen lane first.',
    ],
  )

  const theory = section('Keys, chords and harmony', 'tabTheory')
  theory(
    'choose-scale',
    'Choose a key and hear its scale',
    'project root tonic major minor harmonic melodic modes Dorian Phrygian Lydian Mixolydian Locrian pentatonic blues',
    [
      'Click the key name beside BPM or open Theory. Choose the first note, called the root, in Key & scale.',
      'Choose a scale and click Play scale. Try A Minor, then A Harmonic minor. Listen to the higher seventh note leading back to A.',
      'Try Harmonic major, Melodic minor, a mode or one of the pentatonic scales. Watch the chord choices change.',
      'Choose the key you want to keep. The Clip editor uses the same project setting.',
    ],
    [
      'Changing the key changes the guide. Existing notes keep their pitches. To move pitches already written, use Theory aids.',
    ],
  )
  theory(
    'lock-scale',
    'Keep a new melody in key',
    'scale lock snap magnet off key notes melody fit pitch',
    [
      'Select a pitched MIDI clip and open Clip. Choose the root and scale next to Scale lock.',
      'Click Scale lock to turn it on. Draw a few notes, drag a note vertically or play your keyboard. The editor guides pitches into the scale.',
      'To keep a passing note outside the scale, turn the lock off, place that note and turn the lock back on.',
      'Use the Grid menu separately to control timing.',
    ],
    [
      'The lock also applies to pitched staff entry. Existing notes keep their pitches when moved only sideways. Drums and audio bypass the lock.',
    ],
    'tabClip',
  )
  theory(
    'fix-scale',
    'Find notes outside the key and decide what to change',
    'Theory aids next outside stripes fit clip pitch wrong note correction',
    [
      'Open a pitched MIDI clip. Click Theory aids in Clip or Stacked. Check the in-scale count and look for striped notes.',
      'Click Next outside to visit one of them. Click the nearby note names to hear alternatives.',
      'Click Use beside the pitch you prefer, or leave the note as written and go to the next one.',
      'For the entire phrase, click Fit clip. Listen before continuing. One undo restores the original notes.',
    ],
    [
      'Fit clip prefers the higher pitch in a tie. It skips a note if both nearby pitches are occupied. Notes outside the trimmed region are excluded.',
    ],
    'tabClip',
  )
  theory(
    'harmonize-note',
    'Add a second voice to a melody note',
    'harmony harmonize intervals thirds fifths theory aids Fits degree',
    [
      'Open Clip on a pitched phrase and turn on Theory aids. Click a note in the scale.',
      'Read its name and scale degree. Degree 1 is the home note. The interval compares it with the previous attack.',
      'Choose a harmony in the interval menu. Click the nearby play button to hear the two notes together.',
      'Click Add to place the second note with matching timing and velocity. Click a name under Fits to hear a possible backing chord.',
    ],
    [
      'The guide skips pitches already in use at that time. Try another melody note if no choice is available.',
    ],
    'tabClip',
  )
  theory(
    'guide-tips',
    'Ask about a note or turn theory tips off',
    'tips advice Theory aids assistant ask hide suggestions help',
    [
      'Select a pitched note in Clip with Theory aids open. Click Ask to prepare a question in the assistant.',
      'Read the question. Edit it and send it only if you want an answer.',
      'Click Tips on in the guide to hide the short hints. You can also change this preference in Studio settings.',
      'Close the guide with × to hide its markings. Scale lock has its own switch.',
    ],
    ['The tips setting applies to other projects on this device. The guide and its controls work offline.'],
    'tabClip',
  )
  theory(
    'fifths-wheel',
    'Use the circle of fifths and drag a chord into a song',
    'wheel key relative minor major circle of fifths drag drop triad root',
    [
      'Open Theory. The outer ring holds major keys. The inner ring holds their relative minors. For example, C major and A minor share the same notes.',
      'Click a key to set the project key. To use a chord without switching keys, drag the key from the ring instead.',
      'Drop the chord on an empty beat of a pitched MIDI track. Watch for the track and position in the preview. Press Esc before releasing to cancel.',
      'Select the new clip to change its notes. For an animated view of the harmony during playback, click Live below the circle.',
    ],
    [
      'Dropping over existing music, a drum lane, an audio lane or a frozen lane makes a new piano track. You can also drop onto another project tab or its timeline in split view.',
    ],
  )
  theory(
    'build-progression',
    'Build a chord progression and hear it before inserting',
    'song harmony chord palette progression preset pop jazz blues turnaround canon sevenths triads',
    [
      'Open Theory. If suggestions are visible, click Chord palette. Choose a key and scale.',
      'Click chord names to hear them and add them in order. In C Major try C, G, Am and F. To start with a pattern, choose a preset in Progression.',
      'Choose 1 beat, 2 beats, 1 bar or 2 bars per chord. Try Sevenths to add one more voice to the chords.',
      'Click Preview. Click a chord in the working sequence to remove it, use the arrow to remove the last one or click Clear to start over.',
      'Position the playhead near the start of the desired bar and click Insert progression. The new Chords track opens in Score.',
    ],
    [
      'A preset replaces the working sequence. The sequence holds up to 16 chords. Insert it into the arrangement before saving to keep the notes.',
    ],
  )
  theory(
    'drop-progression',
    'Place a progression on a specific track or beat',
    'drag all exact time chord strip transfer drop snap',
    [
      'Build the progression in Theory and select the duration per chord.',
      'Drag Insert progression or the center of the wheel marked Drag all. For one chord, drag its name from the sequence.',
      `Aim at an empty part of a pitched lane. Watch the destination label. Hold ${alt} to bypass grid snapping.`,
      'Release to create a MIDI clip. Check the destination lane and play it back.',
    ],
  )
  theory(
    'chord-ideas',
    'Find a next chord and sketch a melody over it',
    'suggest chord ideas voice leading melody theory aids compose',
    [
      'Open Theory and click Theory aids. Start with a chord or a progression preset.',
      'Click one of the suggested chord names to hear it. Click its plus button to add it. The next choices follow the updated sequence.',
      'Click Preview to hear the result. Insert the progression to make its MIDI track.',
      'At the same bar, return to Theory and choose Add melody. Open Clip on the new Melody track to edit the notes.',
    ],
    ['Add melody creates a new part. With an empty sequence it uses a four-bar example in the project key.'],
  )
  theory(
    'read-harmony',
    'Identify and reuse chords in existing MIDI',
    'detect chord analysis From MIDI clip song extract roman numerals',
    [
      'Choose a clip containing pitched MIDI notes. Open Theory and switch to Chord palette if necessary.',
      'In From MIDI, click Clip for the current part or Song to consider audible MIDI across the arrangement.',
      'Click a chord badge to hear the pitches. Drag a badge to an empty space on a pitched track to make a new clip.',
      'Compare by ear. A group of notes can have several plausible chord names.',
    ],
    [
      'For recorded audio, convert it to MIDI first. Check muted and soloed lanes before reading the whole song.',
    ],
  )

  const score = section('Score and tablature', 'tabScore')
  score(
    'read-score',
    'Read a MIDI part as sheet music',
    'notation sheet music piano grand staff clef viola concert score follow pages',
    [
      browser
        ? 'Select a MIDI clip and click Score.'
        : `Select a MIDI clip and click Score or press ${mod}+Shift+M.`,
      'Choose Clip for the current phrase or Track for all the clips on this lane. Track view is for reading.',
      'Choose Auto or select Piano for two staves, Treble or Bass for concert pitch, or Viola for alto clef.',
      'Choose 1, 2, 4 or 8 bars per page. Use the arrows to change pages. Turn Follow on to turn pages during playback.',
      'Click Roll to show or hide the piano roll underneath. Use the minus and plus buttons on the score to change notation size.',
    ],
    [
      'With Write off, click a note while paused to hear its chord and move the playhead. Convert audio to MIDI first.',
    ],
  )
  score(
    'write-score',
    'Enter notes and chords directly on the staff',
    'write staff score notation flat sharp natural accidentals duration dotted',
    [
      'Select an editable MIDI clip and open Score. Choose Clip and switch Write on.',
      'Choose a length from Whole through 32nd. For a steady pulse try Quarter. Choose a placement grid of 1/8, 1/16 or 1/32.',
      'Choose In key to follow the key signature. Choose Flat, Natural or Sharp for a different accidental. Turn off Scale lock in Clip first if you need pitches outside the scale.',
      'Point to a line or space. Check the green preview and the sounding pitch. Click to enter a note. Click above or below it at the same time for a chord.',
      'Turn Write off before clicking around just to listen.',
    ],
    [
      'A shorter note length can refine the placement grid. Entry ends at the clip edge. On piano, pitch determines the staff, with middle C at the split.',
    ],
  )
  score(
    'edit-score',
    'Move, lengthen or erase a written note',
    'score notation drag resize shift tied note delete',
    [
      'In Score, select Clip and turn on Write. Click the note head to hear it.',
      'Drag up or down to change the pitch, or sideways to move the start. Press Esc mid-drag to cancel.',
      'Hold Shift and drag a head to move its end. For an exact length, choose a length first and Shift-click the head.',
      `${right} a head to erase it, or select it and press ${mac ? 'Delete' : 'Delete or Backspace'}.`,
    ],
    [
      'A tied note can represent a single long MIDI note. Moving its head changes that underlying note.',
      undo,
    ],
  )
  score(
    'score-rests',
    'Reduce tiny rests without changing playback',
    'clean sheet rhythm grouping short gaps staccato dotted quantization',
    [
      'Open Score and choose a display grid. Start with 1/16 and switch to 1/32 to inspect finer timing.',
      'Turn on Group rests. Small gaps of up to a sixteenth can be joined if that makes an eighth, dotted eighth or quarter.',
      'Turn the switch off to inspect the individual rests on the display grid. Use fewer bars per page for a crowded phrase.',
    ],
    [
      'The display grid and rest grouping leave existing MIDI timing alone. For a timing edit, use the piano roll.',
    ],
  )
  score(
    'score-tab',
    'Get guitar or bass tablature from MIDI',
    'fret strings TAB guitar bass capo drop D tuning tab',
    [
      'Open Score on a MIDI clip. Choose Guitar · staff + TAB or Bass · staff + TAB.',
      'For guitar, choose Standard or Drop D tuning. Set No capo or select a capo position if used.',
      'Read the fret numbers under the written notes. Check any warnings for notes that do not fit the instrument.',
      'To change a note, select Clip and Write and edit on the pitched staff. The tablature follows the MIDI.',
    ],
    [
      'Check whether a suggested fingering is comfortable on your instrument. Change the octave in the roll if necessary.',
    ],
  )
  score(
    'score-sax',
    'Read or write a transposing saxophone part',
    'alto tenor soprano baritone saxophone transpose written concert pitch',
    [
      'Open Score on a pitched MIDI clip. Choose Alto sax or Baritone sax for E♭, or Tenor sax or Soprano sax for B♭.',
      'Read the written part. Switch temporarily to Treble · concert to compare with the sounding pitch.',
      'To write, choose Clip and enable Write. Check the pitch readout as you enter notes. On alto sax, written A4 gives concert C4.',
    ],
    ['The part menu changes how the music is written. Choose a sound separately in the track header.'],
  )
  score(
    'score-drums',
    'Enter kick, snare and hi-hat on a drum staff',
    'percussion GM drum notation kit noteheads',
    [
      'Select a Studio kit clip. Open Score, choose Drums · GM kit, select Clip and enable Write.',
      'Place the kick at the F4 staff position, snare at C5 and closed hat at G5. Check the sound as you click.',
      'Turn Roll on underneath to choose alternate drum pitches that share a printed position.',
    ],
    ['These positions represent drum hits. Use the Studio kit to hear percussion.'],
  )

  const inputs = section('Audio and MIDI devices', 'settings')
  const system = mac
    ? 'macOS Sound settings'
    : windows
      ? 'Windows Sound settings'
      : 'your desktop sound settings'
  inputs(
    'mic-level',
    'Find a microphone and test its level',
    'audio input USB interface permission settings signal meter',
    [
      `Connect the microphone or interface. Check that the input meter in ${system} moves when you speak.`,
      'Open Settings with the gear. Choose Detect devices to list the available inputs and outputs.',
      `Allow microphone access for ${browser ? (firefox ? 'Firefox and the studio tab' : 'your browser and the studio tab') : 'CURE8'} if prompted. Select your mic under Recording input.`,
      'Click Check mic level and sing the loudest part for five seconds. Adjust the input gain on the interface if the meter barely moves or stays full. Test again.',
    ],
    ['The level check saves nothing and sends no sound to your speakers.'],
  )
  inputs(
    'output-device',
    'Change headphones or recover a disconnected device',
    'output speakers jack unplug audio interface sound sink',
    [
      'Stop playback. Plug in the headphones or reconnect your interface.',
      'Open Settings and click Refresh. Select your headphones in Output and check Recording input separately.',
      `If Output is unavailable, choose the playback device in ${system} and use the system default.`,
      'To clear old device choices, click Reset devices. Check your MIDI input and channel again before recording.',
    ],
  )
  inputs(
    'midi-devices',
    'Connect a MIDI keyboard and filter its channels',
    'USB piano controller Web MIDI ports external hardware',
    [
      'Connect the controller and turn it on. Open Settings.',
      'If Connect MIDI keyboard appears, click it and allow MIDI access. Click Refresh after connecting a new device.',
      'Choose the controller under MIDI keyboard. All inputs listens to every connected input.',
      'Start with All channels. If the keyboard sends different parts on different channels, select the one you want, from 1 to 16.',
      'Close Settings, choose a MIDI instrument track and arm it with its R button. Play a few notes.',
    ],
    [
      browser
        ? 'Device support depends on your browser and its permissions. If MIDI access is unavailable, you can still import a MIDI file.'
        : 'Open MIDI outputs in Settings to check the ports available for live voice control.',
    ],
  )

  const mic = section('Recording and voice to MIDI', 'mic')
  mic(
    'trace',
    'Edit a pitch curve as MIDI with Trace',
    'Trace pitch editor voice microphone humming samples transcription review audio MIDI',
    [
      'Open File → Trace · Pitch to MIDI or choose Trace in the microphone panel. Use one clear voice or instrument. For overlapping parts, isolate one line first.',
      'Drop one audio file up to 24 MB, click Use selected clip, or choose Record mic and then Finish recording. Use 0.15 to 30 seconds. Capture stops at 30 seconds.',
      'Choose Voice for singing or Instrument for a wider range. Try Fast notes for short attacks or Steady for vibrato. Adjust the noise gate if needed. Reduce noise affects detection only. Retrace replaces your edits with a fresh draft.',
      'Drag a block up or down for pitch, sideways for timing, or drag an edge to trim it. Double-click inside to split. Join next uses the first pitch. Snap to scale uses your project key. Undo and Redo work inside Trace.',
      'Listen to Original and MIDI. Stop returns to the start. The line shows the source pitch. Editing blocks changes the MIDI draft and leaves the recording alone.',
      'Save MIDI exports this draft. Save source WAV saves the decoded recording. Add to project creates MIDI at the playhead with a muted source track. For a selected clip, it adds muted MIDI aligned with the existing audio instead.',
      'Save the project before closing it. To continue editing, open the MIDI clip in the piano roll. Uncommitted Trace edits disappear when you close the panel.',
    ],
  )
  mic(
    'trace-review',
    'Review Trace pitches with a model',
    'Trace note interpretation correction AI optional external JSON',
    [
      'Select a detected note near the passage you want to check. Choose Review with AI. Check the note range shown.',
      'The request includes project key, pitches, note lengths and measured pitch deviations for up to 24 notes. Share this only with a model you trust. Audio files stay local.',
      browser
        ? 'Copy the request into your own model. Paste its response in the reply box and click Preview reply.'
        : 'Ask your connected model or copy the request into a separate model. For a copied request, paste the response and click Preview reply.',
      'Review the listed edits and play MIDI. Only changes within one semitone are allowed. Apply changes accepts the preview. Cancel review keeps the previous draft.',
    ],
  )
  mic(
    'mic-audio',
    'Record a vocal or instrument as audio',
    'microphone raw take WAV audio only',
    [
      'Put on headphones. Set the project tempo and click the ruler where the take should begin.',
      'Open Mic in the transport and choose Recording input. Select Audio only under What to capture.',
      'Click Start recording, perform your part and press Space or click Stop when finished.',
      'Play the new WAV track. Save the project to keep it. You can add notes later with Review take and Create MIDI.',
    ],
    [
      'The microphone signal stays out of the speakers during capture. The original is a 16-bit WAV at the recording rate shown in Mic.',
    ],
  )
  mic(
    'mic-live',
    'Hum a melody and watch the notes appear',
    'live microphone sing voice to MIDI audio note detection first MIDI',
    [
      'Choose a comfortable BPM and place the playhead at the start of a bar. Open Mic.',
      'Choose Voice in Instrument & score. Select Audio + live MIDI and choose CURE8 · microphone as the Note source.',
      'Click Start recording. Hum one note at a time for four bars. Leave a little space between repeated notes so each gets its own start.',
      'Watch the pitch display and stop. The original WAV stays on one track and First MIDI starts muted on another.',
      'Use Review take to hear the result before changing the notes.',
    ],
    ['For several pitches at once, use Audio + MIDI after recording and choose Harmony.'],
  )
  mic(
    'mic-import',
    'Turn an existing voice recording into notes',
    'upload file phone memo voice audio song import transcription',
    [
      'Click the timeline ruler at the intended start. Open Mic and choose Instrument & score.',
      'Choose Audio + MIDI after recording. Choose Melody for a single voice, Harmony for sustained chords or Drums for a kit.',
      'Click Import voice and choose an audio file your system can decode. Wait for Review take.',
      'Listen to the WAV and the new notes. Check the first beat and the suggested instrument before editing.',
    ],
    [
      'Your source file stays unchanged. Compatible WAV audio can be kept directly. Other decoded recordings are converted for the project.',
    ],
  )
  mic(
    'mic-response',
    'Fix missing notes, hum or extra notes from vibrato',
    'pitch tracking gate dB threshold note range sensitivity runs noise',
    [
      'In Mic choose Audio + live MIDI with CURE8 · microphone, or Audio + MIDI after recording with Melody.',
      'Start with Balanced. Try Fast runs when short notes disappear, or Steady for vibrato that breaks a held note into pieces.',
      'Select Voice · D2–C6 to ignore low hum. Use Full range if the instrument goes outside those notes.',
      'Start with the Normal noise gate. Try Room or Loud if background sound creates notes, or Quiet to pick up softer singing.',
      'Record a short phrase again and compare the notes with the WAV.',
    ],
    ['The gate changes note detection. Use Noise reduction to create a separate cleaned recording.'],
  )
  mic(
    'mic-clean-audio',
    'Reduce rumble and noise between phrases',
    'clean WAV noise reduction denoise original take filter',
    [
      'Enable Noise reduction before recording. For an existing take, choose its clip, open Review take and click Clean audio.',
      'Play the Original and Clean WAV rows separately. Listen to the quietest syllables as well as the pauses.',
      'To transcribe the cleaned sound, choose Clean WAV under Analyze and click Analyze again or Create MIDI.',
      'Keep the version you prefer audible and mute the others. The original remains available.',
    ],
    ['The cleaner targets low rumble and quiet gaps. Sounds overlapping a sung note can remain.'],
  )
  mic(
    'mic-review',
    'Compare the first notes with the original and edit two notes',
    'review take A/B play together MIDI piano roll compare audition',
    [
      'Click the recorded clip. Open Mic and choose Review take.',
      'Play First MIDI, then the original. Select the MIDI version and click Play together to check it against the recording for up to 30 seconds.',
      'Choose Edit on the MIDI version. Drag an incorrect note up or down in the piano roll. Drag the right edge of a second note to fix its length.',
      'On the timeline, switch M off on the edited track and the original WAV. Mute any extra versions. Play from the beginning of the take.',
      'Open Review take again to save individual WAV or MID files with the buttons on their rows.',
    ],
    ['If a take has been cut or reversed, use Audio to MIDI on the edited audio clip.'],
  )
  mic(
    'mic-clean-notes',
    'Tidy a take or change its score',
    'clean MIDI snap grid score tabs analyze again instrument',
    [
      'Choose the take and open Review take. Listen to First MIDI and check for tiny stray notes and gaps.',
      'Choose Clean MIDI for a separate tidied version. Enable Snap to grid if the starts should line up with the project grid.',
      'Compare the two versions. Keep First MIDI for the original phrasing.',
      'Check Instrument & score and choose the correct instrument. Use Open score, or Open tabs for guitar or bass.',
    ],
  )
  if (!browser)
    mic(
      'mic-note-correction',
      'Check uncertain melody notes with an assistant',
      'AI correction voice pitch MIDI mistakes optional model',
      [
        `In Settings, choose ${lite ? 'a model you have connected in Lite' : 'an available assistant model'}. Set the project key and scale before checking notes.`,
        'For a melody, enable AI correction after recording in Mic or use AI correction in Review take.',
        'Check the named model. It receives short pitch sequences, note lengths and the project key to assess brief notes outside the scale. The WAV stays on your computer.',
        'If there are corrections, listen to the new muted version against First MIDI. Timing and velocity stay the same. Use the version that fits your melody.',
      ],
      [
        'A deliberate passing note can be outside the scale. If there are no candidates, or the check stops, keep working with the original take.',
      ],
    )
  mic(
    'mic-instrument',
    'Play a piano, lead, pad or bass with your voice',
    'sing live instrument chords monitor octave key register voice preview',
    [
      'Set the key and scale. Wear headphones. Open Mic, choose Audio + live MIDI and set Note source to CURE8 · microphone.',
      'Check Play an instrument with your voice. Choose a Sound. Start with As sung, then try Snap to key.',
      'For chords, choose Triads in key, Triad + bass or Sevenths in key. Try a single sung note first.',
      'Set Octave up or down by one or two octaves if needed. Use Fix register at C4 under Expression & MIDI output to keep the part in a consistent register.',
      'Use Try live to listen without saving for up to 90 seconds. Stop preview, then Start recording to keep the performance.',
      'Compare the original WAV, First MIDI and Voice instrument parts.',
    ],
  )
  mic(
    'mic-expression',
    'Send sung notes and expression to a MIDI instrument',
    'MIDI out hardware pitch bend CC11 live dynamics external channel tuning',
    [
      'Connect the receiver and check MIDI outputs in Settings. Choose a channel reserved for this performance.',
      'Enable Play an instrument with your voice in Mic. Open Expression & MIDI output. Choose MIDI out and set Send on to the receiver’s channel.',
      'Choose Centered for steady pitches, Gentle bend for subtle movement or Follow pitch for slides. Match the MIDI bend range on both ends.',
      'Enable Level → CC11 if the receiver uses expression. Use Mute local sound to hear the receiver alone.',
      'Try live first. If you hear doubled notes, check that the receiver is not sending its output back to the input.',
    ],
    ['The MIDI clip keeps notes, timing and velocity. Bends and expression are live controls.'],
  )
  mic(
    'mic-external',
    'Capture a mic alongside a separate MIDI tracker',
    'external note source virtual port controller sustain microphone',
    [
      'Connect the tracker’s MIDI port and make sure CURE8 can also use the microphone.',
      'In Mic choose the audio input. Choose Audio + live MIDI and select the tracker under Note source.',
      'Start recording. Check the mic level and incoming notes independently. Stop and review both tracks.',
      'If the MIDI port drops out, finish the audio take. Reconnect the device or create a new transcription from the WAV in Review take.',
    ],
    ['Use a shared audio device if two programs need to receive the same microphone.'],
  )

  const sketch = section('Voice sketch', 'mic')
  sketch(
    'beatbox',
    'Make a beat with your mouth',
    'beatbox kick snare hi hat drums sounds sensitivity quantize',
    [
      'Set the tempo. Open Mic and choose Voice sketch under What to capture.',
      'Set Performance to Beatbox only and start with Balanced sensitivity. Enable Snap beats if the drum hits should move to the current grid.',
      'Start recording. Try a low “boom” for kick, a sharp “pf” for snare and a short “ts” for hi-hat. Stop after a few bars.',
      'In Review take, compare Original with MIDI parts. Use Edit on a detected drum part to fix misplaced hits.',
      'If breaths became drums, try Fewer hits. For missed taps try More hits. Choose Create parts to make a fresh set.',
    ],
    ['Each detected sound gets its own MIDI track. Mute earlier attempts before listening to a new set.'],
  )
  sketch(
    'hum-and-beat',
    'Separate humming, harmony and mouth percussion',
    'stacked vocals voice sketch stems audio parts layered song',
    [
      'In Mic choose Voice sketch. Use Beatbox + one voice for a single performer or Stacked vocals + beatbox for a layered performance.',
      'Choose Start recording or Import voice. To use a previous mic take instead, open Review take, find Voice sketch and choose Create parts.',
      'Compare Original with Audio parts. Check Pitched voice and Mouth percussion for sounds leaking from one part to another.',
      'Listen to MIDI parts. In a stack the higher notes are treated as melody and lower simultaneous notes as harmony. Check where the voices cross.',
      'Edit the detected parts or use WAV and MID on their rows to keep individual files.',
    ],
    [
      'Check the duration shown before starting. At 44.1 or 48 kHz the limit is five minutes. For longer songs, work in sections.',
      'Detection runs locally. Record separate passes when a quiet melody is buried under the beat.',
    ],
  )
  sketch(
    'layer-vocals',
    'Add a second performance at the same starting point',
    'layer harmony line melody only beats overdub alignment',
    [
      'Open Review take on your first performance. Choose Layer from start and pick Beats, Melody or Harmony.',
      'Check the starting bar shown in Mic. Use Melody only or Harmony line only to capture one sung line at a time.',
      'Wear headphones and record the new line, or use Import voice for a recording with the same starting point.',
      'Play the tracks together. Mute duplicate versions and adjust the timing of individual notes as needed.',
    ],
    [
      'Harmony line only follows the notes you sing. To build chords from one note, try Play an instrument with your voice.',
    ],
  )

  const mix = section('Mixing and effects', 'tabMix')
  mix(
    'track-mix',
    'Balance a few tracks at a time',
    'mix fader solo mute dB gain master levels',
    [
      'Open Mix. Press S on two track headers to solo those tracks together. Check that M is off on both. Mute takes priority.',
      'Play a busy section. Use the vertical sliders to balance the parts. Lower the louder one first. A value of 0 dB keeps its starting gain.',
      'Turn off the S buttons to check the full mix. Use M to take one part out and bring it back.',
      'If everything is too loud, lower Master volume in the upper bar. Widen the window if the control is hidden.',
    ],
    [
      'Each track ranges from −60 to +12 dB. Use M for silence. The master ranges from −60 to +6 dB and also affects exported audio.',
    ],
  )
  mix(
    'track-pan',
    'Move sounds left or right and reset the balance',
    'stereo image pan center track gain drag',
    [
      'In Mix, move the horizontal pan slider on one track. Use headphones to hear its position.',
      'On the track header you can also drag the pan value. Drag the dB value to adjust volume.',
      'Double-click the header pan value to return to center, or its gain value to return to 0 dB.',
      'Check a mono export if some listeners will use a single speaker.',
    ],
  )
  const fx = section('Mixing and effects', 'tabDevice')
  fx(
    'note-envelope',
    'Soften note starts or let notes ring',
    'device attack release milliseconds synth envelope',
    [
      'Choose a track with a built-in pitched instrument. Open Device and loop a phrase containing both short and long notes.',
      'Increase Attack to bring each note in gradually. Lower it for an immediate start. The range is 1 to 500 milliseconds.',
      'Increase Release to let the sound fade after the note ends. Shorten it if consecutive notes blur together. The range is 10 to 2,000 milliseconds.',
    ],
    [
      'Drums use their own envelopes. Unfreeze before changing frozen note envelopes. Use clip fades for recorded audio.',
    ],
  )
  fx(
    'filter',
    'Take the harsh edge off a track',
    'low pass frequency cutoff resonance EQ Hz filter device',
    [
      'Choose a track. In Device, find Low-pass. Start with Cutoff high and Resonance low.',
      'Lower Cutoff until the bright edge softens. Move it back up if voices become hard to understand.',
      'Add a little Resonance to emphasize frequencies near the cutoff. Compare levels and lower the track if it gets too loud.',
    ],
    ['Cutoff spans 80 Hz to 20 kHz. The effect applies across the track.'],
  )
  fx(
    'echo-reverb',
    'Set tempo echoes, room sound and drive',
    'tape delay reverb drive saturation space color feedback repeats',
    [
      'In Device, raise Delay under Tape delay to hear repeats. Their spacing follows the project tempo.',
      'Increase Feedback to hear more repeats or lower it to clear space for the next phrase. Turn Delay down to zero to remove the echo.',
      'Under Space & color, add Reverb for a sense of space. Raise Drive gradually for a rougher sound.',
      'Listen at the end of the song. In Render options, allow extra time for the last echoes to fade.',
    ],
  )
  fx(
    'mix-changes',
    'Change dynamics or effects during a song',
    'automation gain envelope volume fade routing velocity effects changes',
    [
      'For individual MIDI notes, open Clip and adjust their velocity bars. For an audio entrance or exit, adjust the clip fades.',
      'For a section with different effects, split at the section boundaries and put that passage on a separate track of the same kind.',
      'Adjust Device and Mix on that track. Listen across both joins and smooth any sudden level changes with fades on audio.',
    ],
    [
      'Mix and Device controls set track-wide values. Moving a slider during playback does not record an automation lane.',
    ],
  )

  const instruments = section('Instruments', 'atelier')
  instruments(
    'atelier-sounds',
    'Try an Atelier instrument and add a phrase',
    'bank sounds patch audition MIDI instrument extension',
    [
      'Click the ruler where you want music. Open Extensions and choose CURE8 Atelier.',
      'Choose one of the 20 sounds. Under MIDI source, choose Example phrase. Click Audition to hear the sound.',
      'Adjust Tone for color and Width for stereo spread. Audition again.',
      'Click Render to track. The phrase appears as audio with a muted MIDI part beside it. To change the performance, edit the MIDI part and render it again.',
    ],
  )
  instruments(
    'instrument-print',
    'Turn an existing MIDI part into an audio track',
    'Atelier Circuit render quality studio compact PCM mute storage print bounce',
    [
      'Choose a track containing notes. Open Atelier or use Play a recording in Circuit.',
      'Choose the track by name under MIDI source. Check it with Audition.',
      'Under Render quality, use 24-bit PCM · studio for more editing, or 16-bit PCM · compact for approximately one-third less sample data.',
      'Click Render to track. Leave the project unchanged while the sound is prepared. Play the new audio track. The original MIDI track is muted and remains editable.',
    ],
    [
      'Use up to 8,192 notes and three minutes including the 2.5-second tail. For longer parts, divide the notes across shorter tracks.',
      undo,
    ],
  )
  const native = !browser && (mac || windows)
  const circuit = section('Instruments', 'circuit')
  circuit(
    'circuit-sample',
    'Play your own recorded note across a keyboard',
    'Circuit sampler sample instrument recording pitch root drum hit browser',
    [
      'Choose a recording of one clear note or drum hit, with as little silence before it as possible. Use mono or stereo, up to 15 seconds and 10 MiB.',
      'Open CURE8 Circuit, choose a panel and click Play a recording. Click Recording and select your file.',
      'Under Recorded pitch, choose the original note. Middle C is C4, MIDI note 60. This key plays the sound at its original speed.',
      'Choose a MIDI source and click Audition. Higher notes play faster and lower notes play more slowly. Correct the recorded pitch if the whole part sounds out of tune.',
      'Click Render to track and save the project.',
    ],
    [
      native
        ? 'Play a recording uses the file you supply. To render a particular installed instrument, use Review & open instead.'
        : 'This edition uses your own sound for Circuit. To work with a native plug-in sound, render it on a supported desktop and import the WAV here.',
    ],
  )
  if (native) {
    const format = mac
      ? `a native ${arch === 'arm64' ? 'Apple silicon' : 'Intel'} or universal VST3 bundle`
      : 'a VST2 DLL or a 64-bit VST3 plug-in'
    circuit(
      'circuit-find',
      'Find installed instruments for Circuit',
      'plugin discovery scan folders path review trust VST3',
      [
        `Install ${format} from a source you trust. Open Circuit and click Scan defaults.`,
        mac
          ? 'The scan checks the system and user Library/Audio/Plug-Ins/VST3 folders. Use Add folders for a custom location.'
          : 'Click Add folders or drive to include another location. Choosing a drive checks common locations. Select the exact installation folder for custom paths.',
        'Choose a panel marked Found. Check the format and the full file path. A name match alone cannot confirm who made the file.',
        'Use Review & open only for a plug-in you trust. It can run native code with your permissions.',
        'Use Forget folders to clear saved locations without deleting the plug-ins.',
      ],
      ['Circuit remembers up to 16 folders. If an instrument has no matching panel, try Plug-ins.'],
    )
    circuit(
      'circuit-edit',
      'Change a program and render from Circuit',
      'native MIDI source parameters preset knobs controls Edited',
      [
        'Open a matched instrument. Choose MIDI source and select a Program if available. Switching programs resets the panel edits.',
        'Use Find a control or filter by section. Choose List view to work down the parameters. Previous and Next move through additional controls.',
        'Adjust a control. Hold Shift for fine changes. Choose Edited to see your changes and use the reset arrow to clear one, or Reset edits for all.',
        'Click Audition to hear up to four beats. Choose Render to track, or Native editor & render when available for the original plug-in window.',
        'Listen to the printed audio and save it with the project. Save any reusable preset in the plug-in itself.',
      ],
    )
    instruments(
      'native-print',
      'Render a plug-in instrument or effect',
      'plug-ins VST native scan render WAV',
      [
        'For an instrument, choose a MIDI track with notes. For an effect, choose a track with audible material. Open Plug-ins.',
        `Click Scan defaults, Folder or ${mac ? 'Select VST3' : 'Select file'} to locate ${format}. Check its path and open only a trusted file.`,
        'Choose MIDI source for an instrument or Effect source for an effect. Check Render range and pick the entire track or one clip. If a Circuit panel opens, choose its MIDI source there.',
        'Choose the Program and adjust Parameters if provided.',
        'Click Render to track. Wait before changing projects. Listen to the resulting stereo audio, then save the project.',
        'A single clip prints at its original position. Mute the overlapping source to hear just the new sound. To revise it, mute the old print and render again.',
      ],
      [
        'The plug-in processes the track offline. Keep the printed WAV when sharing with someone who lacks the plug-in.',
      ],
      'plugins',
    )
    if (windows)
      instruments(
        'proteus-vx',
        'Render an E-MU Proteus VX preset on Windows',
        'Composer EXB ZIP bank VX 32-bit VST2 MSB LSB DLL',
        [
          'Install your trusted 32-bit Proteus VX VST2 and its library. Keep the EXB bank with its SamplePool. Open Plug-ins and choose E-MU Proteus VX.',
          'Use Open EXB or ZIP to browse the Composer presets. Search and bookmark a favorite. Install the library before playing from it.',
          'Use Locate DLL to choose ProteusVX.dll. Choose a MIDI source with notes and a channel.',
          'Choose in the VX editor to pick a sound manually, or use Send bank and program and check Bank MSB, Bank LSB and Program for the chosen preset.',
          'Click Open editor. In VX choose File → Open and load the installed EXB. Set the channel to stereo outputs 1–2. Enable Receive Program Changes for bank and program selection.',
          'Audition, then render and check the new stereo track. Reload the bank when a fresh editor opens.',
        ],
        [],
        'proteus',
      )
  }

  if (!browser) {
    const stems = section('Stem separation', 'separate')
    stems(
      'stem-connect',
      'Connect the local Stems & MIDI service',
      'pipeline setup Python FFmpeg worker token local port CUDA',
      [
        'Open Stems & MIDI and click Setup guide. This optional service runs separately from the studio and needs extra storage for packages and models.',
        ...(windows
          ? [
              'For the CPU setup, reserve 12 GB and install Python 3.12 x64. Open a terminal in the setup folder and run py -3.12 windows.py setup',
              'After setup, run py -3.12 windows.py serve and leave the terminal open. For NVIDIA CUDA 12.8, reserve 25 GB and append --cuda to both commands.',
            ]
          : [
              'Use the pipeline setup instructions for the service and workers supported on this machine. Start the local service and keep it running. The Windows quick setup is specific to Windows.',
            ]),
        'Set the local port to the one shown by the service. Paste its private session token next to 127.0.0.1 and click Connect.',
        'Check that FFmpeg and the separator worker are ready. Allow time and internet access on first use to fetch any missing model files.',
      ],
      ['Keep the token private. Disconnect when you finish and stop the service in its terminal.'],
    )
    stems(
      'stem-split',
      'Separate a mix into vocals, drums, bass and instruments',
      'source masks BS-RoFormer-SW Demucs backing lead dry null residual LUFS',
      [
        'Set the project BPM first. Open Stems & MIDI and connect the service. Start with the six parts for vocals, drums, bass, guitar, piano and other sounds.',
        'For a second estimate of drums and bass, enable Blend drums and bass with Demucs and choose its share, 25%, 50% or 75%.',
        'For extra vocal tracks, enable Add lead, backing and dry lead vocals. Click Choose source audio and pick a file. Use Cancel job to stop processing.',
        'When ready, read any warnings. Click + Add track for each result you want at bar 1. Mute the combined vocal when listening to the separate voices.',
        'Choose Save all & manifest to keep the files and processing details before starting a New job.',
      ],
      [
        'The null residual measures what remains after subtracting the six primary parts from the original. A more negative dBFS number means less leftover signal. Listen to each track for leakage.',
      ],
    )
    stems(
      'stem-midi',
      'Recover MIDI parts from a full mix',
      'Basic Pitch MuScriptor SAM-Audio polyphonic transcription pitch bends',
      [
        'In Stems & MIDI enable Reconstruct MIDI. Basic Pitch estimates bass, piano and guitar. Enable the vocal split for dry lead transcription.',
        'For drum notes or polyphonic piano and guitar, use MuScriptor only with the required worker and access. Check the research option only for eligible noncommercial work.',
        'Choose source audio and wait for processing. Add a Direct MIDI file for one part or the Timeline file for the combined result. Keep overlapping copies muted.',
        'Use Save all & manifest to retain exported pitch bends. The editor imports note timing and velocity.',
      ],
    )
    stems(
      'stem-clarify',
      'Isolate overlapping sounds for MIDI analysis',
      'SAM Audio temporary guides prompts threshold candidates spans',
      [
        'Check that the worker has approved model access. In Reconstruct MIDI, confirm eligible noncommercial use and choose Clarify overlapping instruments with SAM-Audio.',
        'Choose the Source that contains the sound. Enter short lowercase names separated by commas, such as “synth lead, brass”. For a synth lead triggered by the energy of other, leave the list empty and set Threshold in dBFS.',
        'Optionally enter ranges in seconds, such as “0.5-4, 7-9.2”. List single-note instruments under monophonic overrides using the same names. Use MuScriptor for chords.',
        'Start with one candidate. Two or four let the worker compare more estimates. Choose source audio and wait for the files marked SAM → MIDI.',
      ],
      [
        'The guide audio is temporary and used only to estimate notes. The saved audio stems come from the separate masking process.',
      ],
    )
  }

  const vis = section('Music visuals', 'tabVisuals')
  vis(
    'visual-create',
    'Build a moving scene and save it with a song',
    'visualizer 3D world flight seed colors generate',
    [
      'Open Visuals. Start playback, choose Scene and select Full mix. Open Controls.',
      'Try Silk ribbons, Orbit, Spectrum or 3D world flight. Click a palette to change colors.',
      'Generate tries a different look. For another version of the current scene, click the crossed arrows beside Seed. Enter a number from 1 to 99999 to repeat a variation.',
      'Drag across the scene to steer it. Double-click to center it. Adjust Speed, Glow and Detail. Lower Detail for smoother playback on a busy machine.',
      'Use the undo arrow for the previous change, or Reset this look to start again. Click Keep in project and then save the .cure8 project.',
    ],
  )
  vis(
    'visual-motion',
    'Make the image react to a beat',
    'motion visual automation bars cycle sensitivity smoothing hold',
    [
      'In Visuals, choose a track with a strong beat, then switch Full mix to Selected track. Check its mute and solo state.',
      'Open Controls. Turn on Animate movement. Choose Beat pulse, Breathe or Orbit center. Try a cycle of 1, 2, 4, 8 or 16 bars.',
      'Raise Sensitivity for a quieter track. Increase Smoothing if changes look too abrupt.',
      'Choose Manual to steer without a repeating pattern. Click Hold to freeze the picture while the song plays, then Resume.',
    ],
  )
  vis(
    'visual-fifths',
    'Watch pitches light up around the circle of fifths',
    'live wheel chords color pin harmonic notes audio spectrum',
    [
      'Open Visuals and choose Fifths for the wheel alone or Both to see the scene beside it.',
      'Select a pitched MIDI track, choose Selected track and press Play. Follow the highlighted pitches and compare them with the chord you played.',
      'Click a note to pin it. With the wheel focused, use Left and Right to move the pin. In Both, hold Shift while using the arrows to move through the wheel.',
      'Switch to Full mix to hear and see how the other parts fit.',
    ],
    [
      'MIDI gives the note pitches directly. Recorded audio uses a pitch estimate. Dense chords, overtones and percussion can light up unexpected notes.',
    ],
  )
  vis(
    'visual-capture',
    'Save a still, a soundtrack or a music video',
    'Cinema F10 WebM PNG video record stereo WAV fullscreen',
    [
      'Open Visuals and choose the layout. Click the camera for a PNG of the stage, or Audio for a stereo WAV of the arrangement.',
      'For video, check the mix first. Selected track changes which part drives the picture. The video records the master sound, so solo a track to hear it alone.',
      'In Controls choose Compact video for up to four minutes or clear it for up to one minute at higher quality. A size limit can stop recording earlier.',
      'Start playback, then click Video. Keep the view open and stop the capture before changing tracks or stopping playback. Save the WebM when prompted.',
      browser
        ? 'Use Cinema to fill the window. Move the pointer to reveal its controls. Use Exit to leave. Your browser may reserve function keys or lack a recording format.'
        : 'Use F10 to open Visuals. Choose Cinema or press Shift+F10 to fill the window. Move the pointer to reveal controls. In Cinema use V for video, N for a new seed and Esc to exit.',
    ],
  )

  const output = section('Export and delivery', 'renderOptions')
  const download = browser
    ? 'Check your browser downloads for the file.'
    : 'Choose a folder and save the file.'
  output(
    'audio-converter',
    'Convert files or a folder without opening a project',
    'audio converter batch drag drop ZIP MP3 AAC FLAC WAV AIFF Ogg Vorbis Opus bitrate',
    [
      'Open File → Audio converter. You can also find it under Export. Your original files and tracks stay as they are.',
      'Drop audio files or a folder onto the converter. You can also choose Add files or Add folder. Remove anything you want to skip.',
      'Choose a format for the whole list. Use Stereo to keep left and right separate or Mono to combine them. Select the sample rate and quality. Keep the level unchanged to preserve the balance between files.',
      browser
        ? 'Click Convert. One file downloads directly. A batch downloads as one ZIP of up to 256 MiB. Extract it to use the files. Split larger batches into smaller groups.'
        : 'Click Convert. Choose where to save one file or pick an output folder for a batch. Duplicate names in a batch get numbers.',
      'Follow the progress beside each name. Use Stop to interrupt the batch. Read the message beside a failed file, check the original and use Retry to try again.',
    ],
    [
      'Add up to 500 files at a time. Each input can be up to 512 MiB and 30 minutes. Long files at high sample rates may need more memory. Try a lower rate or a shorter file.',
      'Input support depends on your device and the codec inside each file. Converting a compressed recording to WAV cannot recover sound already lost.',
    ],
  )
  output(
    'audio-formats',
    'Export a song or one track in another format',
    'render mix stems MP3 FLAC AIFF Ogg Opus Vorbis AAC ADTS WAV compression bitrate',
    [
      'Click a track header if you want one track. Open Export → Render options. Set Source to Full mix or Selected track. Check the name.',
      'Use WAV or AIFF for editing. FLAC keeps the same integer samples in less space. Higher FLAC compression spends more time reducing file size without changing audio quality.',
      'For a smaller listening copy choose MP3, AAC, Ogg Vorbis or Opus. Higher bitrates usually keep more detail and use more space. AAC saves as an .aac stream. Opus uses 48 kHz.',
      'Set the output level and channels. Allow enough Tail for echoes to fade out. Check the estimate and click Export beside the format name.',
      download,
      'Listen to both ends of the file. Use Restore defaults to return to the standard WAV settings.',
    ],
    ['Use WAV, AIFF or FLAC to line up tracks in another project. Lossy formats can add a short delay or padding.'],
  )
  output(
    'wav-mix',
    'Save the finished song as a WAV',
    'export full mix bounce stereo quick master',
    [
      'Save the project first so you can edit it later. Listen through the loudest passage. Check mute, solo and the master level.',
      'Use Export and choose Stereo mix · WAV for a quick render. To choose the format, open Render options and set Source to Full mix.',
      'Choose Stereo for left and right channels or Mono to combine them. Choose enough Tail for the last notes and echoes to finish.',
      `Check the estimated size and click Export WAV in Render options. ${download}`,
      'Listen to the saved beginning and ending. If the last echo cuts off, render again with a longer Tail.',
    ],
    ['Rendering stops playback. If a recording is missing, relink it before exporting.'],
  )
  output(
    'wav-format',
    'Choose sample rate, bit depth and dither',
    '16 24 PCM 32 float 44100 48000 96 kHz TPDF quality WAV',
    [
      'In Export → Render options, match Sample rate to the destination. Try 44.1 kHz for music or 48 kHz for video. Use 88.2 or 96 kHz when requested and check the larger file size.',
      'Choose 16-bit PCM for a smaller compatible file, 24-bit PCM for further mixing, or 32-bit float when the next editor supports it.',
      'For a final conversion to integer PCM, choose Triangular (TPDF) to add a tiny amount of noise that smooths very quiet fades. Leave Dither off for float or when a later step will add it.',
      'Set Output level to Keep mix level to retain your mix, or normalize the highest peak to −1 or −3 dBFS. This adjusts the overall gain. It cannot repair distortion already in a recording.',
      'Choose Tail from no extra time, 1, 2.5, 5 or 10 seconds. Restore defaults returns to 44.1 kHz, 16-bit stereo with 2.5 seconds of tail, no dither and the mix level unchanged.',
    ],
  )
  output(
    'wav-track',
    'Send separate audio tracks that line up',
    'individual stems export multitrack solo selected track',
    [
      'Click the first track header. Choose Export → Selected track · WAV or choose that track under Source in Render options.',
      'Check the track name. This render includes the chosen track even when muted. Use Keep mix level to preserve relative levels across separate exports.',
      'Use the same sample rate, bit depth and tail for each file. Give each file a distinct track name.',
      'Repeat for the remaining tracks. In the receiving project, place every WAV at bar 1. Keep any leading silence.',
    ],
  )
  output(
    'export-midi',
    'Share editable notes with another music program',
    'MIDI all note tracks export MID file',
    [
      'Save the .cure8 project. If the melody is recorded audio, convert it to notes first and check the result.',
      `Open Export and choose MIDI · All note tracks. ${download}`,
      'Import the file into the other program. Choose instruments there. Send a WAV alongside it if the recipient needs to hear the exact mix.',
    ],
    [
      'Audio clips are excluded from the MIDI file. For an individual take, use MID beside that version in Review take.',
    ],
    null,
  )

  return list
}
