import { createOrchardAudio } from "./audio.js";
import { COLS, ROWS, afterBite, biteCells, computerMove, isOccupied, newBoard, remaining } from "./core.js";

room.solo = true;

const ASSETS = {
  greenApple: "cdn/value.eaf4aa44e8953d09da529a17ca963ec3744e241b77ce95af249b264fd30d24ce.png",
  redApple: "cdn/value.d1586d5b37fa6c5ee84c449c41116c72cc4679c9b6196e95c15231dab7caeb24.png",
  orchardDay: "cdn/value.f52df4903e5c5de88217af1b29ec9c678d71df0f384d5e5661b8d8a7634fcb32.webp",
  orchardNight: "cdn/value.9a9a7349172cce3e237a0b6635a68bbe03aec8130a50adab1898ef956a3788e3.webp",
  fontLilita: "cdn/value.8d6cd0f298738a92ca9bf6e13f54a9191afd06ce04ea00ebbf24499c017191b7.woff2",
  fontOutfit: "cdn/value.92684e4acde79ef07758cd09380b7e01e9824d8b061eddeda046f78c166d7b12.woff2",
};

const bgColor = new Float32Array([0.80, 0.85, 0.62, 1.0]);

export const buffers = {
  bgColor,
};

export const passes = [
  { label: "bg", shader: "drawBg", target: "display" },
];

export const shader = `
var<uniform> bgColor: vec4f;

fn drawBg(p: Pixel) -> vec4f {
  return bgColor;
}
`;

spawn({ camera: 0, at: [1, 0, 0, 0], size: [1, 1, 1] });
const ctrlThing = spawn({ controls: {} });
const sound = createOrchardAudio();

// Game state
let rows = newBoard();
let eatenBy = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
let turn = "human"; // "human" | "computer" | "poison" | "won" | "lost"
let lastBite = null;
let darkMode = false;
let keyCursor = [0, 1];
let keyActive = false;
let hoverCell = null; // [r, c] | null
let pendingTimer = 0;
let pendingAction = null; // "computer" | "finishComputer" | null
let needsSync = true;

// Subtle fruit variation per cell matching arcade.css
function fruitTransform(r, c, isTarget, inPreview) {
  const idx = r * COLS + c + 1;
  let angle = 0;
  let scale = 0.96;
  if (!(r === 0 && c === 0)) {
    if (idx % 3 === 2) { angle = -8; scale = 0.93; }
    else if (idx % 4 === 3) { angle = 7; scale = 1.0; }
    else if (idx % 7 === 4) { angle = 5; scale = 0.92; }
  }
  if (isTarget) return `translateY(-2px) rotate(${angle}deg) scale(1.06)`;
  if (inPreview) return `rotate(${angle}deg) scale(1.02)`;
  return `rotate(${angle}deg) scale(${scale})`;
}

const FONT_DISPLAY = `"${ASSETS.fontLilita}", "Trebuchet MS", sans-serif`;
const FONT_UI = `"${ASSETS.fontOutfit}", sans-serif`;

// Build UI boxes
const signText = spawn({
  text: "Can you beat the computer?",
  style: `font:700 22px ${FONT_DISPLAY}; color:#365646; letter-spacing:0.2px;`,
});
const signBar = spawn({
  style: `display:flex; justify-content:center; align-items:center; gap:12px; width:min(100%, 480px); height:46px; padding:0 16px; border:2px solid #a79a73; border-radius:12px; background:#fff2ce; box-shadow:inset 0 2px 0 #fffcf0, 0 3px 0 #ddc59a, 0 7px 20px rgba(99,88,48,.22);`,
  children: [
    spawn({ text: "•••", style: `font:700 12px sans-serif; color:#a29265; letter-spacing:3px;` }),
    signText,
    spawn({ text: "•••", style: `font:700 12px sans-serif; color:#a29265; letter-spacing:3px;` }),
  ],
});

// 5x6 Board cells
const cellBoxes = [];
const cellArtBoxes = [];
const poisonBadge = spawn({
  text: "×",
  style: `position:absolute; right:4px; bottom:4px; width:19px; height:19px; display:flex; align-items:center; justify-content:center; border:1px solid #ffeabf; border-radius:50%; background:#7c3c36; color:#fff5dd; font:800 14px sans-serif; pointer-events:none;`,
});

