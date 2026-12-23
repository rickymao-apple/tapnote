# Tapnote

Tap a rhythm, then find the melody by ear. Open **rhythm-editor.html** directly in a modern browser. No build step, account, samples or API keys required.

## Try it

1. Tap Space to start. Hold for longer notes and release for rests. Click the active record button to finish. New takes append to the current track. Disable 1/16 snapping before recording for looser timing.
2. Drag notes vertically to audition pitches, horizontally to move them, or drag the right edge to change length. Click empty space to draw. Arrow keys fine-tune the selected note, Delete removes it. Enter starts and stops playback.
3. Try 载入示例 for a short melody. 生成伴奏 scores major and minor triads against the first track using note duration and downbeat emphasis. 舒缓 adds chords and bass. 律动 adds syncopation and arpeggios. Regenerating replaces accompaniment after confirmation. Undo restores earlier edits.
4. Select a track to edit its notes, synth voice, volume or mute/solo state. MIDI exports audible tracks at 480 ticks per beat. MIDI players use their own instrument sounds.
5. 保存工程 downloads editable JSON. The latest project also autosaves in browser storage when available. Save a copy before switching devices or opening a different file path.

## Limits

- Local, deterministic accompaniment without a model or network calls. One triad per 4/4 bar. It cannot infer the melody you intended from rhythm alone.
- 40–240 BPM, C2–B6, 512 beats, up to 4096 notes per track. Record one key at a time. Use the grid for chords.
- Run `node test.cjs` with Node 18+ for smoke tests using a simulated clock and stubbed audio and DOM. Check real audio, drag interactions, file downloads and touch separately in a browser.

MIT
