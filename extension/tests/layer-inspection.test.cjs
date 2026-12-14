const test=require('node:test'),assert=require('node:assert/strict');
test('32-layer inspection reveals a saved inner layer and restores user visibility choices',async()=>{
 const {createLayerInspection}=await import('../spike/layerInspection.mjs'),layers=['F.Cu',...Array.from({length:30},(_,i)=>'In'+(i+1)+'.Cu'),'B.Cu'],view=createLayerInspection(layers);
 view.setLayer('F.Cu',false);view.setLayer('In29.Cu',false);view.focus('In29.Cu');assert.deepEqual(layers.filter(name=>view.visible(name)),['In29.Cu']);assert.equal(view.visible('F.SilkS'),false);assert.equal(view.partsVisible(),false);assert.ok(view.substrateOpacity()<.1);
 view.focus('');assert.equal(view.visible('F.Cu'),false);assert.equal(view.visible('In29.Cu'),false);assert.equal(view.visible('In30.Cu'),true);assert.equal(view.substrateOpacity(),1);assert.equal(view.partsVisible(),true);view.setParts(false);view.focus('B.Cu');view.focus(null);assert.equal(view.partsVisible(),false);assert.throws(()=>view.focus('In31.Cu'),/not present/);
});

test('sidebar layer sets support presets without clearing copper inspection',async()=>{
 const {createLayerInspection}=await import('../spike/layerInspection.mjs');
 const view=createLayerInspection(['F.Cu','In1.Cu','B.Cu']);
 assert.equal(view.setVisibleLayers(['F.Cu','F.SilkS']),true);
 assert.equal(view.visible('F.SilkS'),true);
 assert.equal(view.visible('B.SilkS'),false);
 view.focus('In1.Cu');
 assert.equal(view.setVisibleLayers(['B.Cu','B.SilkS']),true);
 assert.equal(view.visible('In1.Cu'),true);
 assert.equal(view.visible('B.SilkS'),false);
 view.focus(null);
 assert.equal(view.visible('In1.Cu'),false);
 assert.equal(view.visible('B.Cu'),true);
 assert.equal(view.visible('B.SilkS'),true);
 assert.equal(view.setVisibleLayers(['B.Cu','B.SilkS']),false);
});

test('Copper + Silk exposes selected stack geometry, preserves part visibility and restores assembled opacity',async()=>{
 const {createLayerInspection}=await import('../spike/layerInspection.mjs');
 const layers=['F.Cu','In1.Cu','In2.Cu','B.Cu','F.SilkS','B.SilkS','Edge.Cuts'],view=createLayerInspection(layers.slice(0,4));
 view.setVisibleLayers(layers);
 assert.equal(view.setPreset('overview'),true);
 assert.equal(view.setPreset('overview'),false);
 assert.deepEqual(layers.filter(view.visible),layers);
 assert.equal(view.partsVisible(),true);
 assert.equal(view.inspecting(),true);
 assert.ok(view.substrateOpacity()<.1);
 view.focus('In2.Cu');assert.deepEqual(layers.filter(view.visible),['In2.Cu','Edge.Cuts']);assert.equal(view.partsVisible(),false);
 view.focus(null);assert.equal(view.setPreset(null),true);assert.equal(view.inspecting(),false);
 assert.equal(view.substrateOpacity(),1);assert.equal(view.partsVisible(),true);
});

test('Board keeps the opaque PCB and hides models without overwriting Parts',async()=>{
 const {createLayerInspection}=await import('../spike/layerInspection.mjs');
 const view=createLayerInspection(['F.Cu','B.Cu']);
 view.setPreset('board');assert.equal(view.partsVisible(),false);assert.equal(view.substrateOpacity(),1);
 assert.equal(view.visible('F.SilkS'),true);assert.equal(view.visible('B.Cu'),true);
 view.setPreset('all');assert.equal(view.partsVisible(),true);
 view.setParts(false);view.setPreset('board');view.setPreset('all');assert.equal(view.partsVisible(),false);
});