const flatCells = [];
for (let r = 0; r < ROWS; r += 1) {
  cellBoxes[r] = [];
  cellArtBoxes[r] = [];
  for (let c = 0; c < COLS; c += 1) {
    const isPoison = r === 0 && c === 0;
    const art = spawn({
      style: `position:absolute; inset:6px; background:url("${isPoison ? ASSETS.redApple : ASSETS.greenApple}") center / contain no-repeat; pointer-events:none; transition:transform 180ms ease, opacity 220ms ease;`,
    });
    const children = isPoison ? [art, poisonBadge] : [art];
    const cell = spawn({
      press: {},
      hover: {},
      style: `position:relative; width:100%; aspect-ratio:1; border-radius:9px; border:2px solid #d1ac79; background:#efd1a2; cursor:pointer; overflow:hidden;`,
      children,
    });
    cellBoxes[r][c] = cell;
    cellArtBoxes[r][c] = art;
    flatCells.push(cell);
  }
}

const boardGrid = spawn({
  style: `display:grid; grid-template-columns:repeat(6, minmax(0, 1fr)); gap:5px; width:100%; padding:12px; border:1px solid #638068; border-radius:14px; background:linear-gradient(150deg, #91aa82, #728d75); box-shadow:0 0 0 2px #688f71, inset 0 3px 9px rgba(61,98,75,.5);`,
  children: flatCells,
});

// Round result ticket overlay (inside console)
const ticketTitle = spawn({
  text: "You win!",
  style: `font:800 28px ${FONT_DISPLAY}; color:#2b5742; text-align:center;`,
});
const ticketDetail = spawn({
  text: "The computer ate the poison apple.",
  style: `font:500 14px ${FONT_UI}; color:#425e50; text-align:center;`,
});
const ticketReplayBtn = spawn({
  press: {},
  text: "Play again ↻",
  style: `font:800 15px ${FONT_UI}; color:#fffdf2; background:#457c5e; border:2px solid #2e5942; border-radius:10px; padding:10px 22px; cursor:pointer; box-shadow:0 3px 0 #2e5942; &:hover { background:#4f8c6b; } &:active { transform:translateY(2px); }`,
});
const resultOverlay = spawn({
  style: `display:none;`,
  children: [
    spawn({
      style: `display:flex; flex-direction:column; align-items:center; gap:8px; padding:20px 26px; background:#fffaf0; border:2px solid #b89f6f; border-radius:14px; box-shadow:0 12px 30px rgba(25,40,30,.45);`,
      children: [
        spawn({ text: "ROUND TICKET", style: `font:800 11px ${FONT_UI}; letter-spacing:2px; color:#8d7850;` }),
        ticketTitle,
        ticketDetail,
        ticketReplayBtn,
      ],
    }),
  ],
});

const consoleFrame = spawn({
  style: `position:relative; width:min(54vw, 560px); padding:14px; border:2px solid #567b64; border-radius:22px; background:linear-gradient(155deg, #d7efbe, #9ac09a 37%, #77a785 75%, #acd1a0); box-shadow:inset 0 3px #f5f7d7, inset 0 -3px #638b70, 0 3px 0 #52775e, 0 8px 0 #405f4b, 0 16px 28px rgba(51,72,53,.32);`,
  children: [boardGrid, resultOverlay],
});

// Right station widgets
const lampYou = spawn({
  text: "You",
  style: `flex:1; text-align:center; padding:5px 8px; border-radius:8px; font:800 12px ${FONT_UI}; background:#5da882; color:#fffdf5;`,
});
const lampCpu = spawn({
  text: "Computer",
  style: `flex:1; text-align:center; padding:5px 8px; border-radius:8px; font:700 12px ${FONT_UI}; background:rgba(40,68,57,.12); color:#4c695d;`,
});
const turnTitle = spawn({
  text: "Your turn",
  style: `font:800 18px ${FONT_DISPLAY}; color:#284439;`,
});
const turnDetail = spawn({
  text: "Pick an apple.",
  style: `font:500 13px ${FONT_UI}; color:#456458;`,
});
const meterCount = spawn({
  text: "30",
  style: `font:800 26px ${FONT_DISPLAY}; color:#2b5944;`,
});
const meterLabel = spawn({
  text: "apples left",
  style: `font:600 12px ${FONT_UI}; color:#4d6b5e;`,
});
const themeBtn = spawn({
  press: {},
  text: "🌙 Dark mode",
  style: `width:100%; padding:8px 12px; border-radius:9px; border:1.5px solid #9ab093; background:#f7f4e4; color:#284439; font:700 13px ${FONT_UI}; cursor:pointer; text-align:center; &:hover { background:#fffaf0; }`,
});

