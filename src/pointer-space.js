import {isMiniTool} from './platform.js';

// The XHS shell alone turns clockwise inside a portrait host. DOM buttons
// hit-test normally; canvas math needs the inverse transform.
export const sidewaysTool=()=>isMiniTool&&matchMedia('(orientation: portrait)').matches;

export function pointerPoint({clientX,clientY},element,sideways=sidewaysTool()){
  if(!element)return sideways?[clientY,-clientX]:[clientX,clientY];
  const {left,top,right}=element.getBoundingClientRect();
  return sideways?[clientY-top,right-clientX]:[clientX-left,clientY-top];
}
