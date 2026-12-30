# Recorded Classroom Audio Drop-In (`public/audio/`)

The 3-channel Web Audio mixer (`Room`, `Game Sounds`, `Crowd`) synthesizes every effect procedurally out of the box so there are zero missing assets or broken audio states.

To layer or replace sounds with real classroom recordings, place `.mp3` or `.ogg` clips here using these exact names — the engine automatically probes and loads any file present:

| Channel | Filename | Purpose |
| :--- | :--- | :--- |
| Room | `room-ambience.mp3` | Subtle ceiling fan & faint classroom tone (looped) |
| Game Sounds | `school-bell.mp3` | Match start / match end brass bell |
| Game Sounds | `pen-clack-plastic.mp3` | Crisp plastic pen-to-pen clack |
| Game Sounds | `pen-clack-metal.mp3` | Dense metallic knock (e.g. P-Vector) |
| Game Sounds | `pen-drop-floor.mp3` | Hollow bounce/clatter on classroom floor |
| Game Sounds | `round-win.mp3` | Brief celebratory chime or cheer |
| Game Sounds | `match-cheer.mp3` | Applause / children's cheer at match end |
| Game Sounds | `chalk-write.mp3` | Chalk scribbling sound when scoreboard updates |
| Crowd | `crowd-oooh.mp3` | Spectator murmur / gasp on close edge saves |
| Crowd | `crowd-double-out.mp3` | Reaction on double-out / chaos shots |
