# Neon Dash 🎮

A fast-paced, browser-based 2D endless runner built with vanilla HTML5, CSS3, and JavaScript. Dodge neon obstacles, collect glowing coins, and race to beat your best score in a futuristic cyberpunk world.

---

## Features

- **Endless runner** with procedurally generated obstacles and coins
- **Double jump** — press the jump key/button twice in the air
- **Five obstacle types** — spikes, walls, floating barriers, double spikes, and spiky orbs
- **Glowing coin collectibles** with particle effects
- **Gradual difficulty ramp** — speed increases every 50 points
- **Synthesised sound effects** (jump, collect, game over, milestone) via Web Audio API
- **Mute toggle** — press **M** or click the speaker icon
- **Auto-pause** when switching tabs (Page Visibility API)
- **Best score** saved to `localStorage`
- **Mobile responsive** — portrait and landscape, keyboard or tap
- **No external dependencies** — runs from a single folder, no build tools or server required
- **Mission system** — three beginner-friendly missions with coin rewards
- **Unlockable skins** — four distinct player styles to purchase and equip
- **Achievements** — ten milestones tracking lifetime progress
- **Persistent progression** — versioned profile with lifetime stats, spendable coin balance, and safe migration

---

## File Structure

```
NeonDash/
├── index.html   — Semantic HTML, canvas element, overlay screens
├── style.css    — Dark neon aesthetic, responsive layout, UI animations
├── game.js      — Game loop, physics, rendering, input, sound, state machine, progression
└── README.md    — This file
```

---

## How to Run Locally

1. **Download / clone** the three game files into any folder.
2. Open `index.html` **directly** in a modern browser (Chrome, Edge, Firefox, or Safari).
   - Simply double-click `index.html` in Explorer — no server needed.
3. The game loads immediately. Click **START GAME** or press **Space / ↑ / W**.

> **Note:** If your browser blocks `localStorage` when opening a local file (some privacy settings), the progression features will silently disable themselves — core gameplay still works.

---

## Controls

| Action       | Keyboard          | Mouse / Touch       |
|:------------ |:----------------- |:------------------- |
| Start / Jump | `Space` `↑` `W`   | Tap / Click canvas  |
| Double Jump  | Press jump again  | Tap again in the air |
| Pause        | `P` or `Escape`   | Pause button (HUD)  |
| Resume       | `P`, `Escape`, or `Space` | Resume button |
| Mute / Unmute | `M`              | Speaker icon (HUD)  |
| Restart      | `Space` on Game Over | Tap / Click "Play Again" |

---

## Progression Systems

### Missions
Accessible from the start screen via the **MISSIONS** button. Three missions track per-run objectives:
- **Collect 20 coins** in a single run → +50 coins
- **Survive 60 seconds** in a single run → +75 coins
- **Reach 500 score** in a single run → +100 coins

Progress updates in real time during gameplay. Completed missions show a notification and must be claimed manually to receive the reward. Each mission rewards coins only once.

### Skins
Accessible from the start screen via the **SKINS** button. Four visually distinct styles:
- **Neon Runner** (default, free) — classic blue/purple
- **Cyber Punk** (200 coins) — hot pink/magenta
- **Void Walker** (500 coins) — deep purple/violet
- **Gold Standard** (1,000 coins) — shiny gold/amber

Skins are purchased with your **spendable coin balance** (not lifetime earnings). Once unlocked, they can be equipped instantly. The chosen skin affects the player's body gradient, eye glow, trail, and limb colors in-game.

### Achievements
Accessible from the start screen via the **ACHIEVEMENTS** button. Ten milestones:
- **First Steps** — complete your first run
- **Shiny** — collect your first coin
- **Speed Demon** — reach 1,000 score in a run
- **Neon Legend** — reach 5,000 score in a run
- **Coin Collector** — collect 100 lifetime coins
- **Treasure Hunter** — collect 1,000 lifetime coins
- **Fashion Forward** — unlock your first skin
- **Wardrobe Complete** — unlock all skins
- **Marathon Runner** — survive 120 seconds in a run
- **Perfectionist** — collect 10 coins in a single run

Achievements unlock automatically when criteria are met and are saved permanently.

### Currency & Profile
- **Lifetime Coins** — total coins ever collected (never decreases, used for achievements)
- **Coin Balance** — spendable coins for purchasing skins (decreases on purchase)
- **Best Score** — highest score achieved (persisted separately for backward compatibility)
- **Run Statistics** — runs played, total distance, total time tracked automatically

All progression data is stored in a versioned `localStorage` profile (`neonDashProfile`) with safe migration for future updates.

---

## Gameplay Tips

- Timing is everything — learn the obstacle rhythm as speed increases.
- Coins appear between and around obstacles — risk vs reward!
- Use the **double jump** to clear tall stacked obstacles or dodge floaters.
- Floaters dangle a danger line downward — use it as an early warning.
- Orbs are spiky spheres — jump early to clear their spikes.
- Complete missions early for coin boosts to unlock skins faster.
- The game auto-pauses when you switch tabs.

---

## Technical Notes

| Aspect | Detail |
|:-- |:-- |
| Rendering | HTML5 Canvas 2D API with `requestAnimationFrame` |
| Physics | Delta-time integration (gravity 2200 px/s², capped at 100 ms/frame) |
| Sound | Web Audio API — synthesised tones, no files needed |
| Persistence | `localStorage` for profile (versioned, migration-safe) |
| Input | Keyboard (`keydown`/`keyup`), Pointer Events (mouse + touch) |
| State machine | `ready` → `playing` ⇄ `paused` → `gameover` → `playing` |
| Collision | AABB with small inward shrink for fairness |
| Performance | Particle cap (140), star/building count scales with canvas size |

---

## Browser Compatibility

Tested and supported in:
- Chrome 100+
- Firefox 100+
- Edge 100+
- Safari 15+
- Mobile Chrome / Safari (iOS/Android)

---

## License

This project is original work created for personal use and browser-game publishing. All visuals and sounds are procedurally generated — no copyrighted assets are included. You are free to modify and distribute it.
