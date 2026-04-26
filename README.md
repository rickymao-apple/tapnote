# 🎵 AI Music Editor

> A zero-dependency, browser-native music creation tool. Tap a rhythm → AI auto-arranges full instrumentation → export professional MIDI.

[![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/HTML)
[![Web Audio API](https://img.shields.io/badge/Web%20Audio%20API-Canvas%20%2B%20MIDI-00BFFF?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-brightgreen?style=flat-square)]()
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](LICENSE)
[![Helped by AI](https://img.shields.io/badge/Helped%20by-AI-blueviolet?style=flat-square)](https://github.com/rickymao-apple)

**[🎮 Live Demo →](https://rickymao-apple.github.io/ai-music-editor/)**

---

## ✨ What is this?

Most music tools require you to already *know* music. This one doesn't.

Two steps:

```
Step 1: Hold Spacebar  →  tap out a rhythm (like tapping on a table)
Step 2: Click AI       →  full arrangement appears automatically
```

No DAW. No plugins. No music theory required. Open the HTML file in any browser.

---

## 🚀 Features

### 🎹 Step 1 — Rhythm Recording
- Press **Hold Space** to record notes; release to end each note
- Real-time Canvas timeline preview
- Simple, visual, instant

### 🤖 Step 2 — AI Arrangement Engine

The AI analyzes your rhythm and generates up to **5 accompaniment tracks** automatically:

| Track | Instrument | Algorithm |
|-------|-----------|-----------|
| 🎸 Bass Line | Bass (saw + square synth) | 5 patterns: fourOnFloor, walking, syncopated, bassDrop… |
| 🎹 Chord Pads | Pad (3 detuned sines) | I–VI–IV–ii progression, 1 chord per 2 bars |
| 🎵 Arpeggios | E-Piano | 8th-note chord tones cycling |
| 🥁 Drum Groove | Marimba | 5 patterns: pop, rock, disco, ballad, electronic |
| 🎻 Counter-Melody | Violin | Fills melodic gaps one octave higher |

AI also detects:
- **Key** (major / minor, most common pitch class)
- **BPM** (median inter-note gap → nearest 4)
- **Mood** (lyrical / energetic / melancholic / powerful)
- **Genre tags** (pop / electronic / dance / ballad…)

### 🎛 Piano Roll Editor
- C3–B5 range, 36 notes (white + black keys)
- **Drag** notes to change pitch and timing
- **Arrow keys**: ↑↓ pitch, ←→ nudge time, Del to delete
- Click any piano key to preview the sound

### 🎚 Multi-Track System
- Per-track **Mute / Solo / Volume** controls
- Color-coded Canvas mini-preview per track
- Mix and match before export

### 12 Synthesized Instruments

All sounds are synthesized **algorithmically** via Web Audio API — no audio files required.

| Instrument | Synthesis Technique |
|-----------|-------------------|
| Piano | Triangle + sine overtones, ADSR envelope |
| E-Piano | Clean sine, fast decay |
| Guitar | Karplus-Strong (noise buffer + lowpass feedback) |
| Bass | Saw + square, lowpass sweep |
| Flute | Sine + 5.5 Hz vibrato |
| Violin | Dual saw + vibrato + bandpass filter |
| Trumpet | Saw + square + highpass |
| Organ | 6-harmonic additive (1× to 8×) |
| Marimba | 3-partial inharmonic (1× / 4× / 10×) |
| Bells | 4 inharmonic partials, long release |
| Pad | 3 detuned sines, slow attack |
| Lead | Dual detuned saws + filter sweep |

### ⬇ MIDI Export
- Hand-crafted binary MIDI (Format 0, single track)
- Includes **Program Change** events per track (GM standard mapping)
- **Set Tempo** meta-event
- Import directly into **FL Studio / GarageBand / Logic / Reaper**

---

## 🔧 Usage

**Option A — Open directly**

```bash
open rhythm-editor.html
# or just double-click it
```

**Option B — Serve locally**

```bash
python -m http.server 8000
# then open http://localhost:8000/rhythm-editor.html
```

No build step. No `npm install`. Zero dependencies.

---

## 🏗 Architecture

Everything lives in a single 1,126-line HTML file:

```
rhythm-editor.html
├── <style>           CSS (dark theme, piano keys, note blocks, tracks)
├── <html>            UI structure (Step 1 panel + Step 2 panel)
└── <script>
    ├── Music Theory  NOTE_NAMES, SCALES, MAJOR/MINOR_CHORDS,
    │                 BASS_PATTERNS, DRUM_PATTERNS
    ├── Instruments   12 Web Audio API synth definitions
    ├── Recording     Space-key timing capture
    ├── AI Engine     analyzeMelody(), generateBass/Chords/Drums/…()
    ├── Multi-Track   tracks{}, mute/solo/volume
    ├── Playback      Web Audio API scheduling, playhead animation
    ├── Piano Roll    Canvas grid, DOM note blocks, drag + keyboard
    └── MIDI Export   Hand-written binary MIDI encoder
```

---

## 📸 Screenshot

> A dark-themed two-panel interface: left shows rhythm recording with a real-time waveform timeline; right shows the AI-generated multi-track piano roll with colored note blocks.

---

## 🛣 Roadmap

- [ ] Audio export (WAV/MP3) via `OfflineAudioContext`
- [ ] More chord progressions and scales
- [ ] Note length snapping (1/4, 1/8, 1/16)
- [ ] Mobile touch support
- [ ] Share via URL (serialize notes to base64)

---

## 📄 License

MIT © [rickymao-apple](https://github.com/rickymao-apple)

---

*Helped by AI — no music theory required to make music 🎶*
