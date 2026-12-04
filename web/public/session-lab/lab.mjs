import {initial,step} from './model.mjs';
const $=id=>document.getElementById(id), video=$('video');
let s=initial(), timer, generation=0;
const labels={idle:'Нет сеанса',waiting:'Ожидание подтверждения',active:'Тестовый сеанс активен',ended:'Сеанс завершён'};
const reasons={'phone-stop':'остановка с телефона','pc-stop':'остановка с ПК',timeout:'истечение времени',disconnect:'потеря связи',revoke:'отзыв разрешения',deny:'отказ'};
function render(){
 $('status').textContent=labels[s.phase]+(s.reason?' · '+reasons[s.reason]:'')+' · звук '+(s.sound?'включён':'выключен');
 $('invite').disabled=!['idle','ended'].includes(s.phase);
 for(const id of ['approve','deny']) $(id).disabled=s.phase!=='waiting';
 for(const id of ['phone-stop','pc-stop','revoke','disconnect']) $(id).disabled=!['waiting','active'].includes(s.phase);
 $('mic').disabled=s.phase!=='active'; $('mic').textContent=s.sound?'Выключить тестовый звук':'Включить тестовый звук'; video.muted=!s.sound;
}
function dispatch(event){
 const old=s.phase; s=step(s,event); render();
 if(old!=='active'&&s.phase==='active'){
  const attempt=++generation; timer=setTimeout(()=>dispatch('timeout'),12000);
  video.play().then(()=>{if(attempt!==generation&&s.phase!=='active')video.pause();}).catch(()=>{if(attempt===generation)dispatch('disconnect');});
 } else if(s.phase==='ended'&&old!=='ended'){
  ++generation; clearTimeout(timer); video.pause(); try{video.currentTime=0;}catch{};
 }
}
for(const id of ['invite','approve','deny','mic','phone-stop','pc-stop','disconnect','revoke']) $(id).addEventListener('click',()=>dispatch(id));
video.addEventListener('ended',()=>dispatch('timeout')); video.addEventListener('error',()=>dispatch('disconnect'));
document.addEventListener('visibilitychange',()=>{if(document.hidden)dispatch('disconnect');}); window.addEventListener('pagehide',()=>dispatch('disconnect')); render();
