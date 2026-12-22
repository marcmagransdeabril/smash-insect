// Game state. Kept as top-level variables so other scripts on this page can read and write them.
const GAME_SECONDS = 90;

let timeLeft = GAME_SECONDS; // seconds remaining
let score = 0;               // points

const timerEl = document.getElementById('timer');
const scoreEl = document.getElementById('score');

function renderTime() {
  const m = Math.floor(timeLeft / 60);
  const s = String(timeLeft % 60).padStart(2, '0');
  timerEl.textContent = `${m}:${s}`;
}

function renderScore() {
  scoreEl.textContent = String(score).padStart(5, '0');
}

function setScore(n) {
  score = Math.max(0, Math.min(99999, n));
  renderScore();
}

function addScore(n) {
  setScore(score + n);
}

renderTime();
renderScore();

const timerId = setInterval(() => {
  timeLeft = Math.max(0, timeLeft - 1);
  renderTime();
  if (timeLeft === 0) clearInterval(timerId);
}, 1000);
