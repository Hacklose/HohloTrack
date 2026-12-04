export function initial() { return {running:false, sound:false}; }
export function transition(state, event) {
  switch(event) {
    case 'start': return state.running ? state : {running:true,sound:false};
    case 'sound-on': return state.running ? {running:true,sound:true} : initial();
    case 'sound-off': return {running:state.running,sound:false};
    case 'stop': default: return initial();
  }
}
