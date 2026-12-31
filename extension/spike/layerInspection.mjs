/** Display-only focus; saved layer visibility choices survive inspection. */
export function createLayerInspection(copperLayers){
 const copper=new Set(copperLayers),enabled=new Map([...copper,'F.SilkS','B.SilkS','Edge.Cuts'].map(name=>[name,true]));let focused=null,parts=true,overview=false,board=false;
 const setVisibleLayers=names=>{const next=new Set(names);let changed=false;for(const [name,visible]of enabled){const show=next.has(name);if(show!==visible){enabled.set(name,show);changed=true;}}return changed;};
 return {setVisibleLayers,setPreset(name){const next=name==='overview',bare=name==='board';const changed=overview!==next||board!==bare;overview=next;board=bare;return changed;},overview:()=>overview&&!focused,inspecting:()=>Boolean(focused)||overview,focus(name){if(name&&!copper.has(name))throw Error('Layer is not present in this saved board.');focused=name||null;return focused;},get:()=>focused,
 setLayer(name,visible){if(!enabled.has(name))throw Error('Unknown saved display layer.');enabled.set(name,Boolean(visible));},setParts(value){parts=Boolean(value);},
 visible(name){return focused&&name!=='Edge.Cuts'?name===focused:enabled.get(name)!==false;},board:()=>board&&!focused,partsVisible:()=>parts&&!focused&&!board,substrateOpacity:()=>focused||overview ? .08 : 1};
}