const turnCard = spawn({
  style: `display:flex; flex-direction:column; gap:10px; padding:14px; border:2px solid #9eb192; border-radius:14px; background:rgba(255,250,235,.92); box-shadow:0 4px 14px rgba(45,65,45,.15);`,
  children: [
    spawn({ style: `display:flex; gap:6px;`, children: [lampYou, lampCpu] }),
    spawn({ style: `display:flex; flex-direction:column; gap:2px;`, children: [turnTitle, turnDetail] }),
    spawn({
      style: `display:flex; align-items:baseline; gap:6px; padding:6px 10px; border-radius:9px; background:rgba(135,196,162,.22);`,
      children: [meterCount, meterLabel],
    }),
    themeBtn,
  ],
});

const rulesTitle = spawn({
  text: "How to play",
  style: `font:800 15px ${FONT_DISPLAY}; color:#284439;`,
});
const rulesBody = spawn({
  text: "Choose an apple to eat it, along with all apples below and to the right of it.",
  style: `font:500 12.5px/1.38 ${FONT_UI}; color:#3d5b4f;`,
});
const rulesPoison = spawn({
  text: "× Whoever eats the red poison apple loses.",
  style: `font:700 12.5px/1.35 ${FONT_UI}; color:#8d2e35;`,
});
const rulesCard = spawn({
  style: `display:flex; flex-direction:column; gap:6px; padding:13px 14px; border:2px solid #9eb192; border-radius:14px; background:rgba(255,250,235,.90); box-shadow:0 4px 14px rgba(45,65,45,.12);`,
  children: [rulesTitle, rulesBody, rulesPoison],
});

// Bottom controls bar
const previewLabel = spawn({
  text: "Hover or tap an apple to preview your bite",
  style: `flex:1; font:600 13px ${FONT_UI}; color:#284439;`,
});
const restartBtn = spawn({
  press: {},
  text: "↻ Restart",
  style: `padding:7px 14px; border-radius:9px; border:1.5px solid #8aa086; background:#fff8e3; color:#284439; font:700 13px ${FONT_UI}; cursor:pointer; box-shadow:0 2px 0 #c9b991; &:hover { background:#ffffff; }`,
});
const soundBtn = spawn({
  press: {},
  text: "🔇 Sound off",
  style: `padding:7px 14px; border-radius:9px; border:1.5px solid #8aa086; background:#fff8e3; color:#284439; font:700 13px ${FONT_UI}; cursor:pointer; box-shadow:0 2px 0 #c9b991; &:hover { background:#ffffff; }`,
});
const controlsBar = spawn({
  style: `display:flex; align-items:center; justify-content:space-between; gap:10px; width:min(54vw, 560px); padding:8px 14px; border:1.5px solid #9db093; border-radius:12px; background:rgba(255,250,235,.88);`,
  children: [previewLabel, restartBtn, soundBtn],
});

// Left Brand column
const brandTop = spawn({
  text: "Orchard",
  style: `font:italic 700 22px ${FONT_DISPLAY}; color:#37624c; text-shadow:0 2px 0 #fff5db;`,
});
const brandLetters = spawn({
  style: `display:flex; flex-direction:column; align-items:center; line-height:0.86;`,
  children: ["M", "U", "N", "C", "H"].map((ch) =>
    spawn({
      text: ch,
      style: `font:900 54px/0.84 ${FONT_DISPLAY}; color:#f8ffdf; text-shadow:0 4px 0 #3c6953, 0 0 2px #3c6953;`,
    }),
  ),
});
const brandSize = spawn({
  text: "5 × 6",
  style: `margin-top:6px; padding:2px 10px; border-radius:12px; background:rgba(255,245,220,.92); color:#36564a; font:800 12px ${FONT_UI}; letter-spacing:1.5px;`,
});

