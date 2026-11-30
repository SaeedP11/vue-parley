# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- **Chat Events**: Support self-departure notification ("You left the chat") and 8-hour membership expiration event notices with localized English and Persian strings.
- **Conversation List**: Enforce mandatory filter selection with active conversation filter enabled by default.

### Performance

- **Video Player**: Optimize video player responsiveness and eliminate buffering lag during media playback with throttled range updates and cached timeline slider geometry.

## [5.7.5] - 2026-11-23

### Fixed

- Video Player:
  - Fix video seeking lockup caused by failing CORS byte-range probe.
  - Fix album keyboard navigation conflict between media items and video seek keys.
  - Improve mobile UX: tap-to-reveal controls without pausing, prominent center play button, accessible fullscreen and volume controls.
  - Add missing Persian and English i18n translations for player actions.
  - Catch unhandled promise rejections on bubble video note play.

## [5.7.4] - 2026-11-23

### Added

- Chat / Media:
  - Use and show final video and compressed size for compressed videos.

## [5.7.3] - 2026-11-22

### Added

- Chat / Media:
  - Add and show sent file sizes on video and document messages.
  - Use post-compression size for compressed videos and files in real-time.
  - Allow user to cancel sending a video or document.
- Whiteboard:
  - Drag, move and resize whiteboard dialog in desktop mode with bounds clamping, smooth cursor indicators, and visual corner grip.

### Fixed

- Media / Compression:
  - Optimize video compression performance and device compatibility:
    - Prefer hardware-accelerated encoding (`prefer-hardware`) with seamless fallback to software encoding for 10x-30x faster processing.
    - Standardize video codec negotiation to AVC (H.264) for MP4 output to ensure 100% universal playback across all mobile and desktop browsers.
    - Fix mobile camera recording failures caused by discarding auxiliary tracks (timecode, motion photo metadata) on iOS and Android devices.
    - Improve audio transcode negotiation (AAC / Opus) for non-AAC source tracks.
    - Speed up probe packet stats with a 500ms timeout race.

## [5.7.2] - 2026-11-22

### Added

- Whiteboard:
  - Auto-share whiteboard stream on open and stop on close.
  - Only start whiteboard streaming when in dialog or window.

### Changed

- Chat:
  - Simplify video compression to Do Compress toggle switch.

## [5.7.0] - 2026-11-21

### Added

- Call:
  - Dedicate distinct medias for each channel member (whiteboard, screen, camera).
  - Disable camera and mic button actions when devices are unavailable.
- Whiteboard:
  - Reorganize tools into a floating bottom toolbar for responsive viewports.
  - Add tooltips to whiteboard buttons and controls.
  - Improve responsive UI/UX with fit-to-content, contextual HUD, declutter mode, and haptics.

## [5.6.5] - 2026-11-18

### Changed

- Optimize call media streaming bandwidth, framerate, and codecs:
  - Stop transmitting black video frames over RTP when camera is disabled (`encoding.active = false`).
  - Cap whiteboard canvas stream to 10 fps and 500 kbps (`maintain-resolution`).
  - Throttle camera stream to 5 fps, 200 kbps, and 2x downscaling when the tab is in the background.
  - Inject Opus DTX, 24 kbps average bitrate ceiling, and mono VBR parameters into SDP.
  - Constrain chat video message recordings to 800 kbps and audio to 32 kbps (~70–80% smaller files).

## [5.6.4] - 2026-11-18

### Added

- Whiteboard shows your own camera in a corner of the board while the members list is hidden or on mobile.
- Continuous desktop mouse cursor during whiteboard drawing with tool-specific cursors (pen, brush, highlighter, eraser, laser, sticky note).
- Remove fake DOM brush indicator to prevent pointer lag and browser layout reflow during canvas drawing.

## [5.6.3] - 2026-11-18

### Added

- Call video animates a 90° turn when the sender rotates their device, so the viewer sees the rotation happen.

## [5.6.2] - 2026-11-18

### Added

- Call stage shows a short notice when the main video turns landscape or portrait (the sender rotated their device), and emits `orientation` from `CallStage`.

## [5.6.0] - 2026-11-17

### Changed

- Optimize call media streaming bandwidth, framerate, and codecs:
  - Enable Opus DTX (`usedtx=1`) and single-channel mono audio capture.
  - Prioritize AV1 and VP9 video codecs via transceiver preferences.
  - Enforce default capture ceilings on camera and screen sharing.
  - Cap framerate in RTP sender encoding parameters (camera & screen).
  - Throttle outgoing camera framerate during background tab visibility.

## [5.5.33] - 2026-11-16

### Added

- Responsive mobile bottom dock for the whiteboard with quick-access tools.
- Multi-touch pinch-to-zoom and two-finger pan gestures for mobile whiteboard.
- Adaptive drawers and bottom sheets for whiteboard controls on mobile screens.

## [5.5.32] - 2026-11-16

### Added

- Interactive whiteboard with live canvas streaming and multi-layer drawing.
- Two-way `streamActive` sync and modernized share to call button.

