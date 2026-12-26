# Tapnote 2.0.1 validation

## Completed

- Node test runner, 33 tests. Piano roll editing events and keyboard navigation ran with a simulated DOM and audio graph. Musical operations, project validation, file codecs, monophonic synthetic signals, AI proposal filtering and partial acceptance ran against the implementation. The four-bar continuation test covers the Chinese prompt, returning from settings, a certificate error and retry into preview.
- Python unittest, 11 tests. Request formatting and response extraction for six provider configurations, rejected routes, a handler round trip with a mock upstream, trust selection, local input errors, transport failures, provider status codes and redaction, invalid responses and asset bundling.
- The macOS Python 3.14 interpreter had zero loaded roots before fallback and 128 afterward. An in-memory TLS test with a disposable test certificate completed with the configured test root and rejected both unknown trust and a wrong hostname. The test did not use a customer key or open a network port.
- The legacy smoke test still passes from the legacy directory.
- Rendered the actual score canvas at 1020 × 472 and 590 × 294 using a native Canvas implementation and inspected note placement. These are component renders, not browser screenshots.
- Independently decoded all 58 MP3 samples and checked peak levels and spectral alignment against the mapped pitch. Read a writer-produced stereo WAV and a ZIP with a Chinese filename using Python standard-library readers.
- Loaded an 8,192-note MIDI round trip and checked the simulated transport position after a one-hour clock advance. This is a clock test, not a one-hour audio recording.

## Still requires an unrestricted device

The development sandbox prevented launching a browser and binding to localhost. The built-in browser declined the local file URL. Real-device audio latency, browser layout and pointer capture, microphone permission and singing quality, persistence after reload, actual downloads and a live provider session have not been verified. No paid API requests were made.

## Browser acceptance checklist

1. Open the release file. Start playback, then create a blank song. Record seven short and long taps. End with Enter and use F, arrows, Shift+Enter and Undo.
2. Test the loop ruler, both resize handles, multi-select, track changes, controls and the mixer while playing. Check at laptop and narrow widths.
3. Record a short clear sung phrase. Confirm the recording indicator disappears at stop. Check that generated notes remain editable.
4. Save and reopen a JSON project, reload to verify auto-save, then inspect a MIDI file and the individual WAV stems in an external player.
5. Launch the optional local server. With a configured provider, preview two options, reject one, accept part of another, undo and verify unchanged source notes. Simulate an invalid response.
