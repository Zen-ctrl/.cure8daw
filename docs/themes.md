# Theme Studio

Press **Ctrl+Shift+T** or click the palette beside **Find anything**. You can also search for “wallpaper” or open **Settings → Theme studio**. Full and Lite both include these controls. They work offline.

## Try a look

Choose **Colors → Preset** or open **Library** and click a card. The full studio previews the change while your song continues. **Colors → Layout** changes the placement of controls separately from the palette. A new installation still uses **Studio**, and saved themes without a layout continue to use it. You can move the editor to the opposite side using the panel icon beside Undo and Redo. **Apply** remembers the current appearance for the next launch. **Cancel** or **Esc** restores the previous appearance. **Default → Apply** restores Studio.

| Theme | Appearance |
| --- | --- |
| Studio | The original charcoal and pale green palette |
| Nocturne | Midnight blue with cool blue waveform and note colors |
| Ember | Espresso, amber and warm paper text |
| Porcelain | Warm light surfaces and rust accents |
| Afterglow | Animated violet and coral light with a 36-frame GIF |
| Bathymetry | Teal contour lines on deep ocean blue |
| Ultraviolet | Lilac accents, blue meters and a lime playhead |
| Glacier | Cool light surfaces with blue controls |

## Six new looks

| Preset | Layout | What changes |
| --- | --- | --- |
| [Marigold](Marigold.png) | Sleeve | A right-hand turntable with a spinning label, a floral border and a warm chord panel |
| [Index](Index.png) | Index | A silhouette grid in the left dock, track portraits and a compact row of suggestions |
| [Foundry](Foundry.png) | Foundry | The editor sits above the timeline. Drag the horizontal divider to change their heights |
| [Relay FM](Relay-FM.png) | Broadcast | Right-hand master display with a spectrum, clock and orange numbered controls |
| [Signal Garden](Signal-Garden.png) | Studio | Teal notes on a dark green background with a turntable motif |
| [Press Check](Press-Check.png) | Studio | Warm paper, dark notes and a vermilion playhead |

![Marigold playing the demo](Marigold.png)

**Studio** uses the original left dock with the arrangement above the editor. **Broadcast** and **Sleeve** put the co-producer on the right while arranging. Opening the web browser returns the co-producer to the left to leave space for the browser. The master displays read the existing audio meter. Click the disc to play or pause. No audio is transmitted. Index and Sleeve include fixed decorative colors.

The references came from the user's copy of *Taschen’s 1000 Favourite Websites*. Marigold draws on the record artwork on PDF page 565. Index uses the portrait grid on page 437. Foundry pairs the blue sky on that page with the industrial architecture on page 250. Relay FM uses the radio console across pages 578–579. Signal Garden and Press Check draw from pages 249 and 157. The graphics are original. No page scans or copied website assets ship with the application.

## Design your own

1. Open **Colors → One color** and pick a named field. Drag inside the wheel to change hue and saturation, adjust brightness, or enter a hex code or RGB values. Try `#79D6FF` for the playhead. Choose **Track color** on MIDI notes or waveforms to follow the project again.
2. Click the lock beside a field to keep it during whole-palette edits. **All colors** lets you pick a single accent to generate coordinated surfaces and text. **Use light** and **Use dark** change the tone. **Randomize** affects the selected field or the whole unlocked palette, according to the active mode. Locks last for the current editing session.
3. Scroll down to **Corner radius** for square or rounded controls. The editor itself keeps a high-contrast palette so you can always get back to a readable theme.
4. Pick **Wallpaper** to browse for a PNG, JPEG, WebP or GIF. You can also drop the image into the editor or onto the DAW window. Use the whole studio, timeline, co-producer or editor as the backdrop. Set image size, position, visibility and blur. **Use a still frame** pauses animated wallpapers while preserving the animated source. To reduce drawing work on a busy project, try a smaller GIF with less blur or enable the still frame.
5. Enter a name and click **Save** to add a reusable copy to **My themes**. Saving under an existing name asks before replacing it. The arrows undo and redo theme changes separately from your musical edits. **Apply** keeps the new appearance across all project tabs. Cancel leaves already saved library copies intact.

## Share and import

Choose **Library → Export theme** to save a portable `.cure8theme` file. The file contains the original image bytes, even if you turned on **Use a still frame**. Check that you want to share the image and any embedded metadata. No files are uploaded by Theme Studio.

Extract the starter ZIP before using its files. Drop one `.cure8theme` into cure8daw or use **Library → Import file** for a theme or its JSON equivalent. Preview it and choose **Apply** or **Save**. You can remove a saved copy from My themes with the trash button. The active appearance remains until you apply a different one.

## Limits and file format

One image may be up to 8 MiB, 8192 pixels per side and 24 megapixels. The theme file limit is 12 MiB. Each profile stores up to 256 named themes within 40 MiB. Export older themes first to free library space. The project file stores its own track colors. Appearance settings belong to the local profile and do not alter project audio, MIDI, exported mixes or other musicians' workspaces.

Theme files are UTF-8 JSON with named colors, optional corner radius and optional background settings. Missing fields inherit Studio. The file contains no active stylesheet or script. For example, save the following as `Coral.cure8theme`.

```json
{
  "format": "cure8theme",
  "version": 1,
  "name": "Coral",
  "colors": {
    "green": "#ff9981",
    "meter": "#6adab8",
    "playhead": "#ffd995",
    "notes": "auto",
    "wave": "auto"
  },
  "radius": 9
}
```

The `green` key is the accent, and `red` is the recording color. Colors in exported JSON use six-digit hex values. Only `notes` and `wave` also accept `auto`. Images are embedded as base64 data URLs. Remote URLs, SVG and arbitrary CSS are unsupported. The panel does not restyle third-party websites, Windows dialogs, instrument plug-in windows or printed sheet music.