## [5.5.31] - 2026-11-16

### Changed

- The stage has no pin button any more: whoever (or whichever screen) is in the main view stays there until someone else is picked, and the minimized card shows the same, both ways. A share that starts takes the main view only if the user hasn't picked one.

### Fixed

- Two people sharing their screens at once: each screen now gets its own tile, one of them in the main view. Before, each presenter saw only their own screen and the others saw only one of the two.

## [5.5.30] - 2026-11-15

### Changed

- Call video supports pinch zoom and dragging, with a reset control and a gesture hint on mobile. Zoom step buttons are hidden on mobile.

## [5.5.29] - 2026-11-15

### Added

- Call stage video zoom controls and pinch-to-zoom, plus participant pinning that carries over to the minimized call on desktop and mobile.

### Fixed

- Demo call styles refreshing after the package is rebuilt.

## [5.5.25] - 2026-11-11

### Changed

- The stage (`CallStage`, and `CallStageMini` when minimized) is now the only call UI, also without a `stage` prop and in the chat page's own call. The old grid view and its draggable picture-in-picture window are removed (`CallTile`, `useCallLayout`, `useSpeaking`, `useTileZoom`), along with what only they had: pinning, pausing a tile, the desktop camera picker, the flashlight menu and the speaking highlight.
- The others' sound now plays from hidden elements of its own (`call-sound`), not from the old view kept mounted under the stage.

### Added

- Stage: "Waiting for others to join…" / "Everyone else left" when alone, join and leave notices (read out to screen readers), and "Can't connect to …" with **Try again** for a participant whose connection can't be rebuilt, in place of an endless "Reconnecting".
- `Ctrl`/`⌘`+`D` and `+E` still toggle the microphone and camera.

### Known issues

- The e2e specs written for the old view (`call.spec.ts`, `group-call.spec.ts`, `call-flip.spec.ts`, `interop.spec.ts`) still use its test ids and need rewriting for the stage.

## [5.5.24] - 2026-11-11

### Changed

- Demo playground updated for the current features: a top bar to switch language (fa/en, RTL/LTR) and dark mode and to open a second user's tab for calls, screen share turned on, and examples of the host extension points (`header-actions`, `headerOptions`, `messageOptions`, `above-input`). The demo's type build works again (`~/` alias).

## [5.5.23] - 2026-11-11

### Fixed

- The share-screen button is hidden when the browser can't share the screen (phones: iOS browsers and Android Chrome have no `getDisplayMedia`), instead of showing a button that only reports an error.

## [5.5.22] - 2026-11-11

### Fixed

- A shared screen no longer turns black when it moves between the main view and the participant strip: each stream keeps one `<video>` that moves with it, so an idle screen, which sends no new frames, still shows its picture.

## [5.5.21] - 2026-11-11

### Added

- E2E coverage for switching the main call view between participants and a shared screen.

## [5.5.20] - 2026-11-10

### Added

- Media viewer: zoom in/out buttons (and `+`/`-` keys) for photos, and a tap or click beside the photo closes it.
- The viewer steps through every photo and video loaded in the conversation, not only the opened message's album; the top bar shows each item's own sender and date.

### Fixed

- A photo smaller than the screen opened at its own pixel size in the viewer, smaller than its chat bubble; it is now scaled up to fit.
- The viewer is teleported to `<body>`, so it now carries the chat's direction itself (RTL arrows and header).

## [5.5.19] - 2026-11-10

### Added

- The minimized call window lists the participants; picking one switches whose video it shows, and the pick survives maximize/minimize.

## [5.5.18] - 2026-11-10

### Changed

- On phones the call bar keeps only microphone, camera and end call; flip camera, screen share, the host action and host controls open from a new "More" button.

## [5.5.17] - 2026-11-10

### Fixed

- Every call participant gets the share-screen button when the host enables `screenShare`; a device that can't share says so when tapped instead of hiding the button.
- Someone who joins while a screen share is running now sees it as a screen tile, next to the sharer's camera, instead of in place of the camera.

## [5.5.15] - 2026-11-10

### Added

- Video player displays loading state and download percentage when video chunks or fallback blobs are loading.
- Timeline seekbar renders multi-segment buffered ranges.
- BubbleVideo message bubbles show an unobtrusive buffering spinner during chunk loading.

## [5.5.13] - 2026-11-10

### Fixed

- Call control labels wrap on narrow phones instead of running into the neighbouring control.

## [5.5.12] - 2026-11-10

### Added

- Call tiles zoom with the mouse wheel or a pinch, pan by dragging, and reset with a double click or the reset button.

## [5.5.11] - 2026-11-10

### Fixed

- A touch phone held in landscape keeps the mobile chat layout instead of the cramped desktop split view.

## [5.5.10] - 2026-11-09

### Added

- Calls can share a screen, move the shared screen between the main stage and a tile, and open participant tiles full-screen.
- Conversations are grouped by recent date, and call controls can remain visible but disabled with an availability reason.

### Fixed

- New messages preserve the reader's position while scrolled up and follow messages when already near the newest item.