const brandCol = spawn({
  style: `display:flex; flex-direction:column; align-items:center; justify-content:center; width:90px; transform:rotate(-3deg);`,
  children: [brandTop, brandLetters, brandSize],
});

const centerCol = spawn({
  style: `display:flex; flex-direction:column; align-items:center; gap:12px;`,
  children: [signBar, consoleFrame, controlsBar],
});

const stationCol = spawn({
  style: `display:flex; flex-direction:column; gap:12px; width:212px;`,
  children: [turnCard, rulesCard],
});

const rootScene = spawn({
  style: `position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:20px 66px 20px 20px; background:url("${ASSETS.orchardDay}") center 54% / cover no-repeat;`,
  children: [
    spawn({
      style: `display:flex; align-items:center; justify-content:center; gap:20px; max-width:100%;`,
      children: [brandCol, centerCol, stationCol],
    }),
  ],
});

function getActiveTarget() {
  if (turn !== "human") return null;
  if (hoverCell && isOccupied(rows, hoverCell[0], hoverCell[1])) return hoverCell;
  if (keyActive && isOccupied(rows, keyCursor[0], keyCursor[1])) return keyCursor;
  return null;
}

function chooseCursor() {
  if (isOccupied(rows, keyCursor[0], keyCursor[1])) return;
  const first = biteCells(rows, 0, 0).find(({ row, col }) => row || col);
  keyCursor = first ? [first.row, first.col] : [0, 0];
}

function takeBite(actor, row, col) {
  const affected = biteCells(rows, row, col);
  const poison = row === 0 && col === 0;
  for (const { row: r, col: c } of affected) {
    eatenBy[r][c] = actor;
  }
  rows = afterBite(rows, row, col);
  lastBite = { actor, row, col, count: affected.length, poison };
  chooseCursor();
  sound.play(poison ? "poison" : actor, affected.length);
  if (poison && actor === "human") sound.play("fire");
  needsSync = true;
}

function resetGame() {
  rows = newBoard();
  eatenBy = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  turn = "human";
  lastBite = null;
  keyCursor = [0, 1];
  keyActive = false;
  hoverCell = null;
  pendingTimer = 0;
  pendingAction = null;
  sound.reset();
  needsSync = true;
}

