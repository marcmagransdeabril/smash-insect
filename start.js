// Any key press starts the game. Clicking or tapping START follows its link.
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; // keep browser shortcuts (reload, etc.) working
  location.href = document.getElementById('start').href;
});
