import {initial, transition} from './state.mjs';
const video = document.querySelector('#video');
const start = document.querySelector('#start');
const sound = document.querySelector('#sound');
const stop = document.querySelector('#stop');
const status = document.querySelector('#status');
let state = initial();
let generation = 0;
function render() {
  video.muted = !state.sound;
  start.disabled = state.running;
  stop.disabled = !state.running;
  sound.disabled = !state.running;
  sound.textContent = state.sound ? 'Выключить тестовый звук' : 'Включить тестовый звук';
  status.textContent = `${state.running ? 'Тест запущен' : 'Остановлено'} · звук ${state.sound ? 'включён' : 'выключен'}`;
}
function halt() {
  ++generation;
  state = transition(state,'stop');
  video.pause();
  try { video.currentTime = 0; } catch { /* metadata not ready */ }
  render();
}
start.addEventListener('click', async () => {
  const attempt = ++generation;
  state = transition(state,'start');
  render();
  try { await video.play(); if (attempt !== generation && !state.running) video.pause(); }
  catch { if (attempt === generation) { halt(); status.textContent = 'Ошибка воспроизведения тестового файла'; } }
});
sound.addEventListener('click', () => { state=transition(state,state.sound?'sound-off':'sound-on'); render(); });
stop.addEventListener('click',halt);
video.addEventListener('ended',halt);
video.addEventListener('error',()=>{halt();status.textContent='Ошибка чтения тестового файла';});
document.addEventListener('visibilitychange',()=>{if(document.hidden)halt();});
window.addEventListener('pagehide',halt);
render();