function syncUI() {
  const dark = darkMode;
  // Sync background color & orchard scene
  if (dark) {
    bgColor[0] = 0.04; bgColor[1] = 0.06; bgColor[2] = 0.10;
  } else {
    bgColor[0] = 0.80; bgColor[1] = 0.85; bgColor[2] = 0.62;
  }
  gpu.writeBuffer(bgColor);

  rootScene.style = `position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:20px 66px 20px 20px; background:url("${dark ? ASSETS.orchardNight : ASSETS.orchardDay}") center 54% / cover no-repeat;`;

  // Sign bar
  let signMsg = "Can you beat the computer?";
  let signBg = dark ? "#253042" : "#fff2ce";
  let signBorder = dark ? "#536987" : "#a79a73";
  let signFg = dark ? "#f5eccd" : "#365646";
  if (turn === "computer") {
    signMsg = "The computer is thinking…";
    signBg = dark ? "#2e274a" : "#eee5ff";
    signBorder = dark ? "#7d6ec2" : "#8a7bb5";
  } else if (turn === "poison") {
    signMsg = "Poison bite!";
    signBg = dark ? "#4a2428" : "#ffe5d4";
    signBorder = dark ? "#c96a62" : "#ba7d6a";
  } else if (turn === "won") {
    signMsg = "Orchard champion!";
    signBg = dark ? "#244236" : "#f5facc";
    signBorder = dark ? "#68b38a" : "#7fa567";
  } else if (turn === "lost") {
    signMsg = "The computer wins";
    signBg = dark ? "#4a2428" : "#ffe5d4";
    signBorder = dark ? "#c96a62" : "#ba7d6a";
  }
  signText.text = signMsg;
  signText.style = `font:700 22px ${FONT_DISPLAY}; color:${signFg}; letter-spacing:0.2px;`;
  signBar.style = `display:flex; justify-content:center; align-items:center; gap:12px; width:min(100%, 480px); height:46px; padding:0 16px; border:2px solid ${signBorder}; border-radius:12px; background:${signBg}; box-shadow:0 6px 18px rgba(0,0,0,.22);`;

  // Console frame & board
  consoleFrame.style = dark
    ? `position:relative; width:min(54vw, 560px); padding:14px; border:2px solid #445e66; border-radius:22px; background:linear-gradient(155deg, #2d4447, #22353d 55%, #1b2a34); box-shadow:0 8px 0 #121d26, 0 18px 34px rgba(0,0,0,.55);`
    : `position:relative; width:min(54vw, 560px); padding:14px; border:2px solid #567b64; border-radius:22px; background:linear-gradient(155deg, #d7efbe, #9ac09a 37%, #77a785 75%, #acd1a0); box-shadow:inset 0 3px #f5f7d7, inset 0 -3px #638b70, 0 3px 0 #52775e, 0 8px 0 #405f4b, 0 16px 28px rgba(51,72,53,.32);`;

  boardGrid.style = dark
    ? `display:grid; grid-template-columns:repeat(6, minmax(0, 1fr)); gap:5px; width:100%; padding:12px; border:1px solid #3c545b; border-radius:14px; background:linear-gradient(150deg, #2b3c42, #1e2c33);`
    : `display:grid; grid-template-columns:repeat(6, minmax(0, 1fr)); gap:5px; width:100%; padding:12px; border:1px solid #638068; border-radius:14px; background:linear-gradient(150deg, #91aa82, #728d75); box-shadow:0 0 0 2px #688f71, inset 0 3px 9px rgba(61,98,75,.5);`;

  // Target preview computation
  const target = getActiveTarget();
  const isDanger = target !== null && target[0] === 0 && target[1] === 0;
  let previewCount = 0;

  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const occ = isOccupied(rows, r, c);
      const isPoison = r === 0 && c === 0;
      const inPreview = occ && target !== null && r >= target[0] && c >= target[1];
      const isTarget = occ && target !== null && r === target[0] && c === target[1];
      if (inPreview) previewCount += 1;

      let bg = dark ? "#4a3e32" : "#efd1a2";
      let border = dark ? "#6f5d4b" : "#d1ac79";
      if (isPoison && occ) {
        bg = dark ? "#5c3332" : "#f1c5ad";
        border = dark ? "#9c5650" : "#ba7e68";
      }
      if (!occ) {
        const who = eatenBy[r][c];
        if (who === "human") {
          bg = dark ? "#2e5c4a" : "#87c4a2";
          border = dark ? "#46876d" : "#609179";
        } else if (who === "computer") {
          bg = dark ? "#483f6e" : "#aea1df";
          border = dark ? "#6e62a3" : "#8277af";
        }
      }
      if (inPreview) {
        bg = isDanger ? (dark ? "#9c3e3c" : "#f99f97") : (dark ? "#2f6aa8" : "#75bdf5");
        border = isDanger ? "#831d2d" : "#173d7c";
      }

      const shadow = isTarget
        ? `inset 0 0 0 3px ${isDanger ? "#fff0ee" : "#f7fbff"}, 0 4px 10px rgba(0,0,0,.28)`
        : `inset 0 2px rgba(255,245,215,.35), inset 0 -2px rgba(60,40,20,.22)`;

      cellBoxes[r][c].style = `position:relative; width:100%; aspect-ratio:1; border-radius:9px; border:2px solid ${border}; background:${bg}; box-shadow:${shadow}; cursor:${occ && turn === "human" ? "pointer" : "default"}; overflow:hidden;`;
      cellArtBoxes[r][c].style = `position:absolute; inset:6px; background:url("${isPoison ? ASSETS.redApple : ASSETS.greenApple}") center / contain no-repeat; pointer-events:none; opacity:${occ ? 1 : 0}; transform:${fruitTransform(r, c, isTarget, inPreview)}; transition:transform 160ms ease, opacity 220ms ease;`;
    }
  }

  // Preview count text
  const fg = dark ? "#e9f0e4" : "#284439";
  const subFg = dark ? "#b9c9bf" : "#456458";
  if (target) {
    previewLabel.text = isDanger
      ? "⚠ Poison apple — eating this loses!"
      : `${previewCount} ${previewCount === 1 ? "apple" : "apples"} in this bite`;
  } else {
    previewLabel.text = turn === "human" ? "Hover or tap an apple to bite" : "";
  }
  previewLabel.style = `flex:1; font:700 13px ${FONT_UI}; color:${isDanger ? (dark ? "#ff9e96" : "#9c222e") : fg};`;

  // Station cards
  const cardBg = dark ? "rgba(24,35,44,.90)" : "rgba(255,250,235,.92)";
  const cardBorder = dark ? "#455c69" : "#9eb192";
  turnCard.style = `display:flex; flex-direction:column; gap:10px; padding:14px; border:2px solid ${cardBorder}; border-radius:14px; background:${cardBg}; box-shadow:0 4px 16px rgba(0,0,0,.22);`;
  rulesCard.style = `display:flex; flex-direction:column; gap:6px; padding:13px 14px; border:2px solid ${cardBorder}; border-radius:14px; background:${cardBg}; box-shadow:0 4px 16px rgba(0,0,0,.18);`;
  controlsBar.style = `display:flex; align-items:center; justify-content:space-between; gap:10px; width:min(54vw, 560px); padding:8px 14px; border:1.5px solid ${cardBorder}; border-radius:12px; background:${cardBg};`;

  const youActive = turn === "human";
  const cpuActive = turn === "computer";
  lampYou.style = `flex:1; text-align:center; padding:5px 8px; border-radius:8px; font:800 12px ${FONT_UI}; background:${youActive ? "#4da377" : (dark ? "rgba(255,255,255,.08)" : "rgba(40,68,57,.10)")}; color:${youActive ? "#fffdf5" : subFg};`;
  lampCpu.style = `flex:1; text-align:center; padding:5px 8px; border-radius:8px; font:800 12px ${FONT_UI}; background:${cpuActive ? "#7c6bc4" : (dark ? "rgba(255,255,255,.08)" : "rgba(40,68,57,.10)")}; color:${cpuActive ? "#fffdf5" : subFg};`;

  const rem = remaining(rows);
  meterCount.text = String(rem);
  meterCount.style = `font:800 26px ${FONT_DISPLAY}; color:${dark ? "#9de3bc" : "#2b5944"};`;
  meterLabel.text = rem === 1 ? "apple left" : "apples left";
  meterLabel.style = `font:600 12px ${FONT_UI}; color:${subFg};`;

  const statusMap = {
    human: "Your turn",
    computer: "Computer’s turn",
    poison: "Poison bite!",
    won: "Round over",
    lost: "Round over",
  };
  turnTitle.text = statusMap[turn];
  turnTitle.style = `font:800 18px ${FONT_DISPLAY}; color:${fg};`;

  if (turn === "won") turnDetail.text = "You win!";
  else if (turn === "lost") turnDetail.text = "The computer wins.";
  else if (lastBite) {
    const who = lastBite.actor === "human" ? "You" : "Computer";
    turnDetail.text = `${who} ate ${lastBite.count} ${lastBite.count === 1 ? "apple" : "apples"}.`;
  } else {
    turnDetail.text = "Pick an apple.";
  }
  turnDetail.style = `font:500 13px ${FONT_UI}; color:${subFg};`;

  rulesTitle.style = `font:800 15px ${FONT_DISPLAY}; color:${fg};`;
  rulesBody.style = `font:500 12.5px/1.38 ${FONT_UI}; color:${subFg};`;
  rulesPoison.style = `font:700 12.5px/1.35 ${FONT_UI}; color:${dark ? "#ff9b95" : "#8d2e35"};`;

  const btnStyle = dark
    ? `padding:7px 14px; border-radius:9px; border:1.5px solid #536c7a; background:#233442; color:#eef5ec; font:700 13px ${FONT_UI}; cursor:pointer; &:hover { background:#2d4354; }`
    : `padding:7px 14px; border-radius:9px; border:1.5px solid #8aa086; background:#fff8e3; color:#284439; font:700 13px ${FONT_UI}; cursor:pointer; box-shadow:0 2px 0 #c9b991; &:hover { background:#ffffff; }`;
  restartBtn.style = btnStyle;
  soundBtn.style = btnStyle;
  soundBtn.text = sound.isEnabled() ? "🔊 Sound on" : "🔇 Sound off";

  themeBtn.text = dark ? "☀️ Day mode" : "🌙 Dark mode";
  themeBtn.style = dark
    ? `width:100%; padding:8px 12px; border-radius:9px; border:1.5px solid #536c7a; background:#233442; color:#eef5ec; font:700 13px ${FONT_UI}; cursor:pointer; text-align:center; &:hover { background:#2d4354; }`
    : `width:100%; padding:8px 12px; border-radius:9px; border:1.5px solid #9ab093; background:#f7f4e4; color:#284439; font:700 13px ${FONT_UI}; cursor:pointer; text-align:center; &:hover { background:#fffaf0; }`;

  // Result overlay
  if (turn === "won" || turn === "lost") {
    ticketTitle.text = turn === "won" ? "You win!" : "Computer wins";
    ticketTitle.style = `font:800 28px ${FONT_DISPLAY}; color:${turn === "won" ? "#2b5742" : "#8f2c33"}; text-align:center;`;
    ticketDetail.text = turn === "won" ? "The computer ate the poison apple." : "You ate the poison apple.";
    resultOverlay.style = `position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(20,30,24,.36); border-radius:20px;`;
  } else {
    resultOverlay.style = `display:none;`;
  }

  needsSync = false;
}

