export const initial=()=>({phase:'idle',sound:false,reason:''});
export function step(s,event) {
  if(event==='invite' && ['idle','ended'].includes(s.phase)) return {phase:'waiting',sound:false,reason:''};
  if(event==='approve' && s.phase==='waiting') return {phase:'active',sound:false,reason:''};
  if(event==='mic' && s.phase==='active') return {...s,sound:!s.sound};
  if((['phone-stop','pc-stop','timeout','disconnect','revoke'].includes(event) || (event==='deny'&&s.phase==='waiting')) && ['waiting','active'].includes(s.phase)) return {phase:'ended',sound:false,reason:event};
  return s;
}