export function step(dt) {
  const c = ctrlThing.controls;

  // Handle pending AI turn timer
  if (pendingAction !== null) {
    pendingTimer -= dt;
    if (pendingTimer <= 0) {
      const act = pendingAction;
      pendingAction = null;
      if (act === "computer") {
        if (remaining(rows) === 0) {
          turn = "lost";
          sound.play("lost");
          needsSync = true;
        } else {
          const [cr, cc] = computerMove(rows, Math.random());
          takeBite("computer", cr, cc);
          pendingAction = "finishComputer";
          pendingTimer = 0.75;
        }
      } else if (act === "finishComputer") {
        if (remaining(rows) === 0) {
          turn = "won";
          sound.play("won");
        } else {
          turn = "human";
        }
        needsSync = true;
      }
    }
  }

  // Buttons
  if (restartBtn.press.pressed || ticketReplayBtn.press.pressed || c.restart.pressed) {
    resetGame();
  }
  if (themeBtn.press.pressed) {
    darkMode = !darkMode;
    needsSync = true;
  }
  if (soundBtn.press.pressed) {
    sound.toggle();
    needsSync = true;
  }

  // Keyboard navigation
  if (turn === "human") {
    let dr = 0;
    let dc = 0;
    if (c.up.pressed) dr = -1;
    else if (c.down.pressed) dr = 1;
    else if (c.left.pressed) dc = -1;
    else if (c.right.pressed) dc = 1;

    if (dr !== 0 || dc !== 0) {
      const nr = keyCursor[0] + dr;
      if (nr >= 0 && nr < ROWS && rows[nr] > 0) {
        const nc = Math.max(0, Math.min(keyCursor[1] + dc, rows[nr] - 1));
        if (isOccupied(rows, nr, nc)) {
          keyCursor = [nr, nc];
          keyActive = true;
          hoverCell = null;
          needsSync = true;
        }
      }
    }

    if (c.confirm.pressed && isOccupied(rows, keyCursor[0], keyCursor[1])) {
      const [r, col] = keyCursor;
      turn = r === 0 && col === 0 ? "poison" : "computer";
      takeBite("human", r, col);
      pendingAction = "computer";
      pendingTimer = 0.85;
    }
  }

  // Hover & click on 30 board cells
  let foundHover = null;
  for (let r = 0; r < ROWS; r += 1) {
    for (let cIdx = 0; cIdx < COLS; cIdx += 1) {
      const box = cellBoxes[r][cIdx];
      if (box.hover.on) {
        foundHover = [r, cIdx];
      }
      if (turn === "human" && box.press.pressed && isOccupied(rows, r, cIdx)) {
        keyCursor = [r, cIdx];
        keyActive = false;
        turn = r === 0 && cIdx === 0 ? "poison" : "computer";
        takeBite("human", r, cIdx);
        pendingAction = "computer";
        pendingTimer = 0.85;
      }
    }
  }

  const hoverChanged =
    (foundHover === null) !== (hoverCell === null) ||
    (foundHover !== null && (foundHover[0] !== hoverCell[0] || foundHover[1] !== hoverCell[1]));
  if (hoverChanged) {
    hoverCell = foundHover;
    if (foundHover !== null) keyActive = false;
    needsSync = true;
  }

  if (needsSync) syncUI();
}
